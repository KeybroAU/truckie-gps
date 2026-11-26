import { colors } from '@/theme';

export const MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const MAPLIBRE = 'https://unpkg.com/maplibre-gl@5.24.1/dist';

/**
 * A self-contained MapLibre page. The same page runs in a WebView on Android
 * and iOS and in an iframe on the web, so the map behaves the same everywhere.
 * Commands arrive through `window.__mapCommand` or `postMessage`; events go out
 * through `ReactNativeWebView.postMessage` or `parent.postMessage`.
 */
export function buildMapHtml(initial: { lat: number; lon: number; zoom: number }): string {
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
<link rel="stylesheet" href="${MAPLIBRE}/maplibre-gl.css" />
<script src="${MAPLIBRE}/maplibre-gl.js"></script>
<style>
  html, body, #map { margin: 0; padding: 0; height: 100%; width: 100%; background: #e8e4da; }
  body { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
  .truck {
    width: 34px; height: 34px; border-radius: 50%;
    background: ${colors.accent}; border: 3px solid #fff;
    box-shadow: 0 2px 8px rgba(0,0,0,.45);
    display: flex; align-items: center; justify-content: center;
  }
  .truck::after {
    content: ''; width: 0; height: 0; margin-top: -4px;
    border-left: 8px solid transparent; border-right: 8px solid transparent;
    border-bottom: 14px solid #fff;
  }
  .dest {
    width: 22px; height: 22px; border-radius: 50% 50% 50% 0;
    background: ${colors.danger}; border: 3px solid #fff; transform: rotate(-45deg);
    box-shadow: 0 2px 6px rgba(0,0,0,.4);
  }
  .stop {
    width: 16px; height: 16px; border-radius: 50%;
    background: ${colors.ink}; border: 3px solid #fff; box-shadow: 0 1px 4px rgba(0,0,0,.4);
  }
  .err { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
    font: 16px -apple-system, Roboto, sans-serif; color: #333; padding: 24px; text-align: center; }
</style>
</head>
<body>
<div id="map"></div>
<script>
(function () {
  function send(msg) {
    msg.__truckMap = true;
    var s = JSON.stringify(msg);
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(s);
    else if (window.parent && window.parent !== window) window.parent.postMessage(s, '*');
  }
  if (!window.maplibregl) {
    document.body.innerHTML = '<div class="err">Map could not load. Check your mobile signal.</div>';
    send({ type: 'error', message: 'maplibre failed to load' });
    return;
  }
  var map = new maplibregl.Map({
    container: 'map',
    style: '${MAP_STYLE_URL}',
    center: [${initial.lon}, ${initial.lat}],
    zoom: ${initial.zoom},
    attributionControl: { compact: true },
    pitchWithRotate: true,
    dragRotate: true
  });
  map.touchZoomRotate.enableRotation();
  var ready = false;
  var queue = [];
  var truck = null, dest = null, stops = [];
  var navigating = false;
  var EMPTY = { type: 'FeatureCollection', features: [] };

  function el(cls) { var d = document.createElement('div'); d.className = cls; return d; }

  map.on('load', function () {
    // Extruded buildings hide the route line when the map is tilted for driving.
    if (map.getLayer('building-3d')) map.setLayoutProperty('building-3d', 'visibility', 'none');
    map.addSource('route', { type: 'geojson', data: EMPTY });
    map.addLayer({ id: 'route-casing', type: 'line', source: 'route',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '${colors.routeCasing}', 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 6, 16, 16] } });
    map.addLayer({ id: 'route-line', type: 'line', source: 'route',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '${colors.route}', 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 3.5, 16, 10] } });
    map.addSource('flags', { type: 'geojson', data: EMPTY });
    map.addLayer({ id: 'flags-line', type: 'line', source: 'flags',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '${colors.danger}', 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 4, 16, 11] } });
    map.addSource('restrictions', { type: 'geojson', data: EMPTY });
    map.addLayer({ id: 'restrictions-dot', type: 'circle', source: 'restrictions', minzoom: 8,
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 3.5, 15, 7],
        'circle-color': ['match', ['get', 'kind'], ['time', 'speed'], '${colors.warn}', '#d9dde3'],
        'circle-stroke-color': '#101317', 'circle-stroke-width': 1.5 } });
    map.addSource('pois', { type: 'geojson', data: EMPTY });
    map.addLayer({ id: 'pois-circle', type: 'circle', source: 'pois',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 5, 14, 11],
        'circle-color': ['match', ['get', 'kind'], 'fuel', '${colors.fuel}', '${colors.rest}'],
        'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5 } });
    map.addLayer({ id: 'pois-label', type: 'symbol', source: 'pois', minzoom: 10,
      layout: { 'text-field': ['get', 'name'], 'text-size': 12, 'text-offset': [0, 1.3], 'text-anchor': 'top',
        'text-font': ['Noto Sans Regular'] },
      paint: { 'text-color': '#222', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } });
    map.on('click', 'pois-circle', function (e) {
      var f = e.features && e.features[0];
      if (f) send({ type: 'poi', id: f.properties.id });
    });
    map.addSource('depots', { type: 'geojson', data: EMPTY });
    map.addLayer({ id: 'depots-circle', type: 'circle', source: 'depots',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 7, 14, 14],
        'circle-color': '${colors.depot}',
        'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5 } });
    map.addLayer({ id: 'depots-mark', type: 'symbol', source: 'depots',
      layout: { 'text-field': 'G', 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true,
        'text-size': ['interpolate', ['linear'], ['zoom'], 3, 9, 14, 15] },
      paint: { 'text-color': '#fff' } });
    map.addLayer({ id: 'depots-label', type: 'symbol', source: 'depots', minzoom: 4.5,
      layout: { 'text-field': ['get', 'label'], 'text-size': 13, 'text-offset': [0, 1.2], 'text-anchor': 'top',
        'text-font': ['Noto Sans Bold'] },
      paint: { 'text-color': '${colors.depot}', 'text-halo-color': '#fff', 'text-halo-width': 1.8 } });
    map.on('click', 'depots-circle', function (e) {
      var f = e.features && e.features[0];
      if (f) send({ type: 'depot', id: f.properties.id });
    });
    ['pois-circle', 'depots-circle'].forEach(function (id) {
      map.on('mouseenter', id, function () { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', id, function () { map.getCanvas().style.cursor = ''; });
    });
    ready = true;
    queue.forEach(handle);
    queue = [];
    send({ type: 'ready' });
  });
  // The base style references a few icons its sprite sheet does not include.
  map.on('styleimagemissing', function (e) {
    if (!map.hasImage(e.id)) map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) });
  });
  map.on('error', function (e) { send({ type: 'error', message: String(e && e.error && e.error.message || e) }); });

  map.on('dragstart', function (e) { if (e.originalEvent) send({ type: 'userpan' }); });

  map.on('contextmenu', function (e) { send({ type: 'longpress', lon: e.lngLat.lng, lat: e.lngLat.lat }); });
  var pressTimer = null;
  map.on('touchstart', function (e) {
    if (e.originalEvent.touches.length !== 1) return;
    var at = e.lngLat;
    clearTimeout(pressTimer);
    pressTimer = setTimeout(function () { send({ type: 'longpress', lon: at.lng, lat: at.lat }); }, 650);
  });
  ['touchend', 'touchcancel', 'touchmove', 'movestart'].forEach(function (n) {
    map.on(n, function () { clearTimeout(pressTimer); });
  });

  function handle(cmd) {
    switch (cmd.type) {
      case 'route':
        map.getSource('route').setData(cmd.coords ? {
          type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: cmd.coords }
        } : EMPTY);
        break;
      case 'flags':
        map.getSource('flags').setData({
          type: 'FeatureCollection',
          features: (cmd.lines || []).map(function (coords) {
            return { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } };
          })
        });
        break;
      case 'restrictions':
        map.getSource('restrictions').setData({
          type: 'FeatureCollection',
          features: (cmd.items || []).map(function (r) {
            return { type: 'Feature', properties: { kind: r.kind }, geometry: { type: 'Point', coordinates: [r.lon, r.lat] } };
          })
        });
        break;
      case 'fit':
        map.fitBounds(cmd.bounds, { padding: cmd.padding || 60, duration: 800, bearing: 0, pitch: 0, maxZoom: 15 });
        break;
      case 'position':
        if (!truck) {
          truck = new maplibregl.Marker({ element: el('truck'), rotationAlignment: 'map', pitchAlignment: 'map' })
            .setLngLat([cmd.lon, cmd.lat]).addTo(map);
        }
        truck.setLngLat([cmd.lon, cmd.lat]);
        if (typeof cmd.bearing === 'number') truck.setRotation(cmd.bearing);
        if (cmd.follow) {
          map.easeTo({
            center: [cmd.lon, cmd.lat],
            bearing: navigating && typeof cmd.bearing === 'number' ? cmd.bearing : map.getBearing(),
            pitch: navigating ? 55 : 0,
            zoom: cmd.zoom || (navigating ? 16 : Math.max(map.getZoom(), 13)),
            padding: navigating ? { top: Math.round(window.innerHeight * 0.45), bottom: 0, left: 0, right: 0 } : { top: 0, bottom: 0, left: 0, right: 0 },
            duration: cmd.duration == null ? 900 : cmd.duration,
            easing: function (t) { return t; }
          });
        }
        break;
      case 'destination':
        if (dest) { dest.remove(); dest = null; }
        if (cmd.lon != null) dest = new maplibregl.Marker({ element: el('dest'), anchor: 'bottom' }).setLngLat([cmd.lon, cmd.lat]).addTo(map);
        break;
      case 'stops':
        stops.forEach(function (m) { m.remove(); });
        stops = (cmd.items || []).map(function (s) {
          return new maplibregl.Marker({ element: el('stop') }).setLngLat([s.lon, s.lat]).addTo(map);
        });
        break;
      case 'pois':
        map.getSource('pois').setData({
          type: 'FeatureCollection',
          features: (cmd.items || []).map(function (p) {
            return { type: 'Feature', properties: { id: p.id, kind: p.kind, name: p.name },
              geometry: { type: 'Point', coordinates: [p.lon, p.lat] } };
          })
        });
        break;
      case 'depots':
        map.getSource('depots').setData({
          type: 'FeatureCollection',
          features: (cmd.items || []).map(function (d) {
            return { type: 'Feature', properties: { id: d.id, label: d.label },
              geometry: { type: 'Point', coordinates: [d.lon, d.lat] } };
          })
        });
        break;
      case 'mode':
        navigating = !!cmd.navigating;
        if (!navigating) map.easeTo({ pitch: 0, bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 600 });
        break;
      case 'center':
        map.easeTo({ center: [cmd.lon, cmd.lat], zoom: cmd.zoom || map.getZoom(), duration: 700 });
        break;
    }
  }

  window.__mapCommand = function (cmd) { if (ready) handle(cmd); else queue.push(cmd); };
  window.addEventListener('message', function (e) {
    var data = e.data;
    if (typeof data === 'string') { try { data = JSON.parse(data); } catch (_) { return; } }
    if (data && data.__toMap) window.__mapCommand(data);
  });
})();
</script>
</body>
</html>`;
}
