<?php
if (!defined('ABSPATH')) exit;

/** Kto może przeglądać zapytania i statystyki: administrator, kierownik sklepu i osoby z dostępem do panelu wycen. */
function sq_user_can_manage($user_id = 0) {
    $user = $user_id ? get_userdata($user_id) : wp_get_current_user();
    if (!$user || !$user->exists()) return false;
    return user_can($user, 'manage_options') || user_can($user, 'manage_woocommerce') || user_can($user, 'garage_create_offers');
}

// Uprawnienie „sq_manage_quotes” przyznawane dynamicznie (bez zmiany ról w bazie).
add_filter('user_has_cap', 'sq_grant_quote_cap', 10, 4);
function sq_grant_quote_cap($allcaps, $caps, $args, $user) {
    if (!in_array('sq_manage_quotes', (array) $caps, true)) return $allcaps;
    if (!empty($allcaps['manage_options']) || !empty($allcaps['manage_woocommerce']) || !empty($allcaps['garage_create_offers'])) {
        $allcaps['sq_manage_quotes'] = true;
    }
    return $allcaps;
}

function sq_company_email() {
    $email = sanitize_email((string) get_option('garage_quote_email', SQ_COMPANY_EMAIL_DEFAULT));
    return $email ? $email : SQ_COMPANY_EMAIL_DEFAULT;
}

function sq_text($value, $max) {
    return mb_substr(sanitize_text_field(is_scalar($value) ? (string) $value : ''), 0, $max);
}

/** Katalog na PDF-y z zapytaniami: losowa nazwa, zablokowany przed dostępem z internetu. */
function sq_storage_dir() {
    $key = get_option('sq_storage_key');
    if (!$key) {
        $key = wp_generate_password(24, false, false);
        update_option('sq_storage_key', $key, false);
    }
    $upload = wp_upload_dir();
    $dir = trailingslashit($upload['basedir']) . 'sq-quotes-' . $key;
    if (!is_dir($dir)) wp_mkdir_p($dir);
    if (!file_exists($dir . '/index.php')) @file_put_contents($dir . '/index.php', "<?php // Brak dostępu.\n");
    if (!file_exists($dir . '/.htaccess')) @file_put_contents($dir . '/.htaccess', "Require all denied\nDeny from all\n");
    return $dir;
}

/** Tabela HTML do e-maili. */
function sq_mail_table($title, $rows) {
    if (!$rows) return '';
    $html = '<h3 style="margin:22px 0 8px;font-size:15px;color:#0f172a">' . esc_html($title) . '</h3>'
        . '<table cellspacing="0" cellpadding="0" style="border-collapse:collapse;width:100%;border:1px solid #e2e8f0">';
    foreach (array_values($rows) as $i => $row) {
        $html .= '<tr style="background:' . ($i % 2 ? '#ffffff' : '#f8fafc') . '">'
            . '<td style="padding:7px 10px;color:#64748b;font-size:13px;vertical-align:top;width:190px">' . esc_html($row[0]) . '</td>'
            . '<td style="padding:7px 10px;color:#0f172a;font-size:13px;font-weight:600">' . nl2br(esc_html($row[1])) . '</td></tr>';
    }
    return $html . '</table>';
}

function sq_mail_button($url, $label, $color = '#dc2626') {
    return '<a href="' . esc_url($url) . '" style="display:inline-block;margin:6px 8px 6px 0;background:' . esc_attr($color) . ';color:#ffffff;padding:11px 16px;border-radius:8px;text-decoration:none;font-weight:bold;font-size:14px">' . esc_html($label) . '</a>';
}
