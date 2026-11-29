/* ES5 only, for Safari on first-generation iPad mini (iOS 9). */
(function () {
  'use strict';
  var busy = false;
  var rendered = {};
  var photoRun = null;
  var media = null;
  var dragging = false; // a brightness slider is being touched: don't rebuild the lights card under it
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function el(id) { return document.getElementById(id); }
  function text(id, value) { el(id).textContent = value; }
  // Toggles the is-hidden CSS rule (the CSP ignores inline style attributes in the HTML).
  function show(id, visible) {
    var node = el(id);
    var classes = (' ' + node.className + ' ').replace(/ is-hidden /g, ' ');
    node.className = (classes + (visible ? '' : ' is-hidden')).replace(/^\s+|\s+$/g, '').replace(/\s+/g, ' ');
  }
  function make(tag, className, content) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined && content !== null) node.textContent = content;
    return node;
  }
  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
    return node;
  }
  function pad(n) { return ('0' + n).slice(-2); }
  function hm(d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function when(ms) {
    var d = new Date(ms);
    var today = new Date();
    var yesterday = new Date(today.getTime() - 86400000);
    if (d.toDateString() === today.toDateString()) return 'Today ' + hm(d);
    if (d.toDateString() === yesterday.toDateString()) return 'Yesterday ' + hm(d);
    return DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + hm(d);
  }
  function duration(seconds) {
    var m = Math.round(seconds / 60);
    return m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : m + ' min';
  }
  // Rebuilding DOM every poll would eat taps on an old iPad, so only redraw what changed.
  function changed(key, data) {
    var json = JSON.stringify(data);
    if (rendered[key] === json) return false;
    rendered[key] = json;
    return true;
  }

  function request(method, url, data, callback) {
    var xhr = new XMLHttpRequest();
    xhr.open(method, url, true);
    xhr.timeout = 25000;
    if (method === 'POST') {
      xhr.setRequestHeader('Content-Type', 'application/json');
      xhr.setRequestHeader('X-Night-City', '1');
    }
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      var value;
      try { value = JSON.parse(xhr.responseText || '{}'); } catch (e) { value = {}; }
      if (xhr.status >= 200 && xhr.status < 300) callback(null, value);
      else if (xhr.status) callback(value.error || ('Connection error (HTTP ' + xhr.status + ')'));
    };
    xhr.ontimeout = function () { callback('Request timed out'); };
    xhr.onerror = function () { callback('Cannot connect to the dashboard server'); };
    xhr.send(data ? JSON.stringify(data) : null);
  }

  function setStatus(message, isError) {
    el('statusbar').className = 'statusbar' + (isError ? ' error' : '');
    text('statusbar', message);
  }

  // ---- Lights ---------------------------------------------------------------

  function renderLights(data) {
    if (dragging || !changed('lights', data)) return;
    var anyOn = false;
    var active = null;

    var box = clear(el('scenes'));
    data.scenes.forEach(function (scene) {
      var isActive = scene.id === data.activeScene;
      if (isActive) active = scene;
      var button = make('button', isActive ? 'active' : '');
      if (scene.color) {
        var swatch = make('i', 'swatch');
        swatch.style.background = scene.color;
        swatch.style.boxShadow = '0 0 6px ' + scene.color;
        button.appendChild(swatch);
        if (isActive) {
          button.style.borderColor = scene.color;
          button.style.boxShadow = '0 0 12px ' + scene.color;
        }
      }
      button.appendChild(document.createTextNode(scene.name.toUpperCase()));
      button.type = 'button';
      button.disabled = !scene.available;
      button.onclick = function () { action('scene.activate', { scene: scene.id }); };
      box.appendChild(button);
    });
    if (!data.scenes.length) box.appendChild(make('p', 'secondary', 'No scenes found in Home Assistant.'));

    var list = clear(el('light-list'));
    data.lights.forEach(function (light) {
      if (light.on) anyOn = true;
      var row = make('div', 'info-pair');
      row.appendChild(make('span', null, light.name));
      var value = !light.available ? 'OFFLINE' : light.on ? 'ON' + (light.brightness !== null ? ' · ' + light.brightness + '%' : '') : 'OFF';
      var strong = make('strong', light.available ? '' : 'muted', value);
      row.appendChild(strong);
      list.appendChild(row);
      if (light.dimmable) list.appendChild(brightnessSlider(light, strong));
    });

    el('lights-off').disabled = !anyOn;
    el('light-dot').className = 'dot' + (anyOn ? ' active' : '');

    // The orb glows in the real colour of the first light that is on; dark when all are off.
    var glow = null;
    data.lights.forEach(function (light) { if (!glow && light.on && light.color) glow = light.color; });
    var orb = el('light-orb');
    orb.style.background = glow || '#1d1925';
    orb.style.boxShadow = glow ? '0 0 40px 14px ' + glow : 'none';
    orb.style.opacity = glow ? '0.55' : '0.6';
    text('scene-note', active ? active.name + ' since ' + when(data.activeSince) : anyOn ? 'Pick a scene' : 'Lights are off');
  }

  // Sends on release only: one HA call per adjustment, not one per pixel of the drag.
  function brightnessSlider(light, label) {
    var slider = make('input', 'dimmer' + (light.on ? '' : ' off'));
    slider.type = 'range';
    slider.min = '1';
    slider.max = '100';
    slider.step = '1';
    slider.value = String(light.on && light.brightness !== null ? light.brightness : 1);
    slider.disabled = !light.available;
    slider.setAttribute('aria-label', light.name + ' brightness');
    function start() { dragging = true; }
    function stop() { dragging = false; }
    slider.ontouchstart = start;
    slider.onmousedown = start;
    slider.ontouchend = stop;
    slider.ontouchcancel = stop;
    slider.onmouseup = stop;
    slider.oninput = function () { label.textContent = 'ON · ' + slider.value + '%'; };
    slider.onchange = function () {
      dragging = false;
      rendered.lights = null; // redraw from HA's answer, also if the command fails
      label.textContent = 'ON · ' + slider.value + '%';
      action('light.brightness', { light: light.id, brightness: Number(slider.value) });
    };
    return slider;
  }

  // ---- Now playing ------------------------------------------------------------

  function renderMedia(m) {
    media = m;
    // The bar only exists while something is on; nothing to show otherwise.
    show('media-bar', m.active);
    var art = el('media-art');
    if (!m.active) {
      show('media-art', false);
      renderProgress();
      return;
    }
    var stateName = m.state === 'playing' ? 'Playing' : m.state === 'paused' ? 'Paused' : 'On';
    var headline = m.title || m.app || 'TV is on';
    text('media-title', headline);
    text('media-big-title', headline);
    text('media-sub', m.title ? (m.subtitle || '') : (m.app ? 'App open' : ''));
    text('media-meta', (m.title && m.app ? m.app + ' · ' : '') + stateName + ' · ' + m.device);
    text('media-device', 'On ' + m.device);

    if (m.artwork) {
      var src = '/api/media/artwork?entity=' + encodeURIComponent(m.id) + '&v=' + m.artwork;
      if (art.getAttribute('src') !== src) {
        art.onerror = function () { show('media-art', false); };
        art.src = src;
      }
      show('media-art', true);
    } else show('media-art', false);
    renderProgress();
  }

  // Runs every second so the bar moves between polls.
  function renderProgress() {
    var m = media;
    if (!m || !m.active || !m.duration || m.position === null) {
      show('media-progress', false);
      text('media-time', '');
      return;
    }
    var position = m.position;
    if (m.state === 'playing' && m.positionUpdatedAt) position += (new Date().getTime() - m.positionUpdatedAt) / 1000;
    position = Math.max(0, Math.min(position, m.duration));
    show('media-progress', true);
    el('media-progress-fill').style.width = (position / m.duration * 100).toFixed(1) + '%';
    text('media-time', duration(m.duration - position) + ' left');
  }

  // ---- Weather ----------------------------------------------------------------------

  function degrees(t) { return t === null ? '--' : String(t).replace('-', '−') + '°'; }

  function renderWeather(w) {
    var visible = Boolean(w && w.available);
    show('weather-chip', visible);
    if (!visible || !changed('weather', w)) return;

    text('weather-icon', w.icon);
    text('weather-temp', degrees(w.temperature));
    text('weather-summary', w.condition + (w.wind !== null ? ' · wind ' + w.wind + ' m/s' : ''));

    var rain = '';
    if (w.outlookHours) {
      if (!w.rain) rain = 'Dry for the next ' + w.outlookHours + ' hours';
      else if (w.rain.from === null) rain = w.rain.to === null ? 'Rain for the next ' + w.outlookHours + ' hours' : 'Raining until ' + hm(new Date(w.rain.to));
      else rain = 'Rain from ' + hm(new Date(w.rain.from)) + (w.rain.to !== null ? ' to ' + hm(new Date(w.rain.to)) : '');
    }
    text('weather-rain', rain);
    text('weather-range', w.low === null ? '' : 'Next ' + w.outlookHours + ' h: ' + degrees(w.low) + ' to ' + degrees(w.high));

    var sun = '';
    if (w.sunUp && w.sunset) sun = 'Sun sets ' + hm(new Date(w.sunset));
    else if (!w.sunUp && w.sunrise) sun = 'Sun rises ' + dayAndTime(w.sunrise);
    text('weather-sun', sun);

    // Header chip: the one thing worth knowing (rain if any, else the sky) plus the next sun event.
    var short = w.condition;
    if (w.rain && w.rain.from === null) short = 'Raining' + (w.rain.to !== null ? ' until ' + hm(new Date(w.rain.to)) : '');
    else if (w.rain) short = 'Rain from ' + hm(new Date(w.rain.from));
    if (w.sunUp && w.sunset) short += ' · sunset ' + hm(new Date(w.sunset));
    else if (!w.sunUp && w.sunrise) short += ' · sunrise ' + hm(new Date(w.sunrise));
    text('weather-short', short);

    var hours = clear(el('weather-hours'));
    w.hours.forEach(function (h) {
      var cell = make('div', 'hour' + (h.wet ? ' wet' : ''));
      cell.appendChild(make('span', null, pad(new Date(h.start).getHours())));
      cell.appendChild(make('b', null, h.icon));
      cell.appendChild(make('span', null, degrees(h.temperature)));
      hours.appendChild(cell);
    });
  }

  // ---- Electricity ----------------------------------------------------------------

  var LEVEL_TEXT = { cheap: 'Cheap right now', normal: 'Normal price right now', expensive: 'Expensive right now' };

  function dayAndTime(ms) {
    var d = new Date(ms);
    var tomorrow = new Date(new Date().getTime() + 86400000);
    if (d.toDateString() === new Date().toDateString()) return 'today ' + hm(d);
    if (d.toDateString() === tomorrow.toDateString()) return 'tomorrow ' + hm(d);
    return DAYS[d.getDay()] + ' ' + hm(d);
  }
  function kr(price, unit) { return price.toFixed(2) + ' ' + unit; }
  function hoursText(minutes) {
    var h = minutes / 60;
    return (h === Math.round(h) ? h : h.toFixed(1)) + ' h';
  }

  function renderEnergy(e) {
    var visible = Boolean(e && e.available);
    show('energy-card', visible);
    if (!visible || !changed('energy', e)) return;

    var now = clear(el('energy-now'));
    now.appendChild(document.createTextNode(e.current.price.toFixed(2) + ' '));
    now.appendChild(make('small', null, e.unit));
    text('energy-level', LEVEL_TEXT[e.current.level]);
    el('energy-level').className = 'level level-' + e.current.level;
    el('energy-dot').className = 'dot' + (e.current.level === 'expensive' ? ' active' : '');

    var advice = clear(el('energy-advice'));
    e.appliances.forEach(function (a) {
      var row = make('div', 'advice-row');
      if (a.start === null) {
        row.appendChild(make('strong', null, a.name + ': not enough prices yet'));
      } else {
        // Short enough for one line each on the overview card.
        row.appendChild(make('strong', null, a.name + ' · ' + (a.startsNow ? 'start now' : dayAndTime(a.start))));
        var detail = hoursText(a.minutes) + ' · avg ' + kr(a.average, e.unit);
        if (!a.startsNow && a.savingsPct > 0) detail += ' · ' + a.savingsPct + '% cheaper';
        row.appendChild(make('span', null, detail));
      }
      advice.appendChild(row);
    });
    text('energy-note', e.tomorrowAvailable ? '' : "Tomorrow's prices arrive around 13:00.");

    // Bar chart: zero baseline, one hue; the current slot is brighter. Tap a bar for its price.
    var chart = clear(el('energy-chart'));
    var axis = clear(el('energy-axis'));
    var max = 0;
    e.slots.forEach(function (s) { if (s.price > max) max = s.price; });
    var width = 100 / e.slots.length;
    var selected = null;
    // Hour labels every 6 h for one day of prices, every 12 h for two; never closer than 3 slots.
    var step = e.slots.length > 30 * (60 / e.slotMinutes) ? 12 : 6;
    var lastLabel = -100;
    e.slots.forEach(function (s, i) {
      var start = new Date(s.start);
      var col = make('div', 'chart-col' + (i === 0 ? ' now' : '') + (i > 0 && start.getHours() === 0 && start.getMinutes() === 0 ? ' midnight' : ''));
      col.style.width = width + '%';
      var bar = make('div', 'chart-bar');
      bar.style.height = Math.max(2, s.price / max * 100) + '%';
      col.appendChild(bar);
      col.onclick = function () {
        if (selected) selected.className = selected.className.replace(' picked', '');
        selected = col;
        col.className += ' picked';
        var end = new Date(s.start + e.slotMinutes * 60000);
        text('energy-readout', dayAndTime(s.start) + '–' + hm(end) + ' · ' + kr(s.price, e.unit) + ' · ' + s.level);
      };
      chart.appendChild(col);

      var due = i === 0 || (start.getMinutes() === 0 && start.getHours() % step === 0);
      if (due && i - lastLabel >= 3 * (60 / e.slotMinutes)) {
        var label = make('span', null, i === 0 ? 'Now' : start.getHours() === 0 ? 'Tomorrow' : pad(start.getHours()));
        label.style.left = (i * width) + '%';
        axis.appendChild(label);
        lastLabel = i;
      }
    });
    text('energy-readout', 'Tap a bar to see its price.');
  }

  // ---- Vacuum -----------------------------------------------------------------

  function renderVacuum(v) {
    show('vacuum-card', Boolean(v));
    if (!v || !changed('vacuum', v)) return;

    text('vacuum-name', v.name.toUpperCase());
    text('vacuum-state', v.state + (v.detail ? ' · ' + v.detail : ''));
    text('vacuum-battery', v.battery === null ? '--' : v.battery + '%');
    el('vacuum-dot').className = 'dot blue' + (v.available ? ' active' : '');

    var attention = clear(el('vacuum-attention'));
    if (!v.attention.length) attention.appendChild(make('li', 'ok', 'All good ✓'));
    v.attention.forEach(function (item) { attention.appendChild(make('li', null, item)); });

    var station = clear(el('vacuum-station'));
    v.station.forEach(function (part) {
      station.appendChild(make('span', 'chip' + (part.ok ? '' : ' bad'), part.label + (part.ok ? ' ✓' : ': ' + part.state)));
    });

    var run = clear(el('vacuum-run'));
    var r = v.lastRun;
    text('vacuum-run-short', r ? 'Last run ' + when(r.timestamp) + ' · ' + (r.completed ? 'finished' : "didn't finish") : 'No cleaning runs yet');
    if (!r) run.appendChild(make('p', 'run-line', 'No cleaning runs yet.'));
    else {
      run.appendChild(make('p', 'run-when', when(r.timestamp)));
      var stats = [];
      if (r.minutes) stats.push(r.minutes + ' min');
      if (r.area) stats.push(r.area + ' m²');
      run.appendChild(make('p', 'run-result ' + (r.completed ? 'ok' : 'warn'), (r.completed ? 'Finished' : "Didn't finish") + (stats.length ? ' · ' + stats.join(' · ') : '')));
      r.skipped.forEach(function (s) { run.appendChild(make('p', 'run-line', 'Skipped ' + s.room + ': ' + s.reason)); });
      r.oftenSkipped.forEach(function (s) {
        run.appendChild(make('p', 'run-line warn', s.room + ' was skipped in ' + s.count + ' of the last ' + s.of + ' runs'));
      });
    }

    var parts = clear(el('vacuum-parts'));
    v.consumables.forEach(function (c) {
      var row = make('div', 'part');
      row.appendChild(make('span', 'part-name', c.label));
      var cell = make('span');
      var bar = make('div', 'bar');
      var fill = make('div', 'bar-fill' + (c.percent < 15 ? ' low' : ''));
      fill.style.width = Math.max(0, Math.min(100, c.percent)) + '%';
      bar.appendChild(fill);
      cell.appendChild(bar);
      row.appendChild(cell);
      row.appendChild(make('span', 'part-pct' + (c.percent < 15 ? ' warn' : ''), c.percent + '%'));
      parts.appendChild(row);
    });

    // Photos belong to the latest run: only reload when there is a new run.
    var runKey = r ? r.timestamp : null;
    if (runKey !== photoRun) loadPhotos(runKey);
  }

  function loadPhotos(runKey) {
    request('GET', '/api/vacuum/photos?nocache=' + new Date().getTime(), null, function (err, data) {
      if (err) { show('photo-section', false); show('vacuum-pet', false); return; } // retried on the next poll
      photoRun = runKey;
      var strip = clear(el('photo-strip'));
      show('photo-section', data.photos.length > 0);

      // The first pet photo is shown right on the card; the rest are in the details.
      var first = data.photos[0];
      show('vacuum-pet', Boolean(first));
      if (first) {
        var firstSrc = '/api/vacuum/photos/' + first.index + '?v=' + encodeURIComponent(data.version);
        el('vacuum-pet-img').src = firstSrc;
        el('vacuum-pet').onclick = function () { openViewer(firstSrc, first.room || 'Pet'); };
      }
      text('photo-count', data.photos.length + (data.photos.length === 1 ? ' PHOTO' : ' PHOTOS'));
      data.photos.forEach(function (p) {
        var src = '/api/vacuum/photos/' + p.index + '?v=' + encodeURIComponent(data.version);
        var label = p.room || 'Pet';
        var button = make('button', 'photo');
        button.type = 'button';
        var img = make('img');
        img.src = src;
        img.alt = label;
        button.appendChild(img);
        button.appendChild(make('span', null, label));
        button.onclick = function () { openViewer(src, label); };
        strip.appendChild(button);
      });
    });
  }

  function openViewer(src, caption) {
    el('viewer-img').src = src;
    text('viewer-caption', caption + ' — tap to close');
    show('viewer', true);
  }
  el('viewer').onclick = function () { show('viewer', false); };

  // ---- Details sheet ------------------------------------------------------------
  // The card's .detail block is moved into the sheet while it is open and moved back after,
  // so the render functions keep updating the same elements wherever they are.

  var SHEET_IDLE_MS = 60000; // a wall display should drift back to the overview
  var openSheet = null;
  var sheetTimer = null;

  function resetSheetTimer() {
    clearTimeout(sheetTimer);
    sheetTimer = setTimeout(closeDetail, SHEET_IDLE_MS);
  }

  function openDetail(card) {
    closeDetail();
    var detail = el(card.getAttribute('data-detail'));
    var accent = (/accent-\w+/.exec(card.className) || [''])[0];
    openSheet = { card: card, detail: detail };
    el('sheet-body').appendChild(detail);
    show(detail.id, true);
    text('sheet-title', card.getAttribute('data-title'));
    el('sheet-panel').className = 'sheet ' + accent;
    show('sheet', true);
    resetSheetTimer();
  }

  function closeDetail() {
    clearTimeout(sheetTimer);
    if (!openSheet) return;
    show(openSheet.detail.id, false);
    openSheet.card.appendChild(openSheet.detail);
    openSheet = null;
    show('sheet', false);
  }

  // A tap on a card opens its details, unless the tap was on one of the card's own buttons.
  function insideButton(node, card) {
    for (; node && node !== card; node = node.parentNode) {
      if (node.tagName === 'BUTTON') return true;
    }
    return false;
  }
  var tappable = document.querySelectorAll('[data-detail]');
  for (var t = 0; t < tappable.length; t++) {
    (function (card) {
      card.onclick = function (event) {
        if (!insideButton(event.target, card)) openDetail(card);
      };
    }(tappable[t]));
  }
  el('sheet-close').onclick = closeDetail;
  el('sheet').onclick = function (event) {
    if (event.target === el('sheet')) closeDetail(); // tap on the dimmed area outside the panel
    else resetSheetTimer();
  };

  // ---- Night mode & summary line ------------------------------------------------

  // ?theme=night or ?theme=day forces a theme (handy for previewing); otherwise follow the sun.
  var forcedTheme = (/[?&]theme=(day|night)/.exec(window.location.search) || [])[1] || null;

  function applyTheme(state) {
    var night;
    if (forcedTheme) night = forcedTheme === 'night';
    else if (state.weather && state.weather.available) night = !state.weather.sunUp;
    else { var h = new Date().getHours(); night = h >= 22 || h < 7; }
    document.body.className = night ? 'night' : '';
  }

  // "Power is cheap until 06:00": how long the current price level lasts.
  function powerPhrase(e) {
    var level = e.current.level;
    var change = null;
    for (var i = 1; i < e.slots.length; i++) {
      if (e.slots[i].level !== level) { change = e.slots[i]; break; }
    }
    if (level === 'normal') {
      for (var j = 1; j < e.slots.length; j++) {
        if (e.slots[j].level === 'cheap') return 'power gets cheap at ' + hm(new Date(e.slots[j].start));
      }
      return 'normal power prices';
    }
    return 'power is ' + level + (change ? ' until ' + hm(new Date(change.start)) : '');
  }

  function summary(state) {
    var h = new Date().getHours();
    var parts = [h >= 5 && h < 11 ? 'Good morning' : h >= 11 && h < 17 ? 'Good afternoon' : h >= 17 && h < 23 ? 'Good evening' : 'Good night'];
    // Weather is left out: the header chip already shows it.
    if (state.energy && state.energy.available) parts.push(powerPhrase(state.energy));
    var v = state.vacuum;
    if (v && v.attention.length) parts.push(v.name + ': ' + v.attention[0].charAt(0).toLowerCase() + v.attention[0].slice(1));
    if (state.mode === 'demo') parts.push('demo data');
    return parts.join(' · ');
  }

  // ---- Polling & actions --------------------------------------------------------

  function render(state) {
    text('mode', state.mode === 'demo' ? 'DEMO MODE' : 'LIVE SYSTEM');
    applyTheme(state);
    if (!busy) setStatus(summary(state), false);
    renderLights(state.lights);
    renderMedia(state.media);
    renderWeather(state.weather);
    renderEnergy(state.energy);
    renderVacuum(state.vacuum);
    text('last-update', 'LAST SYNC ' + hm(new Date()));
  }

  function refresh() {
    request('GET', '/api/state?nocache=' + new Date().getTime(), null, function (err, data) {
      if (err) setStatus(err, true);
      else render(data);
    });
  }

  function action(name, extra) {
    if (busy) return;
    busy = true;
    var payload = extra || {};
    payload.action = name;
    setStatus('Sending command…', false);
    request('POST', '/api/action', payload, function (err) {
      busy = false;
      if (err) setStatus(err, true);
      else refresh();
    });
  }

  el('lights-off').onclick = function () { action('lights.off'); };

  function updateClock() { text('clock', hm(new Date())); }
  updateClock();
  refresh();
  setInterval(refresh, 8000);
  setInterval(updateClock, 15000);
  setInterval(renderProgress, 1000);
}());
