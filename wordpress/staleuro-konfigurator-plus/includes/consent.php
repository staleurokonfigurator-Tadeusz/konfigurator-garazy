<?php
if (!defined('ABSPATH')) exit;

/*
 * Zgody na pliki cookies.
 * Bez zgody kod Google Tag Manager / Google Analytics i śledzenie źródła wizyt WooCommerce
 * są wyłączane w kodzie strony (type="text/plain"); uruchamiają się dopiero po kliknięciu „Akceptuję”.
 * Wybór zapisujemy w niezbędnym pliku cookie „sq_consent” na 6 miesięcy.
 */

define('SQ_CONSENT_COOKIE', 'sq_consent');

function sq_consent_value() {
    $value = isset($_COOKIE[SQ_CONSENT_COOKIE]) ? sanitize_key(wp_unslash($_COOKIE[SQ_CONSENT_COOKIE])) : '';
    return in_array($value, array('all', 'necessary'), true) ? $value : '';
}

function sq_has_analytics_consent() {
    return sq_consent_value() === 'all';
}

// WooCommerce: zapis źródła wizyty (pliki sbjs_*) tylko po zgodzie.
add_filter('wc_order_attribution_allow_tracking', function ($allow) {
    return $allow && sq_has_analytics_consent();
});

add_action('template_redirect', 'sq_consent_buffer_start', 0);
function sq_consent_buffer_start() {
    if (is_admin() || wp_doing_ajax() || (defined('REST_REQUEST') && REST_REQUEST) || is_feed() || is_robots() || is_trackback()) return;
    if (sq_has_analytics_consent()) return;
    ob_start('sq_consent_filter_html');
}

/** Czy skrypt należy do narzędzi statystycznych (wymaga zgody)? */
function sq_is_tracking_script($attributes, $content) {
    if (strpos($attributes, 'data-sq-necessary') !== false) return false;
    if (preg_match('/\btype\s*=\s*["\']?(application\/ld\+json|text\/template|text\/html|text\/plain|importmap)/i', $attributes)) return false;
    $haystack = $attributes . ' ' . $content;
    return (bool) preg_match('/googletagmanager\.com|google-analytics\.com|gtag\s*\(|[\'"]GTM-[A-Z0-9]+[\'"]|sourcebuster|wc-order-attribution|wc_order_attribution/i', $haystack);
}

function sq_consent_filter_html($html) {
    if (!is_string($html) || stripos($html, '<html') === false) return $html;
    $html = preg_replace_callback('#<script\b([^>]*)>(.*?)</script>#is', function ($m) {
        if (!sq_is_tracking_script($m[1], $m[2])) return $m[0];
        $attributes = preg_replace('/\stype\s*=\s*(["\']).*?\1/i', '', $m[1]);
        $attributes = preg_replace('/\ssrc\s*=/i', ' data-sq-src=', $attributes);
        return '<script type="text/plain" data-sq-consent="analytics"' . $attributes . '>' . $m[2] . '</script>';
    }, $html);
    // Wersja GTM dla przeglądarek bez JavaScriptu.
    $html = preg_replace('#<noscript>\s*<iframe[^>]+googletagmanager\.com/ns\.html[^>]*>\s*</iframe>\s*</noscript>#is', '', $html);
    return $html;
}

