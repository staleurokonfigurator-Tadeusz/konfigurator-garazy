<?php
if (!defined('ABSPATH')) exit;

/* Panel zapytań: kolumny, filtr statusu, szczegóły, pobieranie PDF i oferta jednym kliknięciem. */

add_filter('manage_sq_quote_posts_columns', 'sq_quote_columns');
function sq_quote_columns($columns) {
    return array(
        'cb' => isset($columns['cb']) ? $columns['cb'] : '<input type="checkbox" />',
        'title' => 'Klient',
        'sq_status' => 'Status',
        'sq_phone' => 'Telefon',
        'sq_product' => 'Projekt',
        'sq_distance' => 'Odległość',
        'date' => 'Data',
    );
}

function sq_status_badge($status) {
    $colors = array('nowe' => '#dc2626', 'w_wycenie' => '#d97706', 'oferta' => '#2563eb', 'zamowione' => '#16a34a', 'zamkniete' => '#6b7280');
    $labels = sq_quote_statuses();
    return '<span style="display:inline-block;padding:2px 9px;border-radius:999px;color:#fff;font-weight:600;font-size:12px;background:' . esc_attr($colors[$status]) . '">' . esc_html($labels[$status]) . '</span>';
}

add_action('manage_sq_quote_posts_custom_column', 'sq_quote_column_value', 10, 2);
function sq_quote_column_value($column, $post_id) {
    $customer = get_post_meta($post_id, '_sq_customer', true);
    $customer = is_array($customer) ? $customer : array();
    switch ($column) {
        case 'sq_status':
            echo sq_status_badge(sq_quote_status($post_id));
            break;
        case 'sq_phone':
            if (!empty($customer['phone'])) echo '<a href="tel:' . esc_attr(preg_replace('/[^0-9+]/', '', $customer['phone'])) . '">' . esc_html($customer['phone']) . '</a>';
            if (!empty($customer['email'])) echo '<br><a href="mailto:' . esc_attr($customer['email']) . '">' . esc_html($customer['email']) . '</a>';
            break;
        case 'sq_product':
            echo esc_html((string) get_post_meta($post_id, '_sq_summary', true));
            break;
        case 'sq_distance':
            $distance = get_post_meta($post_id, '_sq_distance', true);
            echo is_array($distance) ? esc_html($distance['km'] . ' km' . (!empty($distance['road']) ? '' : ' (prosta)')) : '—';
            break;
    }
}

add_filter('manage_edit-sq_quote_sortable_columns', function ($columns) {
    $columns['sq_distance'] = 'sq_distance';
    return $columns;
});

add_action('restrict_manage_posts', 'sq_quote_status_filter');
function sq_quote_status_filter($post_type) {
    if ($post_type !== 'sq_quote') return;
    $current = isset($_GET['sq_status']) ? sanitize_key(wp_unslash($_GET['sq_status'])) : '';
    echo '<select name="sq_status"><option value="">Wszystkie statusy</option>';
    foreach (sq_quote_statuses() as $key => $label) {
        echo '<option value="' . esc_attr($key) . '"' . selected($current, $key, false) . '>' . esc_html($label) . '</option>';
    }
    echo '</select>';
}

add_action('pre_get_posts', 'sq_quote_admin_query');
function sq_quote_admin_query($query) {
    if (!is_admin() || !$query->is_main_query() || $query->get('post_type') !== 'sq_quote') return;
    $status = isset($_GET['sq_status']) ? sanitize_key(wp_unslash($_GET['sq_status'])) : '';
    if ($status !== '' && array_key_exists($status, sq_quote_statuses())) {
        $query->set('meta_query', array(array('key' => '_sq_status', 'value' => $status)));
    }
    if ($query->get('orderby') === 'sq_distance') {
        $query->set('meta_key', '_sq_distance_km');
        $query->set('orderby', 'meta_value_num');
    }
}

// Liczba nowych zapytań przy pozycji „Zapytania” w menu.
add_action('admin_menu', 'sq_quote_menu_badge', 99);
function sq_quote_menu_badge() {
    global $menu;
    if (!current_user_can('sq_manage_quotes') || !is_array($menu)) return;
    $new = new WP_Query(array('post_type' => 'sq_quote', 'post_status' => 'publish', 'fields' => 'ids', 'posts_per_page' => 1, 'no_found_rows' => false,
        'meta_query' => array(array('key' => '_sq_status', 'value' => 'nowe'))));
    if (!$new->found_posts) return;
    foreach ($menu as $index => $item) {
        if (isset($item[2]) && $item[2] === 'edit.php?post_type=sq_quote') {
            $menu[$index][0] .= ' <span class="awaiting-mod"><span class="pending-count">' . (int) $new->found_posts . '</span></span>';
        }
    }
}

