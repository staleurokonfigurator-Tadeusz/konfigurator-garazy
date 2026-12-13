import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Polityka prywatności i plików cookies – Konfigurator garaży Stal Euro',
  description: 'Zasady przetwarzania danych osobowych i używania plików cookies w konfiguratorze garaży Stal Euro.',
};

const CONTACT_EMAIL = 'staleurogaraze@gmail.com';
const CONTACT_PHONE = '+48 512 395 660';

function H({ children }: { children: React.ReactNode }) {
  return <h2 className="mt-8 text-lg font-black text-zinc-900">{children}</h2>;
}

export default function PrivacyPolicyPage() {
  return <main className="min-h-dvh bg-zinc-50 px-4 py-8 text-zinc-700 md:py-12">
    <article className="mx-auto max-w-3xl rounded-3xl border border-zinc-200 bg-white p-6 text-[15px] leading-relaxed shadow-sm md:p-10 [&_li]:mt-1 [&_ol]:mt-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:mt-2 [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:pl-6">
      <p className="text-xs font-black uppercase tracking-[0.16em] text-red-600">Stal Euro</p>
      <h1 className="mt-1 text-2xl font-black text-zinc-900 md:text-3xl">Polityka prywatności i plików cookies</h1>

      <H>I. Postanowienia ogólne</H>
      <ol>
        <li>Polityka prywatności określa, jak zbierane, przetwarzane i przechowywane są dane osobowe Użytkowników niezbędne do świadczenia usług drogą elektroniczną za pośrednictwem serwisu internetowego https://staleuro.pl oraz konfiguratora garaży dostępnego pod adresem https://konfigurator.staleuro.pl (dalej łącznie: Serwis).</li>
        <li>Serwis zbiera wyłącznie dane osobowe niezbędne do świadczenia i rozwoju usług w nim oferowanych.</li>
        <li>Dane osobowe zbierane za pośrednictwem Serwisu są przetwarzane zgodnie z Rozporządzeniem Parlamentu Europejskiego i Rady (UE) 2016/679 z dnia 27 kwietnia 2016 r. w sprawie ochrony osób fizycznych w związku z przetwarzaniem danych osobowych i w sprawie swobodnego przepływu takich danych oraz uchylenia dyrektywy 95/46/WE (ogólne rozporządzenie o ochronie danych, dalej RODO) oraz ustawą o ochronie danych osobowych z dnia 10 maja 2018 r.</li>
      </ol>

      <H>II. Administrator danych</H>
      <p>Administratorem danych osobowych zbieranych poprzez Serwis jest E-PROM SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ, ul. Węgierska 213A, 33-300 Nowy Sącz, NIP 7343577493 (dalej: Administrator).</p>
      <p>Kontakt w sprawach danych osobowych: e-mail <a className="font-bold text-red-600 underline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>, tel. {CONTACT_PHONE}.</p>

      <H>III. Cel zbierania danych osobowych</H>
      <p>Dane osobowe wykorzystywane są w celu:</p>
      <ol>
        <li>przygotowania wyceny na podstawie projektu przesłanego z konfiguratora oraz kontaktu w tej sprawie (działania na żądanie Użytkownika przed zawarciem umowy – art. 6 ust. 1 lit. b RODO),</li>
        <li>rejestracji konta i weryfikacji tożsamości Użytkownika,</li>
        <li>umożliwienia logowania do Serwisu,</li>
        <li>realizacji umowy dotyczącej usług i e-usług,</li>
        <li>komunikacji z Użytkownikiem (livechat, formularz kontaktowy itp.),</li>
        <li>wysyłki newslettera (po wyrażeniu zgody Użytkownika na jego otrzymywanie),</li>
        <li>prowadzenia systemu komentarzy,</li>
        <li>świadczenia usług społecznościowych,</li>
        <li>promocji oferty Administratora,</li>
        <li>marketingu, remarketingu, afiliacji,</li>
        <li>personalizacji Serwisu dla Użytkowników,</li>
        <li>działań analitycznych i statystycznych,</li>
        <li>windykacji należności,</li>
        <li>ustalenia i dochodzenia roszczeń albo obrony przed nimi.</li>
      </ol>
      <p>Podanie danych jest dobrowolne, ale niezbędne do zawarcia umowy, otrzymania wyceny albo skorzystania z innych funkcjonalności Serwisu.</p>

      <H>IV. Rodzaj przetwarzanych danych osobowych</H>
      <p>Administrator może przetwarzać dane osobowe Użytkownika: imię i nazwisko, data urodzenia, adres zamieszkania, adres e-mail, numer telefonu, NIP.</p>
      <p>W formularzu „Poproś o wycenę” w konfiguratorze zbieramy: imię i nazwisko, numer telefonu, adres e-mail, adres montażu (ulica i numer lub numer działki, kod pocztowy, miejscowość), opcjonalne uwagi oraz parametry zaprojektowanej konstrukcji wraz z jej wizualizacją. Dane te są przesyłane wiadomością e-mail do Administratora.</p>

      <H>V. Okres przetwarzania danych osobowych</H>
      <p>Dane osobowe Użytkowników będą przetwarzane przez okres:</p>
      <ol>
        <li>gdy podstawą przetwarzania danych jest wykonanie umowy lub działania przed jej zawarciem – do momentu przedawnienia roszczeń po jej wykonaniu,</li>
        <li>gdy podstawą przetwarzania danych jest zgoda – do momentu jej odwołania, a po odwołaniu zgody do przedawnienia roszczeń.</li>
      </ol>
      <p>W obu przypadkach termin przedawnienia wynosi 6 lat, a dla roszczeń o świadczenia okresowe i roszczeń dotyczących prowadzenia działalności gospodarczej – 3 lata (jeśli przepis szczególny nie stanowi inaczej).</p>

      <H>VI. Udostępnianie danych osobowych</H>
      <ol>
        <li>Dane osobowe Użytkowników mogą być przekazywane: podmiotom powiązanym z Administratorem, jego podwykonawcom, podmiotom współpracującym z Administratorem np. dostawcom usług hostingowych i poczty elektronicznej, firmom obsługującym e-płatności, firmom świadczącym usługi kurierskie/pocztowe, kancelariom prawnym.</li>
        <li>Niektórzy dostawcy usług hostingowych i poczty elektronicznej mogą przetwarzać dane poza Europejskim Obszarem Gospodarczym (EOG). W takim przypadku przekazanie odbywa się wyłącznie z zastosowaniem zabezpieczeń wymaganych przez RODO (np. decyzji Komisji Europejskiej stwierdzającej odpowiedni stopień ochrony lub standardowych klauzul umownych).</li>
      </ol>

      <H>VII. Prawa Użytkowników</H>
      <ol>
        <li>Użytkownik Serwisu ma prawo do: dostępu do treści swoich danych osobowych, ich sprostowania, usunięcia, ograniczenia przetwarzania, przenoszenia, wniesienia sprzeciwu wobec przetwarzania, cofnięcia zgody w każdej chwili (co nie ma wpływu na zgodność z prawem przetwarzania dokonanego w oparciu o zgodę przed jej cofnięciem).</li>
        <li>Zgłoszenie o wystąpieniu przez Użytkownika z uprawnieniem wynikającym z wymienionych praw należy przesłać na adres <a className="font-bold text-red-600 underline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</li>
        <li>Administrator spełnia lub odmawia spełnienia żądania niezwłocznie – maksymalnie w ciągu miesiąca od jego otrzymania.</li>
        <li>Użytkownik ma prawo złożyć skargę do Prezesa Urzędu Ochrony Danych Osobowych, jeśli uzna, że przetwarzanie narusza jego prawa i wolności (RODO).</li>
      </ol>

      <H>VIII. Pliki cookies i pamięć przeglądarki</H>
      <ol>
        <li>Serwis zbiera informacje za pomocą plików cookies – sesyjnych, stałych i podmiotów zewnętrznych.</li>
        <li>Zbieranie plików cookies wspiera poprawne świadczenie usług w Serwisie i służy celom statystycznym.</li>
        <li>Konfigurator garaży nie używa plików cookies reklamowych ani analitycznych. Korzysta wyłącznie z pamięci lokalnej przeglądarki (localStorage), aby zapamiętać: bieżący szkic projektu, projekty zapisane przez Użytkownika, ustawienia kalkulatora fundamentu oraz informację o zamknięciu komunikatu o plikach cookies. Dane te pozostają na urządzeniu Użytkownika i nie są wysyłane do Administratora, dopóki Użytkownik sam nie wyśle zapytania o wycenę.</li>
        <li>Strona, w której osadzony jest konfigurator, może używać niezbędnych plików cookies technicznych (np. sesyjnych) potrzebnych do jej działania.</li>
        <li>Użytkownik może określić zakres dostępu plików cookies do swojego urządzenia w ustawieniach przeglądarki, a także w każdej chwili usunąć zapisane pliki cookies i dane pamięci lokalnej. Ograniczenie ich stosowania może utrudnić korzystanie z niektórych funkcji Serwisu (np. zapisywania projektów).</li>
      </ol>

      <H>IX. Zautomatyzowane podejmowanie decyzji i profilowanie</H>
      <ol>
        <li>Dane Użytkowników nie mogą być przetwarzane w zautomatyzowany sposób tak, że na skutek tego mogłyby zapaść wobec nich jakiekolwiek decyzje.</li>
        <li>Dane Użytkowników mogą być profilowane celem dostosowania treści i personalizacji oferty po wyrażeniu przez nich zgody.</li>
      </ol>

      <H>X. Postanowienia końcowe</H>
      <ol>
        <li>Administrator ma prawo do wprowadzenia zmian w Polityce prywatności, przy czym prawa Użytkowników nie zostaną ograniczone.</li>
        <li>Informacja o wprowadzonych zmianach pojawi się w formie komunikatu dostępnego w Serwisie.</li>
        <li>W sprawach nieuregulowanych w niniejszej Polityce prywatności obowiązują przepisy RODO i przepisy prawa polskiego.</li>
      </ol>
    </article>
  </main>;
}
