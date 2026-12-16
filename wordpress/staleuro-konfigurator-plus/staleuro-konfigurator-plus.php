<?php
/**
 * Plugin Name: StalEuro – konfigurator plus
 * Description: Zapytania o wycenę z konfiguratora (lista ze statusami, potwierdzenie dla klienta, oferta jednym kliknięciem, odległość montażu), statystyki konfiguratora bez cookies oraz zgody na pliki cookies.
 * Version: 1.1.1
 * Author: StalEuro
 * Requires at least: 6.0
 * Requires PHP: 7.4
 * Text Domain: staleuro-konfigurator-plus
 */

if (!defined('ABSPATH')) exit;

define('SQ_VERSION', '1.1.1');
define('SQ_DIR', plugin_dir_path(__FILE__));
define('SQ_COMPANY_EMAIL_DEFAULT', 'staleurogaraze@gmail.com');

require_once SQ_DIR . 'includes/helpers.php';
require_once SQ_DIR . 'includes/distance.php';
require_once SQ_DIR . 'includes/quotes.php';
require_once SQ_DIR . 'includes/quotes-admin.php';
require_once SQ_DIR . 'includes/stats.php';
require_once SQ_DIR . 'includes/consent.php';
require_once SQ_DIR . 'includes/bridge.php';

register_activation_hook(__FILE__, 'sq_activate');
function sq_activate() {
    sq_register_quote_type();
    sq_stats_install();
    sq_storage_dir();
    flush_rewrite_rules();
}

// Aktualizacja przez wgranie nowej wersji nie uruchamia aktywacji – tabela statystyk powstaje przy pierwszym wczytaniu.
add_action('plugins_loaded', 'sq_maybe_upgrade', 5);
function sq_maybe_upgrade() {
    if (get_option('sq_db_version') !== SQ_VERSION) {
        sq_stats_install();
        update_option('sq_db_version', SQ_VERSION, false);
    }
}

// Ta wtyczka przejmuje obsługę zapytań o wycenę od kodu dopisanego wcześniej do głównej wtyczki.
// Po jej wyłączeniu wraca poprzednie działanie (sam e-mail do firmy).
add_action('plugins_loaded', 'sq_take_over_quote_handler', 20);
function sq_take_over_quote_handler() {
    remove_action('wp_ajax_garage_quote_request', 'garage_quote_request');
    remove_action('wp_ajax_nopriv_garage_quote_request', 'garage_quote_request');
    remove_action('wp_footer', 'garage_quote_bridge_script');
    add_action('wp_ajax_garage_quote_request', 'sq_quote_request');
    add_action('wp_ajax_nopriv_garage_quote_request', 'sq_quote_request');
}