add_action('add_meta_boxes_sq_quote', 'sq_quote_meta_boxes');
function sq_quote_meta_boxes() {
    add_meta_box('sq_quote_details', 'Szczegóły zapytania', 'sq_quote_details_box', 'sq_quote', 'normal', 'high');
    add_meta_box('sq_quote_actions', 'Status i działania', 'sq_quote_actions_box', 'sq_quote', 'side', 'high');
}

function sq_admin_table($title, $rows) {
    if (!$rows) return;
    echo '<h3 style="margin:18px 0 6px">' . esc_html($title) . '</h3><table class="widefat striped"><tbody>';
    foreach ($rows as $row) echo '<tr><th style="width:200px">' . esc_html($row[0]) . '</th><td>' . nl2br(esc_html($row[1])) . '</td></tr>';
    echo '</tbody></table>';
}

function sq_quote_details_box($post) {
    $customer = get_post_meta($post->ID, '_sq_customer', true);
    if (!is_array($customer)) { echo '<p>Brak danych.</p>'; return; }
    $price = (float) get_post_meta($post->ID, '_sq_price', true);
    $internal = array(array('Odległość montażu', sq_distance_label(get_post_meta($post->ID, '_sq_distance', true))));
    if ($price > 0) $internal[] = array('Cena z cennika', number_format_i18n(round($price)) . ' zł (klient jej nie widział)');
    $internal[] = array('E-mail do firmy', get_post_meta($post->ID, '_sq_mail_company', true) ? 'wysłany' : 'nie udało się wysłać');
    $internal[] = array('Potwierdzenie dla klienta', get_post_meta($post->ID, '_sq_mail_customer', true) ? 'wysłane' : 'nie udało się wysłać');
    $offer = (int) get_post_meta($post->ID, '_sq_offer_id', true);
    if ($offer) $internal[] = array('Oferta', (string) get_post_meta($post->ID, '_sq_offer_number', true));
    echo '<p style="font-size:14px"><strong>' . esc_html((string) get_post_meta($post->ID, '_sq_summary', true)) . '</strong></p>';
    sq_admin_table('Dane klienta', sq_customer_rows($customer));
    $spec = get_post_meta($post->ID, '_sq_spec', true);
    sq_admin_table('Specyfikacja z konfiguratora', is_array($spec) ? $spec : array());
    sq_admin_table('Informacje wewnętrzne', $internal);
}

function sq_quote_file_url($quote_id, $kind) {
    return wp_nonce_url(admin_url('admin-post.php?action=sq_quote_file&quote=' . (int) $quote_id . '&kind=' . $kind), 'sq_quote_file_' . (int) $quote_id);
}

