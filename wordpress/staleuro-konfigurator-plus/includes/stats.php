<?php
if (!defined('ABSPATH')) exit;

/*
 * Statystyki konfiguratora: zbiorcze liczniki dzienne (bez cookies, bez adresów IP i danych osobowych).
 * Pracownicy (zalogowani z dostępem do zapytań) nie są liczeni.
 */

function sq_stats_table() {
    global $wpdb;
    return $wpdb->prefix . 'sq_stats';
}

function sq_stats_install() {
    global $wpdb;
    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    $table = sq_stats_table();
    $charset = $wpdb->get_charset_collate();
    dbDelta("CREATE TABLE {$table} (
  day date NOT NULL,
  event varchar(40) NOT NULL,
  label varchar(100) NOT NULL DEFAULT '',
  hits int(10) unsigned NOT NULL DEFAULT 0,
  PRIMARY KEY  (day,event,label)
) {$charset};");
}

function sq_stats_events() {
    return array(
        'open' => 'Otwarcia konfiguratora',
        'step' => 'Kroki',
        'quote_open' => 'Otwarte formularze wyceny',
        'quote_sent' => 'Wysłane zapytania',
        'visualization' => 'Pobrane wizualizacje PDF',
        'share' => 'Udostępnione projekty',
        'ar' => 'Podglądy AR',
        'product' => 'Produkt w zapytaniach',
        'size' => 'Wymiary w zapytaniach',
        'roof' => 'Dach w zapytaniach',
        'color' => 'Kolor ścian w zapytaniach',
        'gates' => 'Liczba bram w zapytaniach',
    );
}

function sq_stats_record($event, $label = '') {
    global $wpdb;
    $wpdb->query($wpdb->prepare(
        'INSERT INTO ' . sq_stats_table() . ' (day, event, label, hits) VALUES (%s, %s, %s, 1) ON DUPLICATE KEY UPDATE hits = hits + 1',
        current_time('Y-m-d'), $event, $label
    ));
}

add_action('wp_ajax_sq_stat', 'sq_stats_endpoint');
add_action('wp_ajax_nopriv_sq_stat', 'sq_stats_endpoint');
function sq_stats_endpoint() {
    if (current_user_can('sq_manage_quotes')) wp_send_json(array('ok' => true, 'skipped' => true));
    $ip = isset($_SERVER['REMOTE_ADDR']) ? sanitize_text_field(wp_unslash($_SERVER['REMOTE_ADDR'])) : 'x';
    $limit_key = 'sq_stat_' . md5($ip . gmdate('YmdH'));
    $count = (int) get_transient($limit_key);
    if ($count > 400) wp_send_json(array('ok' => false), 429);
    $events = json_decode(wp_unslash(isset($_POST['events']) ? (string) $_POST['events'] : ''), true);
    if (!is_array($events)) wp_send_json(array('ok' => false), 400);
    $allowed = sq_stats_events();
    $saved = 0;
    foreach (array_slice($events, 0, 20) as $item) {
        if (!is_array($item) || !isset($item['name']) || !isset($allowed[$item['name']])) continue;
        $label = isset($item['label']) ? mb_substr(sanitize_text_field((string) $item['label']), 0, 100) : '';
        sq_stats_record($item['name'], $label);
        $saved++;
    }
    set_transient($limit_key, $count + $saved, HOUR_IN_SECONDS);
    wp_send_json(array('ok' => true, 'saved' => $saved));
}

add_action('admin_menu', 'sq_stats_menu');
function sq_stats_menu() {
    add_submenu_page('edit.php?post_type=sq_quote', 'Statystyki konfiguratora', 'Statystyki', 'sq_manage_quotes', 'sq-stats', 'sq_stats_page');
}

function sq_stats_totals($from) {
    global $wpdb;
    $rows = $wpdb->get_results($wpdb->prepare('SELECT event, label, SUM(hits) AS hits FROM ' . sq_stats_table() . ' WHERE day >= %s GROUP BY event, label ORDER BY hits DESC', $from), ARRAY_A);
    $totals = array();
    foreach ((array) $rows as $row) $totals[$row['event']][$row['label']] = (int) $row['hits'];
    return $totals;
}

