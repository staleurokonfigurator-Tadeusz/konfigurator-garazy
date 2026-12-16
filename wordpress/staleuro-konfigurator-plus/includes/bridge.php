<?php
if (!defined('ABSPATH')) exit;

/*
 * Most między konfiguratorem (iframe na Vercelu) a WordPressem:
 * zapytania o wycenę (z PDF), odległość montażu do PDF dla firmy i zdarzenia do statystyk. Przyjmujemy tylko wiadomości z ramek osadzonych na tej stronie.
 */
add_action('wp_footer', 'sq_bridge_script');
function sq_bridge_script() {
    $ajax = admin_url('admin-ajax.php');
    ?>
<script data-sq-necessary>
(function () {
  var url = <?php echo wp_json_encode($ajax); ?>;
  function fromOwnFrame(event) {
    var known = false;
    document.querySelectorAll('iframe').forEach(function (frame) { if (frame.contentWindow === event.source) known = true; });
    return known;
  }
  window.addEventListener('message', function (event) {
    var data = event.data;
    if (!data || typeof data !== 'object' || !fromOwnFrame(event)) return;
    if (data.action === 'konfigurator_quote_request') {
      var form = new FormData();
      form.append('action', 'garage_quote_request');
      form.append('payload', String(data.payload || ''));
      if (data.pdf) form.append('pdf', data.pdf, 'wizualizacja.pdf');
      if (data.companyPdf) form.append('pdf_company', data.companyPdf, 'zapytanie-dla-firmy.pdf');
      if (data.image) form.append('image', data.image, 'podglad.jpg');
      if (data.config) form.append('config', String(data.config));
      var reply = function (result) {
        event.source.postMessage({ action: 'konfigurator_quote_result', requestId: data.requestId, ok: !!(result && result.ok), message: (result && result.message) || '' }, event.origin);
      };
      fetch(url, { method: 'POST', body: form, credentials: 'same-origin' })
        .then(function (response) { return response.json().catch(function () { return { ok: false }; }); })
        .then(reply)
        .catch(function () { reply({ ok: false, message: 'Nie udało się wysłać zapytania. Spróbuj ponownie.' }); });
    } else if (data.action === 'konfigurator_distance_request') {
      var ask = new FormData();
      ask.append('action', 'sq_distance');
      ask.append('postalCode', String(data.postalCode || '').slice(0, 12));
      ask.append('city', String(data.city || '').slice(0, 80));
      var answer = function (result) {
        event.source.postMessage({ action: 'konfigurator_distance_result', requestId: data.requestId, ok: !!(result && result.ok), label: (result && result.label) || '' }, event.origin);
      };
      fetch(url, { method: 'POST', body: ask, credentials: 'same-origin' })
        .then(function (response) { return response.json().catch(function () { return { ok: false }; }); })
        .then(answer)
        .catch(function () { answer({ ok: false }); });
    } else if (data.action === 'konfigurator_events' && Array.isArray(data.events)) {
      var stats = new FormData();
      stats.append('action', 'sq_stat');
      stats.append('events', JSON.stringify(data.events.slice(0, 20)));
      if (!(navigator.sendBeacon && navigator.sendBeacon(url, stats))) {
        fetch(url, { method: 'POST', body: stats, credentials: 'same-origin', keepalive: true }).catch(function () {});
      }
    }
  });
})();
</script>
    <?php
}