add_action('wp_footer', 'sq_consent_banner', 99);
function sq_consent_banner() {
    if (is_admin()) return;
    $cookies_url = home_url('/polityka-cookies/');
    $privacy_url = home_url('/polityka-prywatnosci/');
    $visible = sq_consent_value() === '';
    ?>
<div id="sq-consent" role="dialog" aria-live="polite" aria-label="Ustawienia plików cookies" data-sq-necessary <?php echo $visible ? '' : 'hidden'; ?>>
  <div class="sq-consent-box">
    <p class="sq-consent-title">Szanujemy Twoją prywatność</p>
    <p class="sq-consent-text">Używamy niezbędnych plików cookies, żeby strona, koszyk i konfigurator działały. Za Twoją zgodą użyjemy też plików statystycznych (Google Analytics), które pomagają nam ulepszać stronę. Zgodę możesz w każdej chwili zmienić. Szczegóły: <a href="<?php echo esc_url($cookies_url); ?>">polityka cookies</a> i <a href="<?php echo esc_url($privacy_url); ?>">polityka prywatności</a>.</p>
    <div class="sq-consent-actions">
      <button type="button" class="sq-consent-btn sq-consent-necessary" data-sq-choice="necessary">Tylko niezbędne</button>
      <button type="button" class="sq-consent-btn sq-consent-all" data-sq-choice="all">Akceptuję wszystkie</button>
    </div>
  </div>
</div>
<style data-sq-necessary>
#sq-consent{position:fixed;left:16px;right:16px;bottom:16px;z-index:2147483000;display:flex;justify-content:center;pointer-events:none;font-family:inherit}
#sq-consent[hidden]{display:none}
#sq-consent .sq-consent-box{pointer-events:auto;max-width:760px;width:100%;background:#fff;color:#1f2937;border:1px solid #e5e7eb;border-radius:16px;box-shadow:0 20px 50px rgba(0,0,0,.25);padding:18px 20px}
#sq-consent .sq-consent-title{margin:0 0 6px;font-weight:800;font-size:16px;color:#111827}
#sq-consent .sq-consent-text{margin:0;font-size:14px;line-height:1.5}
#sq-consent .sq-consent-text a{color:#dc2626;font-weight:700;text-decoration:underline}
#sq-consent .sq-consent-actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:14px;justify-content:flex-end}
#sq-consent .sq-consent-btn{flex:1 1 200px;max-width:260px;border-radius:10px;padding:12px 16px;font-weight:800;font-size:14px;cursor:pointer;border:2px solid #111827}
#sq-consent .sq-consent-necessary{background:#fff;color:#111827}
#sq-consent .sq-consent-all{background:#111827;color:#fff}
@media (max-width:600px){#sq-consent{left:8px;right:8px;bottom:8px}#sq-consent .sq-consent-btn{max-width:none}}
</style>
<script data-sq-necessary>
(function () {
  var box = document.getElementById('sq-consent');
  if (!box) return;
  var maxAge = 60 * 60 * 24 * 182;
  function setChoice(value) {
    document.cookie = '<?php echo esc_js(SQ_CONSENT_COOKIE); ?>=' + value + '; path=/; max-age=' + maxAge + '; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '');
  }
  function current() {
    var match = document.cookie.match(/(?:^|;\s*)<?php echo esc_js(SQ_CONSENT_COOKIE); ?>=([^;]+)/);
    return match ? match[1] : '';
  }
  // Uruchamia wstrzymane skrypty w kolejności z kodu strony (zewnętrzne po kolei, po wczytaniu poprzedniego).
  function runBlocked() {
    var blocked = Array.prototype.slice.call(document.querySelectorAll('script[type="text/plain"][data-sq-consent]'));
    (function next() {
      var old = blocked.shift();
      if (!old) return;
      var script = document.createElement('script');
      Array.prototype.forEach.call(old.attributes, function (attr) {
        if (attr.name === 'type' || attr.name === 'data-sq-consent') return;
        script.setAttribute(attr.name === 'data-sq-src' ? 'src' : attr.name, attr.value);
      });
      if (script.src) { script.async = false; script.onload = script.onerror = next; }
      else { script.text = old.text; }
      old.parentNode.replaceChild(script, old);
      if (!script.src) next();
    })();
  }
  function clearAnalyticsCookies() {
    var host = location.hostname, parts = host.split('.'), domains = [''];
    for (var i = 0; i < parts.length - 1; i++) domains.push('; domain=.' + parts.slice(i).join('.'));
    document.cookie.split(';').forEach(function (item) {
      var name = item.split('=')[0].trim();
      if (/^(_ga|_gid|_gat|sbjs_)/.test(name)) domains.forEach(function (domain) {
        document.cookie = name + '=; path=/; max-age=0' + domain;
      });
    });
  }
  box.addEventListener('click', function (event) {
    var button = event.target.closest('[data-sq-choice]');
    if (!button) return;
    var choice = button.getAttribute('data-sq-choice');
    var before = current();
    setChoice(choice);
    box.hidden = true;
    if (choice === 'all') runBlocked();
    else if (before === 'all') { clearAnalyticsCookies(); location.reload(); }
    else clearAnalyticsCookies();
  });
  // Odnośniki „Ustawienia cookies” (np. w stopce i w polityce cookies) ponownie otwierają okno.
  document.addEventListener('click', function (event) {
    var link = event.target.closest('a[href$="#sq-cookie-settings"]');
    if (!link) return;
    event.preventDefault();
    box.hidden = false;
  });
})();
</script>
    <?php
}