function sq_stats_page() {
    global $wpdb;
    $days = isset($_GET['days']) ? absint($_GET['days']) : 30;
    if (!in_array($days, array(7, 30, 90, 365), true)) $days = 30;
    $from = gmdate('Y-m-d', strtotime(current_time('Y-m-d')) - ($days - 1) * DAY_IN_SECONDS);
    $totals = sq_stats_totals($from);
    $sum = function ($event) use ($totals) { return isset($totals[$event]) ? array_sum($totals[$event]) : 0; };
    $opens = $sum('open');
    $steps = isset($totals['step']) ? $totals['step'] : array();
    $percent = function ($value) use ($opens) { return $opens > 0 ? round(100 * $value / $opens) . '%' : '—'; };
    $funnel = array(array('Otwarcia konfiguratora', $opens));
    foreach (array('dach' => 'Krok 1 – dach', 'wymiary' => 'Krok 2 – wymiary', 'bramy' => 'Krok 3 – bramy i okna', 'opcje' => 'Krok 4 – opcje i kolory') as $key => $label) {
        $funnel[] = array($label, isset($steps[$key]) ? $steps[$key] : 0);
    }
    $funnel[] = array('Otwarte formularze wyceny', $sum('quote_open'));
    $funnel[] = array('Wysłane zapytania', $sum('quote_sent'));
    echo '<div class="wrap"><h1>Statystyki konfiguratora</h1>';
    echo '<p>Liczniki zbiorcze bez plików cookies i bez danych osobowych. Wizyty pracowników zalogowanych do panelu nie są liczone.</p><p>';
    foreach (array(7 => '7 dni', 30 => '30 dni', 90 => '90 dni', 365 => 'rok') as $value => $label) {
        $url = add_query_arg(array('post_type' => 'sq_quote', 'page' => 'sq-stats', 'days' => $value), admin_url('edit.php'));
        echo '<a class="button ' . ($value === $days ? 'button-primary' : '') . '" href="' . esc_url($url) . '">' . esc_html($label) . '</a> ';
    }
    echo '</p><h2>Ścieżka klienta (ostatnie ' . (int) $days . ' dni)</h2><table class="widefat striped" style="max-width:720px"><thead><tr><th>Etap</th><th>Liczba</th><th>% otwarć</th><th></th></tr></thead><tbody>';
    foreach ($funnel as $row) {
        $width = $opens > 0 ? min(100, round(100 * $row[1] / $opens)) : 0;
        echo '<tr><td>' . esc_html($row[0]) . '</td><td><strong>' . (int) $row[1] . '</strong></td><td>' . esc_html($percent($row[1])) . '</td><td style="width:220px"><div style="height:10px;border-radius:5px;background:#fee2e2"><div style="height:10px;border-radius:5px;background:#dc2626;width:' . (int) $width . '%"></div></div></td></tr>';
    }
    echo '</tbody></table>';
    echo '<h2>Inne działania</h2><table class="widefat striped" style="max-width:720px"><tbody>';
    foreach (array('visualization', 'share', 'ar') as $event) echo '<tr><td>' . esc_html(sq_stats_events()[$event]) . '</td><td><strong>' . (int) $sum($event) . '</strong></td></tr>';
    echo '</tbody></table>';
    echo '<h2>Najczęściej wybierane w wysłanych zapytaniach</h2><div style="display:flex;flex-wrap:wrap;gap:20px">';
    foreach (array('product', 'size', 'roof', 'color', 'gates') as $event) {
        echo '<div style="flex:1;min-width:240px;max-width:360px"><h3>' . esc_html(sq_stats_events()[$event]) . '</h3><table class="widefat striped"><tbody>';
        $items = isset($totals[$event]) ? array_slice($totals[$event], 0, 10, true) : array();
        if (!$items) echo '<tr><td>Brak danych</td></tr>';
        foreach ($items as $label => $hits) echo '<tr><td>' . esc_html($label) . '</td><td style="width:60px"><strong>' . (int) $hits . '</strong></td></tr>';
        echo '</tbody></table></div>';
    }
    echo '</div>';
    $daily = $wpdb->get_results($wpdb->prepare("SELECT day, SUM(CASE WHEN event='open' THEN hits ELSE 0 END) AS opens, SUM(CASE WHEN event='quote_sent' THEN hits ELSE 0 END) AS quotes FROM " . sq_stats_table() . ' WHERE day >= %s GROUP BY day ORDER BY day DESC', $from), ARRAY_A);
    echo '<h2>Dzień po dniu</h2><table class="widefat striped" style="max-width:480px"><thead><tr><th>Dzień</th><th>Otwarcia</th><th>Zapytania</th></tr></thead><tbody>';
    if (!$daily) echo '<tr><td colspan="3">Brak danych – statystyki zbierają się od momentu włączenia wtyczki.</td></tr>';
    foreach ((array) $daily as $row) echo '<tr><td>' . esc_html($row['day']) . '</td><td>' . (int) $row['opens'] . '</td><td>' . (int) $row['quotes'] . '</td></tr>';
    echo '</tbody></table></div>';
}
