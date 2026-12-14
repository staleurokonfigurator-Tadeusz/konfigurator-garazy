import { NextResponse } from 'next/server';
import nodemailer from 'nodemailer';

/**
 * ZAPASOWA wysyłka zapytań – używana tylko poza WordPressem. Na stronie konfiguratora e-mail
 * wysyła WordPress (wtyczka, akcja garage_quote_request) i ta trasa nie jest potrzebna.
 * Zapytanie o wycenę z konfiguratora → e-mail do biura (z PDF wizualizacji w załączniku).
 *
 * Wymagane zmienne środowiskowe (Vercel → Settings → Environment Variables):
 *   QUOTE_SMTP_USER  – konto, z którego wychodzi poczta (np. staleurogaraze@gmail.com)
 *   QUOTE_SMTP_PASS  – hasło do aplikacji Google (16 znaków), NIE zwykłe hasło do konta
 * Opcjonalne:
 *   QUOTE_EMAIL_TO   – adres odbiorcy (domyślnie staleurogaraze@gmail.com)
 *   QUOTE_SMTP_HOST / QUOTE_SMTP_PORT – inny serwer SMTP (domyślnie Gmail, port 465)
 */
export const runtime = 'nodejs';
export const maxDuration = 30;

const MAX_PDF_BYTES = 4_000_000;
const MAX_IMAGE_BYTES = 1_500_000;
const DEFAULT_TO = 'staleurogaraze@gmail.com';

// Prosta ochrona przed zalewem zapytań (w obrębie jednej instancji funkcji).
const recent = new Map<string, number[]>();
const WINDOW_MS = 10 * 60_000;
function tooMany(key: string) {
  const now = Date.now();
  // Usuwamy stare wpisy, żeby mapa nie rosła bez końca przy długo działającej instancji.
  if (recent.size > 1000) recent.forEach((times, entry) => { if (!times.some(time => now - time < WINDOW_MS)) recent.delete(entry); });
  const list = (recent.get(key) || []).filter(time => now - time < WINDOW_MS);
  list.push(now);
  recent.set(key, list);
  return list.length > 5;
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] as string));
const clean = (value: unknown, max: number) => String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
const oneLine = (value: unknown, max: number) => clean(value, max).replace(/[\r\n]+/g, ' ');

interface QuotePayload {
  customer?: Record<string, unknown>;
  spec?: unknown;
  product?: unknown;
  summary?: unknown;
  estimatedPrice?: unknown;
  shareUrl?: unknown;
  website?: unknown; // pole-pułapka na boty (ukryte w formularzu)
}

function rows(value: unknown): [string, string][] {
  if (!Array.isArray(value)) return [];
  const result: [string, string][] = [];
  value.slice(0, 80).forEach(row => {
    if (Array.isArray(row) && oneLine(row[0], 80)) result.push([oneLine(row[0], 80), clean(row[1], 2000)]);
  });
  return result;
}

function table(title: string, data: [string, string][]) {
  if (!data.length) return '';
  const body = data.map(([label, value], index) => `<tr style="background:${index % 2 ? '#ffffff' : '#f8fafc'}"><td style="padding:7px 10px;color:#64748b;font-size:13px;vertical-align:top;width:190px">${escapeHtml(label)}</td><td style="padding:7px 10px;color:#0f172a;font-size:13px;font-weight:600">${escapeHtml(value).replace(/\n/g, '<br>')}</td></tr>`).join('');
  return `<h3 style="margin:22px 0 8px;font-size:15px;color:#0f172a">${escapeHtml(title)}</h3><table cellspacing="0" cellpadding="0" style="border-collapse:collapse;width:100%;border:1px solid #e2e8f0">${body}</table>`;
}

