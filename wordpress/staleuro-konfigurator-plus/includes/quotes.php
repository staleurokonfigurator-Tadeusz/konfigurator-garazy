<?php
if (!defined('ABSPATH')) exit;

/* Zapytania o wycenę: zapis w panelu, e-mail do firmy i potwierdzenie z PDF dla klienta. */

function sq_quote_statuses() {
    return array(
        'nowe' => 'Nowe',
        'w_wycenie' => 'W wycenie',
        'oferta' => 'Wysłana oferta',
        'zamowione' => 'Zamówione',
        'zamkniete' => 'Zamknięte',
    );
}

function sq_quote_status($post_id) {
    $status = get_post_meta($post_id, '_sq_status', true);
    return array_key_exists($status, sq_quote_statuses()) ? $status : 'nowe';
}

function sq_quote_options() {
    return array(
        'surface' => array(
            'kostka' => 'Kostka brukowa',
            'beton' => 'Beton / wylewka',
            'grunt' => 'Grunt / trawa',
            'kruszywo' => 'Tłuczeń / kruszywo',
            'nie_wiem' => 'Jeszcze nie wiem',
        ),
        'slab' => array(
            'jest' => 'Tak, jest gotowa wylewka',
            'brak' => 'Nie ma – przygotuję we własnym zakresie',
            'nie_wiem' => 'Nie wiem',
        ),
        'installDate' => array(
            'asap' => 'Jak najszybciej',
            '1m' => 'W ciągu miesiąca',
            '1-3m' => 'Za 1–3 miesiące',
            '3m+' => 'Za ponad 3 miesiące',
            'nie_wiem' => 'Jeszcze nie wiem',
        ),
    );
}

function sq_option_label($group, $value) {
    $options = sq_quote_options();
    return isset($options[$group][$value]) ? $options[$group][$value] : '—';
}

add_action('init', 'sq_register_quote_type');
function sq_register_quote_type() {
    $cap = 'sq_manage_quotes';
    register_post_type('sq_quote', array(
        'labels' => array(
            'name' => 'Zapytania o wycenę',
            'singular_name' => 'Zapytanie o wycenę',
            'menu_name' => 'Zapytania',
            'all_items' => 'Wszystkie zapytania',
            'edit_item' => 'Zapytanie o wycenę',
            'view_item' => 'Zobacz zapytanie',
            'search_items' => 'Szukaj zapytań',
            'not_found' => 'Brak zapytań',
            'not_found_in_trash' => 'Brak zapytań w koszu',
        ),
        'public' => false,
        'show_ui' => true,
        'show_in_menu' => true,
        'show_in_rest' => false,
        'menu_position' => 26,
        'menu_icon' => 'dashicons-email-alt',
        'supports' => array('title'),
        'map_meta_cap' => true,
        'capabilities' => array(
            'create_posts' => 'do_not_allow',
            'edit_posts' => $cap, 'edit_others_posts' => $cap, 'edit_published_posts' => $cap, 'edit_private_posts' => $cap,
            'publish_posts' => $cap, 'read_private_posts' => $cap, 'read' => $cap,
            'delete_posts' => $cap, 'delete_others_posts' => $cap, 'delete_published_posts' => $cap, 'delete_private_posts' => $cap,
        ),
    ));
}

/** Kod projektu (parametr ?projekt=) z linku udostępniania. */
function sq_share_code($share_url) {
    $query = wp_parse_url((string) $share_url, PHP_URL_QUERY);
    if (!$query) return '';
    parse_str($query, $params);
    $code = isset($params['projekt']) ? (string) $params['projekt'] : '';
    return preg_match('/^[A-Za-z0-9._~-]{4,20000}$/', $code) ? $code : '';
}

function sq_offer_panel_url($quote_id) {
    $base = get_option('sq_offer_page_url');
    if (!$base) {
        $page = get_page_by_path('wyceny');
        $base = $page ? get_permalink($page) : home_url('/wyceny/');
    }
    return add_query_arg('sq_quote', (int) $quote_id, $base);
}

