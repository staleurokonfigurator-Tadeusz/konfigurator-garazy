<?php
if (!defined('ABSPATH')) exit;

/*
 * Odległość miejsca montażu od siedziby (Nowy Sącz) – liczona po stronie serwera.
 * Do usług OpenStreetMap wysyłamy wyłącznie kod pocztowy i miejscowość (bez ulicy i danych klienta).
 */

define('SQ_BASE_ADDRESS', 'Węgierska 213A, 33-300 Nowy Sącz');

function sq_http_json($url) {
    $response = wp_remote_get($url, array(
        'timeout' => 6,
        'headers' => array(
            'User-Agent' => 'StalEuro-konfigurator/1.0 (' . home_url('/') . ')',
            'Accept-Language' => 'pl',
        ),
    ));
    if (is_wp_error($response) || (int) wp_remote_retrieve_response_code($response) !== 200) return null;
    $json = json_decode(wp_remote_retrieve_body($response), true);
    return is_array($json) ? $json : null;
}

function sq_geocode($query) {
    $cache = 'sq_geo_' . md5($query);
    $cached = get_transient($cache);
    if (is_array($cached) && count($cached) === 2) return $cached;
    $json = sq_http_json('https://nominatim.openstreetmap.org/search?' . http_build_query(array(
        'q' => $query, 'format' => 'json', 'limit' => 1, 'countrycodes' => 'pl',
    )));
    if (!$json || empty($json[0]['lat']) || empty($json[0]['lon'])) return null;
    $point = array((float) $json[0]['lat'], (float) $json[0]['lon']);
    set_transient($cache, $point, 30 * DAY_IN_SECONDS);
    return $point;
}

function sq_base_point() {
    $saved = get_option('sq_base_point');
    if (is_array($saved) && count($saved) === 2) return $saved;
    $point = sq_geocode(SQ_BASE_ADDRESS);
    if (!$point) $point = sq_geocode('33-300 Nowy Sącz');
    if ($point) update_option('sq_base_point', $point, false);
    return $point;
}

/** Odległość w linii prostej (km). */
function sq_haversine($a, $b) {
    $rad = M_PI / 180;
    $dlat = ($b[0] - $a[0]) * $rad;
    $dlon = ($b[1] - $a[1]) * $rad;
    $h = sin($dlat / 2) ** 2 + cos($a[0] * $rad) * cos($b[0] * $rad) * sin($dlon / 2) ** 2;
    return 2 * 6371 * asin(min(1, sqrt($h)));
}

/** @return array|null { km, minutes, straight, road } */
function sq_distance_for($postal, $city) {
    $base = sq_base_point();
    $destination = sq_geocode(trim($postal . ' ' . $city) . ', Polska');
    if (!$destination && $city !== '') $destination = sq_geocode($city . ', Polska');
    if (!$base || !$destination) return null;
    $straight = (int) round(sq_haversine($base, $destination));
    $route = sq_http_json(sprintf(
        'https://router.project-osrm.org/route/v1/driving/%F,%F;%F,%F?overview=false',
        $base[1], $base[0], $destination[1], $destination[0]
    ));
    if ($route && isset($route['routes'][0]['distance'], $route['routes'][0]['duration'])) {
        return array(
            'km' => (int) round($route['routes'][0]['distance'] / 1000),
            'minutes' => (int) round($route['routes'][0]['duration'] / 60),
            'straight' => $straight,
            'road' => true,
        );
    }
    return array('km' => $straight, 'minutes' => 0, 'straight' => $straight, 'road' => false);
}

function sq_duration_label($minutes) {
    $minutes = (int) $minutes;
    if ($minutes < 60) return $minutes . ' min';
    return floor($minutes / 60) . ' h ' . str_pad((string) ($minutes % 60), 2, '0', STR_PAD_LEFT) . ' min';
}

function sq_distance_label($distance) {
    if (!is_array($distance) || !isset($distance['km'])) return 'nie udało się ustalić';
    if (!empty($distance['road'])) {
        return sprintf('%d km drogą (ok. %s jazdy), w linii prostej %d km', $distance['km'], sq_duration_label($distance['minutes']), $distance['straight']);
    }
    return sprintf('ok. %d km w linii prostej (trasa drogowa niedostępna)', $distance['km']);
}