function sq_quote_actions_box($post) {
    $status = sq_quote_status($post->ID);
    $customer = get_post_meta($post->ID, '_sq_customer', true);
    $customer = is_array($customer) ? $customer : array();
    $share = (string) get_post_meta($post->ID, '_sq_share', true);
    wp_nonce_field('sq_quote_status', 'sq_quote_status_nonce');
    echo '<p><label for="sq_status_field"><strong>Status</strong></label><br><select id="sq_status_field" name="sq_status_field" style="width:100%">';
    foreach (sq_quote_statuses() as $key => $label) echo '<option value="' . esc_attr($key) . '"' . selected($status, $key, false) . '>' . esc_html($label) . '</option>';
    echo '</select></p><p class="description">Zapisz przyciskiem „Aktualizuj”.</p><hr>';
    $button = function ($url, $label, $primary = false) {
        echo '<p><a class="button ' . ($primary ? 'button-primary' : '') . '" style="width:100%;text-align:center" href="' . esc_url($url) . '" target="_blank" rel="noopener">' . esc_html($label) . '</a></p>';
    };
    $button(sq_offer_panel_url($post->ID), 'Utwórz ofertę z zapytania', true);
    if ($share) $button($share, 'Otwórz konfigurację w konfiguratorze');
    if (sq_quote_file_path($post->ID, '_sq_pdf_company')) $button(sq_quote_file_url($post->ID, 'company'), 'Pobierz PDF dla firmy (cena, materiały)');
    if (sq_quote_file_path($post->ID, '_sq_pdf')) $button(sq_quote_file_url($post->ID, 'pdf'), 'Pobierz PDF klienta (wizualizacja)');
    if (sq_quote_file_path($post->ID, '_sq_image')) $button(sq_quote_file_url($post->ID, 'image'), 'Pobierz podgląd (JPG)');
    if (get_post_meta($post->ID, '_sq_config', true)) {
        echo '<p style="margin-top:14px"><a href="' . esc_url(sq_quote_file_url($post->ID, 'config')) . '">Kopia zapasowa konfiguracji (JSON)</a><br><span class="description">Plik techniczny – można go wczytać w panelu wycen przyciskiem „Wczytaj”. Do podglądu użyj przycisku „Otwórz konfigurację”.</span></p>';
    }
    if (!empty($customer['phone'])) $button('tel:' . preg_replace('/[^0-9+]/', '', $customer['phone']), 'Zadzwoń: ' . $customer['phone']);
    if (!empty($customer['email'])) $button('mailto:' . $customer['email'] . '?subject=' . rawurlencode('Wycena – Stal Euro'), 'Napisz e-mail');
}

add_action('save_post_sq_quote', 'sq_quote_save_status');
function sq_quote_save_status($post_id) {
    if (!isset($_POST['sq_quote_status_nonce']) || !wp_verify_nonce(sanitize_text_field(wp_unslash($_POST['sq_quote_status_nonce'])), 'sq_quote_status')) return;
    if (defined('DOING_AUTOSAVE') && DOING_AUTOSAVE) return;
    if (!current_user_can('edit_post', $post_id)) return;
    $status = isset($_POST['sq_status_field']) ? sanitize_key(wp_unslash($_POST['sq_status_field'])) : '';
    if (array_key_exists($status, sq_quote_statuses())) update_post_meta($post_id, '_sq_status', $status);
}

// Otwarcie zapytania przez handlowca zmienia status „Nowe” na „W wycenie”.
add_action('load-post.php', 'sq_quote_mark_opened');
function sq_quote_mark_opened() {
    $post_id = isset($_GET['post']) ? absint($_GET['post']) : 0;
    if ($post_id && get_post_type($post_id) === 'sq_quote' && current_user_can('edit_post', $post_id) && sq_quote_status($post_id) === 'nowe' && empty($_POST)) {
        update_post_meta($post_id, '_sq_status', 'w_wycenie');
    }
}

add_action('admin_post_sq_quote_file', 'sq_quote_file_download');
function sq_quote_file_download() {
    $quote_id = isset($_GET['quote']) ? absint($_GET['quote']) : 0;
    if (!$quote_id || !current_user_can('sq_manage_quotes') || get_post_type($quote_id) !== 'sq_quote') wp_die('Brak dostępu.', 403);
    check_admin_referer('sq_quote_file_' . $quote_id);
    $kind = isset($_GET['kind']) ? sanitize_key(wp_unslash($_GET['kind'])) : '';
    nocache_headers();
    if ($kind === 'config') {
        header('Content-Type: application/json; charset=utf-8');
        header('Content-Disposition: attachment; filename="konfiguracja-' . $quote_id . '.json"');
        echo (string) get_post_meta($quote_id, '_sq_config', true);
        exit;
    }
    $meta = $kind === 'image' ? '_sq_image' : ($kind === 'company' ? '_sq_pdf_company' : '_sq_pdf');
    $path = sq_quote_file_path($quote_id, $meta);
    if (!$path) wp_die('Plik nie istnieje.', 404);
    $slug = sanitize_file_name(strtolower(sq_quote_number_of($quote_id)));
    header('Content-Type: ' . ($kind === 'image' ? 'image/jpeg' : 'application/pdf'));
    header('Content-Disposition: ' . ($kind === 'image' ? 'attachment' : 'inline') . '; filename="zapytanie-' . $slug . ($kind === 'company' ? '-dla-firmy' : '') . ($kind === 'image' ? '.jpg' : '.pdf') . '"');
    header('Content-Length: ' . filesize($path));
    readfile($path);
    exit;
}