/** Wiersze danych klienta (e-mail, panel). */
function sq_customer_rows($customer, $with_contact = true) {
    $rows = array(array('Imię i nazwisko', $customer['name']));
    if ($with_contact) {
        $rows[] = array('Telefon', $customer['phone']);
        $rows[] = array('E-mail', $customer['email']);
    }
    $rows[] = array('Adres montażu', $customer['street'] . ', ' . $customer['postalCode'] . ' ' . $customer['city']);
    $rows[] = array('Podłoże', sq_option_label('surface', $customer['surface']));
    $rows[] = array('Wylewka', sq_option_label('slab', $customer['slab']));
    $rows[] = array('Termin montażu', sq_option_label('installDate', $customer['installDate']));
    if ($with_contact) $rows[] = array('Kontakt SMS', $customer['smsConsent'] ? 'Tak – klient zgadza się na SMS' : 'Nie');
    $rows[] = array('Uwagi', $customer['notes'] !== '' ? $customer['notes'] : '—');
    return $rows;
}

/** Odczyt i walidacja danych z formularza (zwraca tablicę lub komunikat błędu). */
function sq_parse_quote_customer($raw) {
    $raw = is_array($raw) ? $raw : array();
    $options = sq_quote_options();
    $choice = function ($group) use ($raw, $options) {
        $value = isset($raw[$group]) ? (string) $raw[$group] : '';
        return isset($options[$group][$value]) ? $value : '';
    };
    $customer = array(
        'name' => str_replace(array('<', '>', '"'), '', sq_text(isset($raw['name']) ? $raw['name'] : '', 120)),
        'phone' => sq_text(isset($raw['phone']) ? $raw['phone'] : '', 40),
        'email' => sanitize_email(isset($raw['email']) ? (string) $raw['email'] : ''),
        'street' => sq_text(isset($raw['street']) ? $raw['street'] : '', 160),
        'postalCode' => sq_text(isset($raw['postalCode']) ? $raw['postalCode'] : '', 12),
        'city' => sq_text(isset($raw['city']) ? $raw['city'] : '', 80),
        'notes' => mb_substr(sanitize_textarea_field(isset($raw['notes']) ? (string) $raw['notes'] : ''), 0, 3000),
        'surface' => $choice('surface'),
        'slab' => $choice('slab'),
        'installDate' => $choice('installDate'),
        'smsConsent' => !empty($raw['smsConsent']),
    );
    if ($customer['name'] === '' || $customer['phone'] === '' || $customer['street'] === '' || $customer['postalCode'] === '' || $customer['city'] === '' || !is_email($customer['email'])) {
        return 'Uzupełnij wymagane pola.';
    }
    return $customer;
}

function sq_parse_spec($raw) {
    $spec = array();
    if (!is_array($raw)) return $spec;
    foreach (array_slice($raw, 0, 80) as $row) {
        if (is_array($row) && isset($row[0])) {
            $spec[] = array(
                mb_substr(sanitize_text_field((string) $row[0]), 0, 80),
                mb_substr(sanitize_textarea_field(isset($row[1]) ? (string) $row[1] : ''), 0, 2000),
            );
        }
    }
    return $spec;
}

/** Zapisuje przesłany plik w chronionym katalogu; zwraca nazwę pliku lub ''. */
function sq_store_upload($field, $quote_id, $ext, $max_bytes, $magic = '') {
    if (empty($_FILES[$field]['tmp_name']) || !is_uploaded_file($_FILES[$field]['tmp_name'])) return '';
    if ((int) $_FILES[$field]['size'] > $max_bytes) return '';
    if ($magic !== '' && (string) file_get_contents($_FILES[$field]['tmp_name'], false, null, 0, strlen($magic)) !== $magic) return '';
    $name = 'zapytanie-' . (int) $quote_id . '-' . wp_generate_password(12, false, false) . '.' . $ext;
    return move_uploaded_file($_FILES[$field]['tmp_name'], sq_storage_dir() . '/' . $name) ? $name : '';
}