export async function POST(request: Request) {
  const user = process.env.QUOTE_SMTP_USER;
  const pass = process.env.QUOTE_SMTP_PASS;
  if (!user || !pass) {
    return NextResponse.json({ ok: false, code: 'NOT_CONFIGURED', message: 'Wysyłka zapytań nie jest jeszcze skonfigurowana.' }, { status: 503 });
  }

  let form: FormData;
  try { form = await request.formData(); }
  catch { return NextResponse.json({ ok: false, message: 'Nieprawidłowe dane formularza.' }, { status: 400 }); }

  let payload: QuotePayload;
  try { payload = JSON.parse(String(form.get('payload') || '{}')); }
  catch { return NextResponse.json({ ok: false, message: 'Nieprawidłowe dane formularza.' }, { status: 400 }); }

  // Bot wypełnił ukryte pole – udajemy sukces, nic nie wysyłamy.
  if (clean(payload.website, 200)) return NextResponse.json({ ok: true });

  const c = payload.customer || {};
  const customer = {
    name: oneLine(c.name, 120), phone: oneLine(c.phone, 40), email: oneLine(c.email, 160),
    street: oneLine(c.street, 160), postalCode: oneLine(c.postalCode, 12), city: oneLine(c.city, 80),
    notes: clean(c.notes, 3000),
  };
  if (!customer.name || !customer.phone || !customer.street || !customer.city || !customer.postalCode) {
    return NextResponse.json({ ok: false, message: 'Uzupełnij wymagane pola.' }, { status: 400 });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email)) {
    return NextResponse.json({ ok: false, message: 'Podaj poprawny adres e-mail.' }, { status: 400 });
  }
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
  if (tooMany(ip) || tooMany(customer.email.toLowerCase())) {
    return NextResponse.json({ ok: false, message: 'Wysłano już kilka zapytań. Spróbuj ponownie za kilka minut lub zadzwoń do nas.' }, { status: 429 });
  }

  const attachments: { filename: string; content: Buffer; contentType: string }[] = [];
  const pdf = form.get('pdf');
  if (pdf instanceof Blob && pdf.size > 0) {
    if (pdf.size > MAX_PDF_BYTES) return NextResponse.json({ ok: false, message: 'Plik wizualizacji jest za duży.' }, { status: 413 });
    const content = Buffer.from(await pdf.arrayBuffer());
    if (content.subarray(0, 5).toString() !== '%PDF-') return NextResponse.json({ ok: false, message: 'Nieprawidłowy plik wizualizacji.' }, { status: 400 });
    attachments.push({ filename: 'wizualizacja-i-rzuty.pdf', content, contentType: 'application/pdf' });
  }
  const image = form.get('image');
  if (image instanceof Blob && image.size > 0 && image.size <= MAX_IMAGE_BYTES) {
    const content = Buffer.from(await image.arrayBuffer());
    if (content[0] === 0xff && content[1] === 0xd8) attachments.push({ filename: 'podglad.jpg', content, contentType: 'image/jpeg' });
  }
  const config = form.get('config');
  if (typeof config === 'string' && config.length < 300_000) {
    attachments.push({ filename: 'konfiguracja.json', content: Buffer.from(config, 'utf8'), contentType: 'application/json' });
  }

  const product = oneLine(payload.product, 60) || 'garaż';
  const summary = oneLine(payload.summary, 120);
  const price = Number(payload.estimatedPrice);
  const shareUrl = oneLine(payload.shareUrl, 4000);
  const safeShare = /^https:\/\//.test(shareUrl) ? shareUrl : '';
  const customerTable: [string, string][] = [
    ['Imię i nazwisko', customer.name], ['Telefon', customer.phone], ['E-mail', customer.email],
    ['Adres montażu', `${customer.street}, ${customer.postalCode} ${customer.city}`], ['Uwagi', customer.notes || '—'],
  ];
  const internal: [string, string][] = Number.isFinite(price) && price > 0
    ? [['Cena z cennika', `${Math.round(price).toLocaleString('pl-PL')} zł (wyliczona w konfiguratorze – klient jej nie widział, tylko do wglądu)`]]
    : [];

  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:720px;color:#0f172a">
    <h2 style="margin:0 0 4px;font-size:20px">Nowe zapytanie o wycenę – ${escapeHtml(product)}</h2>
    <p style="margin:0;color:#64748b;font-size:13px">${escapeHtml(summary)}</p>
    ${table('Dane klienta', customerTable)}
    ${table('Specyfikacja z konfiguratora', rows(payload.spec))}
    ${table('Informacje wewnętrzne', internal)}
    ${safeShare ? `<p style="margin:20px 0"><a href="${escapeHtml(safeShare)}" style="background:#dc2626;color:#fff;padding:11px 16px;border-radius:8px;text-decoration:none;font-weight:bold">Otwórz projekt klienta w konfiguratorze</a></p>` : ''}
    <p style="color:#64748b;font-size:12px">W załączniku: PDF z wizualizacją z każdej strony, wymiarami, rzutami technicznymi i pełną specyfikacją${attachments.some(a => a.filename.endsWith('.json')) ? ' oraz plik konfiguracji' : ''}. Odpowiedz na tę wiadomość, aby napisać bezpośrednio do klienta.</p>
  </div>`;
  const text = [
    `Nowe zapytanie o wycenę – ${product}`, summary, '',
    ...customerTable.map(([label, value]) => `${label}: ${value}`), '',
    ...rows(payload.spec).map(([label, value]) => `${label}: ${value}`), '',
    ...internal.map(([label, value]) => `${label}: ${value}`),
    safeShare ? `Projekt: ${safeShare}` : '',
  ].join('\n');

  const transporter = nodemailer.createTransport({
    host: process.env.QUOTE_SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.QUOTE_SMTP_PORT || 465),
    secure: Number(process.env.QUOTE_SMTP_PORT || 465) === 465,
    auth: { user, pass },
  });

  try {
    await transporter.sendMail({
      from: { name: 'Konfigurator StalEuro', address: user },
      to: process.env.QUOTE_EMAIL_TO || DEFAULT_TO,
      replyTo: { name: customer.name, address: customer.email },
      subject: `Zapytanie o wycenę: ${product} – ${customer.name}, ${customer.city}`,
      text,
      html,
      attachments,
    });
  } catch (error) {
    console.error('Błąd wysyłki zapytania', error);
    return NextResponse.json({ ok: false, message: 'Nie udało się wysłać zapytania. Spróbuj ponownie za chwilę lub zadzwoń do nas.' }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}