// Pliki zapytania znikają razem z nim (po opróżnieniu kosza).
add_action('before_delete_post', 'sq_quote_delete_files');
function sq_quote_delete_files($post_id) {
    if (get_post_type($post_id) !== 'sq_quote') return;
    foreach (array('_sq_pdf', '_sq_pdf_company', '_sq_image') as $key) {
        $path = sq_quote_file_path($post_id, $key);
        if ($path) @unlink($path);
    }
}

/* Oferta z zapytania: panel wycen otwiera projekt klienta z wypełnionymi danymi. */
add_filter('do_shortcode_tag', 'sq_offer_panel_prefill', 10, 2);
function sq_offer_panel_prefill($output, $tag) {
    if ($tag !== 'garage_offer_panel' || empty($_GET['sq_quote']) || !current_user_can('sq_manage_quotes')) return $output;
    $quote_id = absint($_GET['sq_quote']);
    if (get_post_type($quote_id) !== 'sq_quote') return $output;
    $customer = get_post_meta($quote_id, '_sq_customer', true);
    $customer = is_array($customer) ? $customer : array();
    $notes = array();
    if (!empty($customer['notes'])) $notes[] = $customer['notes'];
    foreach (array('surface' => 'Podłoże', 'slab' => 'Wylewka', 'installDate' => 'Termin') as $key => $label) {
        if (!empty($customer[$key])) $notes[] = $label . ': ' . sq_option_label($key, $customer[$key]);
    }
    $extra = array(
        'offer_customer' => base64_encode(wp_json_encode(array(
            'brand' => 'staleuro',
            'name' => isset($customer['name']) ? $customer['name'] : '',
            'email' => isset($customer['email']) ? $customer['email'] : '',
            'phone' => isset($customer['phone']) ? $customer['phone'] : '',
            'address' => isset($customer['street']) ? trim($customer['street'] . ', ' . $customer['postalCode'] . ' ' . $customer['city'], ', ') : '',
            'notes' => mb_substr(implode("\n", $notes), 0, 1200),
            'quoteId' => $quote_id,
        ))),
    );
    $code = sq_share_code(get_post_meta($quote_id, '_sq_share', true));
    if ($code !== '') $extra['share_config'] = $code;
    $banner = '<div style="margin:0 0 12px;padding:10px 14px;border-radius:10px;background:#ecfdf5;color:#065f46;font-weight:600">Oferta do zapytania: ' . esc_html(get_the_title($quote_id)) . ' – projekt i dane klienta są już wczytane.</div>';
    $output = preg_replace_callback('/(<iframe\b[^>]*\ssrc=")([^"]+)(")/i', function ($m) use ($extra) {
        $src = html_entity_decode($m[2], ENT_QUOTES);
        return $m[1] . esc_url(add_query_arg(array_map('rawurlencode', $extra), $src)) . $m[3];
    }, $output, 1);
    return $banner . $output;
}

// Po zapisaniu oferty w panelu zapytanie dostaje status „Wysłana oferta” i numer oferty.
add_filter('rest_request_after_callbacks', 'sq_offer_created_link', 10, 3);
function sq_offer_created_link($response, $handler, $request) {
    if (!($request instanceof WP_REST_Request) || $request->get_method() !== 'POST' || $request->get_route() !== '/garage/v1/offers') return $response;
    if (is_wp_error($response)) return $response;
    $data = $response instanceof WP_REST_Response ? $response->get_data() : $response;
    if (!is_array($data) || empty($data['id'])) return $response;
    $payload = json_decode(wp_unslash((string) $request->get_param('payload')), true);
    $source = is_array($payload) && isset($payload['sourceUrl']) ? (string) $payload['sourceUrl'] : '';
    $query = wp_parse_url($source, PHP_URL_QUERY);
    if (!$query) return $response;
    parse_str($query, $params);
    $quote_id = isset($params['sq_quote']) ? absint($params['sq_quote']) : 0;
    if ($quote_id && get_post_type($quote_id) === 'sq_quote' && current_user_can('edit_post', $quote_id)) {
        update_post_meta($quote_id, '_sq_offer_id', (int) $data['id']);
        update_post_meta($quote_id, '_sq_offer_number', isset($data['offerNumber']) ? sanitize_text_field($data['offerNumber']) : '');
        update_post_meta($quote_id, '_sq_status', 'oferta');
    }
    return $response;
}