function sq_quote_file_path($quote_id, $meta_key) {
    $name = basename((string) get_post_meta($quote_id, $meta_key, true));
    if ($name === '') return '';
    $path = sq_storage_dir() . '/' . $name;
    return file_exists($path) ? $path : '';
}

/** Numer zapytania (Z-RRMMDD-XXXX) – nadaje konfigurator, serwer tylko sprawdza format. */
function sq_quote_number($raw, $quote_id) {
    $raw = strtoupper((string) $raw);
    if (preg_match('/^Z-\d{6}-[A-Z0-9]{4}$/', $raw)) return $raw;
    return 'Z-' . wp_date('ymd') . '-' . str_pad((string) ((int) $quote_id % 10000), 4, '0', STR_PAD_LEFT);
}

function sq_quote_number_of($quote_id) {
    $number = (string) get_post_meta($quote_id, '_sq_number', true);
    return $number !== '' ? $number : '#' . (int) $quote_id;
}

/* Odległość montażu dla PDF „dla firmy” (konfigurator pyta przed złożeniem PDF). */
add_action('wp_ajax_sq_distance', 'sq_distance_request');
add_action('wp_ajax_nopriv_sq_distance', 'sq_distance_request');
function sq_distance_request() {
    $ip = isset($_SERVER['REMOTE_ADDR']) ? sanitize_text_field(wp_unslash($_SERVER['REMOTE_ADDR'])) : 'x';
    $limit_key = 'sq_distance_' . md5($ip);
    $count = (int) get_transient($limit_key);
    if ($count >= 10) wp_send_json(array('ok' => false), 429);
    set_transient($limit_key, $count + 1, 600);
    $postal = sq_text(isset($_POST['postalCode']) ? wp_unslash($_POST['postalCode']) : '', 12);
    $city = sq_text(isset($_POST['city']) ? wp_unslash($_POST['city']) : '', 80);
    if ($city === '' && $postal === '') wp_send_json(array('ok' => false), 400);
    $distance = sq_distance_for($postal, $city);
    if (!is_array($distance)) wp_send_json(array('ok' => false));
    wp_send_json(array('ok' => true, 'label' => sq_distance_label($distance), 'km' => (int) $distance['km']));
}

function sq_quote_request() {
    $ip = isset($_SERVER['REMOTE_ADDR']) ? sanitize_text_field(wp_unslash($_SERVER['REMOTE_ADDR'])) : 'x';
    $limit_key = 'garage_quote_' . md5($ip);
    $count = (int) get_transient($limit_key);
    if ($count >= 5) {
        wp_send_json(array('ok' => false, 'message' => 'Wysłano już kilka zapytań. Spróbuj ponownie za kilka minut lub zadzwoń do nas.'), 429);
    }
    set_transient($limit_key, $count + 1, 600);

    $payload = json_decode(wp_unslash(isset($_POST['payload']) ? (string) $_POST['payload'] : ''), true);
    if (!is_array($payload)) wp_send_json(array('ok' => false, 'message' => 'Nieprawidłowe dane formularza.'), 400);
    if (!empty($payload['website'])) wp_send_json(array('ok' => true)); // pułapka na boty

    $customer = sq_parse_quote_customer(isset($payload['customer']) ? $payload['customer'] : array());
    if (!is_array($customer)) wp_send_json(array('ok' => false, 'message' => $customer), 400);

    $spec = sq_parse_spec(isset($payload['spec']) ? $payload['spec'] : array());
    $product = sq_text(isset($payload['product']) ? $payload['product'] : 'garaż', 40);
    if ($product === '') $product = 'garaż';
    $summary = sq_text(isset($payload['summary']) ? $payload['summary'] : '', 200);
    $share = esc_url_raw(isset($payload['shareUrl']) ? (string) $payload['shareUrl'] : '', array('https'));
    $price = isset($payload['estimatedPrice']) ? max(0, (float) $payload['estimatedPrice']) : 0;
    $config = (isset($_POST['config']) && strlen((string) $_POST['config']) < 300000) ? wp_unslash((string) $_POST['config']) : '';
    if ($config !== '' && !is_array(json_decode($config, true))) $config = '';

    $quote_id = wp_insert_post(array(
        'post_type' => 'sq_quote',
        'post_status' => 'publish',
        'post_title' => $customer['name'] . ' – ' . $customer['city'] . ' (' . $product . ')',
    ), true);
    if (is_wp_error($quote_id)) {
        wp_send_json(array('ok' => false, 'message' => 'Nie udało się zapisać zapytania. Spróbuj ponownie za chwilę lub zadzwoń do nas.'), 500);
    }

    $number = sq_quote_number(isset($payload['number']) ? $payload['number'] : '', $quote_id);
    update_post_meta($quote_id, '_sq_number', $number);
    wp_update_post(array('ID' => $quote_id, 'post_title' => $number . ' – ' . $customer['name'] . ', ' . $customer['city'] . ' (' . $product . ')'));
    $distance = sq_distance_for($customer['postalCode'], $customer['city']);
    update_post_meta($quote_id, '_sq_customer', $customer);
    update_post_meta($quote_id, '_sq_spec', $spec);
    update_post_meta($quote_id, '_sq_product', $product);
    update_post_meta($quote_id, '_sq_summary', $summary);
    update_post_meta($quote_id, '_sq_share', $share);
    update_post_meta($quote_id, '_sq_price', $price);
    update_post_meta($quote_id, '_sq_status', 'nowe');
    update_post_meta($quote_id, '_sq_distance', $distance);
    update_post_meta($quote_id, '_sq_distance_km', is_array($distance) ? (int) $distance['km'] : -1);
    if ($config !== '') update_post_meta($quote_id, '_sq_config', wp_slash($config));
    $pdf = sq_store_upload('pdf', $quote_id, 'pdf', 8000000, '%PDF-');
    if ($pdf) update_post_meta($quote_id, '_sq_pdf', $pdf);
    $pdf_company = sq_store_upload('pdf_company', $quote_id, 'pdf', 8000000, '%PDF-');
    if ($pdf_company) update_post_meta($quote_id, '_sq_pdf_company', $pdf_company);
    $image = sq_store_upload('image', $quote_id, 'jpg', 3000000);
    if ($image) update_post_meta($quote_id, '_sq_image', $image);

    $sent_company = sq_send_company_email($quote_id);
    $sent_customer = sq_send_customer_email($quote_id);
    update_post_meta($quote_id, '_sq_mail_company', $sent_company ? 1 : 0);
    update_post_meta($quote_id, '_sq_mail_customer', $sent_customer ? 1 : 0);

    // Zapytanie jest zapisane w panelu, więc nawet przy problemie z pocztą nie przepada.
    wp_send_json(array('ok' => true, 'id' => (int) $quote_id, 'confirmation' => $sent_customer));
}

function sq_quote_attachments($quote_id) {
    $files = array();
    $pdf = sq_quote_file_path($quote_id, '_sq_pdf');
    if ($pdf) $files[] = $pdf;
    $image = sq_quote_file_path($quote_id, '_sq_image');
    if ($image) $files[] = $image;
    return $files;
}

/**
 * Kopie załączników z czytelnymi nazwami (zwraca [pliki, katalog do sprzątnięcia]).
 * Dla firmy: PDF z kartą zapytania, ceną i listą materiałów (gdy jest), inaczej ten sam co klient.
 */
function sq_named_attachments($quote_id, $for_company = false) {
    $dir = trailingslashit(get_temp_dir()) . 'sq-mail-' . wp_generate_password(10, false, false);
    wp_mkdir_p($dir);
    $files = array();
    $company_pdf = $for_company ? sq_quote_file_path($quote_id, '_sq_pdf_company') : '';
    $slug = sanitize_file_name(strtolower(sq_quote_number_of($quote_id)));
    if ($company_pdf && @copy($company_pdf, $dir . '/zapytanie-' . $slug . '.pdf')) $files[] = $dir . '/zapytanie-' . $slug . '.pdf';
    foreach (sq_quote_attachments($quote_id) as $source) {
        $is_pdf = substr($source, -4) === '.pdf';
        if ($is_pdf && $company_pdf) continue;
        $target = $dir . '/' . ($is_pdf ? 'wizualizacja-i-rzuty.pdf' : 'podglad.jpg');
        if (@copy($source, $target)) $files[] = $target;
    }
    return array($files, $dir);
}

function sq_cleanup_dir($dir) {
    foreach ((array) glob($dir . '/*') as $file) @unlink($file);
    @rmdir($dir);
}

function sq_send_company_email($quote_id) {
    $customer = get_post_meta($quote_id, '_sq_customer', true);
    if (!is_array($customer)) return false;
    $spec = get_post_meta($quote_id, '_sq_spec', true);
    $spec = is_array($spec) ? $spec : array();
    $product = (string) get_post_meta($quote_id, '_sq_product', true);
    $summary = (string) get_post_meta($quote_id, '_sq_summary', true);
    $share = (string) get_post_meta($quote_id, '_sq_share', true);
    $price = (float) get_post_meta($quote_id, '_sq_price', true);
    $number = sq_quote_number_of($quote_id);
    $internal = array(array('Numer zapytania', $number), array('Odległość montażu', sq_distance_label(get_post_meta($quote_id, '_sq_distance', true))));
    if ($price > 0) $internal[] = array('Cena z cennika', number_format_i18n(round($price)) . ' zł (wyliczona w konfiguratorze – klient jej nie widział, tylko do wglądu)');

    list($files, $dir) = sq_named_attachments($quote_id, true);
    $has_company_pdf = (bool) sq_quote_file_path($quote_id, '_sq_pdf_company');
    $buttons = ($share ? sq_mail_button($share, 'Otwórz konfigurację klienta w konfiguratorze') : '')
        . sq_mail_button(admin_url('post.php?post=' . (int) $quote_id . '&action=edit'), 'Otwórz zapytanie w panelu', '#0f172a')
        . sq_mail_button(sq_offer_panel_url($quote_id), 'Utwórz ofertę z tego zapytania', '#16a34a');
    $html = '<div style="font-family:Arial,Helvetica,sans-serif;max-width:720px;color:#0f172a">'
        . '<h2 style="margin:0 0 4px;font-size:20px">Nowe zapytanie o wycenę ' . esc_html($number) . ' – ' . esc_html($product) . '</h2>'
        . '<p style="margin:0;color:#64748b;font-size:13px">' . esc_html($summary) . '</p>'
        . sq_mail_table('Dane klienta', sq_customer_rows($customer))
        . sq_mail_table('Specyfikacja z konfiguratora', $spec)
        . sq_mail_table('Informacje wewnętrzne', $internal)
        . '<p style="margin:20px 0">' . $buttons . '</p>'
        . '<p style="color:#64748b;font-size:12px">' . ($has_company_pdf
            ? 'W załączniku: PDF dla firmy – na początku karta zapytania (dane klienta, odległość, link do projektu, cena z rozbiciem na pozycje), lista materiałów na każdą ścianę, a dalej wizualizacja z każdej strony, wymiary i rzuty techniczne.'
            : 'W załączniku: PDF z wizualizacją z każdej strony, wymiarami, rzutami technicznymi i pełną specyfikacją.')
        . ' Projekt otworzysz przyciskiem „Otwórz konfigurację klienta w konfiguratorze”. Odpowiedz na tę wiadomość, aby napisać bezpośrednio do klienta.</p></div>';
    $headers = array('Content-Type: text/html; charset=UTF-8', 'Reply-To: ' . $customer['name'] . ' <' . $customer['email'] . '>');
    $subject = 'Zapytanie ' . $number . ': ' . $product . ' – ' . $customer['name'] . ', ' . $customer['city'];
    $sent = wp_mail(sq_company_email(), $subject, $html, $headers, $files);
    sq_cleanup_dir($dir);
    return (bool) $sent;
}

function sq_send_customer_email($quote_id) {
    $customer = get_post_meta($quote_id, '_sq_customer', true);
    if (!is_array($customer) || !is_email($customer['email'])) return false;
    $spec = get_post_meta($quote_id, '_sq_spec', true);
    $spec = is_array($spec) ? $spec : array();
    $product = (string) get_post_meta($quote_id, '_sq_product', true);
    $summary = (string) get_post_meta($quote_id, '_sq_summary', true);
    $share = (string) get_post_meta($quote_id, '_sq_share', true);
    list($files, $dir) = sq_named_attachments($quote_id);
    $company = sq_company_email();
    $first_name = trim(strtok($customer['name'], ' '));
    $html = '<div style="font-family:Arial,Helvetica,sans-serif;max-width:640px;color:#0f172a;line-height:1.5">'
        . '<h2 style="margin:0 0 10px;font-size:20px">Dziękujemy za zapytanie o wycenę!</h2>'
        . '<p style="margin:0 0 10px">Dzień dobry' . ($first_name !== '' ? ' ' . esc_html($first_name) : '') . ',</p>'
        . '<p style="margin:0 0 10px">otrzymaliśmy Twój projekt (' . esc_html($product) . ($summary !== '' ? ', ' . esc_html(preg_replace('/^\S+\s/u', '', $summary)) : '') . '). '
        . 'Przygotujemy wycenę z montażem i skontaktujemy się telefonicznie lub e-mailem.</p>'
        . '<p style="margin:0 0 10px;padding:10px 12px;background:#fffbeb;border-radius:8px;color:#78350f"><strong>Ważne:</strong> nie wykonujemy podłoża ani fundamentów. Utwardzone, wypoziomowane podłoże (np. płytę betonową) trzeba przygotować we własnym zakresie przed montażem. Kalkulator fundamentu w konfiguratorze jest tylko poglądowy.</p>'
        . (!empty($files) ? '<p style="margin:0 0 10px">W załączniku przesyłamy wizualizację Twojego projektu z wymiarami i rzutami – przyda się podczas rozmowy z naszym doradcą.</p>' : '')
        . ($share ? '<p style="margin:16px 0">' . sq_mail_button($share, 'Otwórz swój projekt w konfiguratorze') . '</p>' : '')
        . sq_mail_table('Twoje dane', sq_customer_rows($customer, false))
        . sq_mail_table('Podsumowanie projektu', $spec)
        . '<p style="margin:22px 0 4px">Masz pytania lub chcesz coś zmienić? Odpowiedz na tę wiadomość albo zadzwoń: <strong>+48 512 395 660</strong>.</p>'
        . '<p style="margin:0;color:#64748b;font-size:12px">Stal Euro – producent garaży blaszanych, wiat i pergoli. E-PROM Sp. z o.o., ul. Węgierska 213A, 33-300 Nowy Sącz. '
        . 'Wiadomość wysłana automatycznie po wysłaniu formularza „Poproś o wycenę”. Informacje o przetwarzaniu danych: <a href="' . esc_url(home_url('/polityka-prywatnosci/')) . '">polityka prywatności</a>.</p></div>';
    $headers = array('Content-Type: text/html; charset=UTF-8', 'Reply-To: Stal Euro <' . $company . '>');
    $sent = wp_mail($customer['email'], 'Potwierdzenie zapytania o wycenę – Stal Euro', $html, $headers, $files);
    sq_cleanup_dir($dir);
    return (bool) $sent;
}
