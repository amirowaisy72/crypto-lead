/* Big live Bitcoin chart (homepage feature section).
   Real market data only, from Binance public klines (no API key):
   https://data-api.binance.vision
   Ranges switch the kline interval; the active range polls every
   10 seconds. Same neon glow language as the hero chart. */
(function () {
  'use strict';

  var card = document.getElementById('bigChartCard');
  if (!card) return;

  var priceEl = document.getElementById('bigPrice');
  var changeEl = document.getElementById('bigChange');
  var statusEl = document.getElementById('bigStatus');
  var canvas = document.getElementById('bigChart');
  if (!priceEl || !canvas || !canvas.getContext) return;
  var ctx = canvas.getContext('2d');

  var REST_BASE = 'https://data-api.binance.vision';
  var GREEN = '#16c784';
  var RED = '#ea3943';
  var RANGES = {
    '1H': { interval: '1m', limit: 60 },
    '24H': { interval: '15m', limit: 96 },
    '7D': { interval: '1h', limit: 168 },
    '1M': { interval: '4h', limit: 180 }
  };

  var activeRange = '24H';
  var points = []; // [{ t: openTimeMs, c: closePrice }]
  var gotData = false;
  var hoverIdx = -1;

  function fmtUSD(n) {
    return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function setChange(pct) {
    var up = pct >= 0;
    changeEl.textContent = (up ? '▲ +' : '▼ ') + Math.abs(pct).toFixed(2) + '%';
    changeEl.className = 'bigchart-change ' + (up ? 'up' : 'down');
  }

  function draw() {
    if (points.length < 2) return;
    var w = canvas.clientWidth;
    var h = canvas.clientHeight;
    if (!w || !h) return;
    var dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    var min = Infinity, max = -Infinity, i, p;
    for (i = 0; i < points.length; i++) {
      p = points[i].c;
      if (p < min) min = p;
      if (p > max) max = p;
    }
    var pad = (max - min) * 0.1 || 1;
    min -= pad; max += pad;
    var stepX = w / (points.length - 1);
    function x(idx) { return idx * stepX; }
    function y(v) { return h - ((v - min) / (max - min)) * h; }

    var upRange = points[points.length - 1].c >= points[0].c;
    var color = upRange ? GREEN : RED;
    var muted = getComputedStyle(document.documentElement).getPropertyValue('--muted').trim() || '#8b98b8';

    // faint horizontal gridlines
    ctx.strokeStyle = 'rgba(148, 184, 255, 0.07)';
    ctx.lineWidth = 1;
    [0.25, 0.5, 0.75].forEach(function (f) {
      var gy = Math.round(h * f) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    });

    // range high and low labels
    ctx.fillStyle = muted;
    ctx.font = '600 11px Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(fmtUSD(max - pad), 2, 14);
    ctx.fillText(fmtUSD(min + pad), 2, h - 6);

    // area fill
    var grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, upRange ? 'rgba(22, 199, 132, 0.30)' : 'rgba(234, 57, 67, 0.30)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.beginPath();
    ctx.moveTo(0, y(points[0].c));
    for (i = 1; i < points.length; i++) ctx.lineTo(x(i), y(points[i].c));
    ctx.lineTo(x(points.length - 1), h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // line path (built once, stroked in passes)
    function tracePath() {
      ctx.beginPath();
      ctx.moveTo(0, y(points[0].c));
      for (var j = 1; j < points.length; j++) ctx.lineTo(x(j), y(points[j].c));
    }
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // soft neon glow under the line
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = 16;
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 2.5;
    tracePath();
    ctx.stroke();
    tracePath();
    ctx.stroke();
    ctx.restore();

    // crisp core line
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    tracePath();
    ctx.stroke();

    // last point dot with a glowing halo
    var lx = x(points.length - 1);
    var ly = y(points[points.length - 1].c);
    var halo = ctx.createRadialGradient(lx, ly, 0, lx, ly, 14);
    halo.addColorStop(0, upRange ? 'rgba(22, 199, 132, 0.55)' : 'rgba(234, 57, 67, 0.55)');
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.beginPath();
    ctx.arc(lx, ly, 14, 0, Math.PI * 2);
    ctx.fillStyle = halo;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(lx, ly, 3.4, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(lx, ly, 1.4, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    // hover crosshair with price label
    if (hoverIdx >= 0 && hoverIdx < points.length) {
      var hx = x(hoverIdx);
      var hy = y(points[hoverIdx].c);
      ctx.strokeStyle = 'rgba(148, 184, 255, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, 0);
      ctx.lineTo(hx, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(hx, hy, 5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      var label = fmtUSD(points[hoverIdx].c);
      ctx.font = '700 12px Space Grotesk, sans-serif';
      var tw = ctx.measureText(label).width;
      var boxW = tw + 16;
      var boxX = Math.max(4, Math.min(w - boxW - 4, hx - boxW / 2));
      var boxY = Math.max(4, hy - 38);
      ctx.fillStyle = 'rgba(7, 11, 18, 0.88)';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(boxX, boxY, boxW, 24, 7);
      else ctx.rect(boxX, boxY, boxW, 24);
      ctx.fill();
      ctx.fillStyle = '#e8eef7';
      ctx.textAlign = 'center';
      ctx.fillText(label, boxX + boxW / 2, boxY + 16.5);
    }
  }

  function applyKlines(rows) {
    if (!rows || !rows.length) return;
    points = rows.map(function (k) { return { t: k[0], c: parseFloat(k[4]) }; });
    var first = points[0].c;
    var last = points[points.length - 1].c;
    priceEl.textContent = fmtUSD(last);
    setChange(first > 0 ? ((last - first) / first) * 100 : 0);
    if (!gotData) {
      gotData = true;
      card.classList.remove('loading');
      statusEl.hidden = true;
      statusEl.classList.remove('error');
    }
    draw();
  }

  function loadRange(range) {
    var cfg = RANGES[range];
    var url = REST_BASE + '/api/v3/klines?symbol=BTCUSDT&interval=' + cfg.interval + '&limit=' + cfg.limit;
    return fetch(url)
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(applyKlines);
  }

  var buttons = card.querySelectorAll('.range-btn');
  buttons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var range = btn.getAttribute('data-range');
      if (!RANGES[range] || range === activeRange) return;
      activeRange = range;
      hoverIdx = -1;
      buttons.forEach(function (b) { b.classList.toggle('active', b === btn); });
      loadRange(range).catch(function () { /* keep showing the last good data */ });
    });
  });

  canvas.addEventListener('mousemove', function (ev) {
    if (points.length < 2) return;
    var rect = canvas.getBoundingClientRect();
    var stepX = rect.width / (points.length - 1);
    var idx = Math.round((ev.clientX - rect.left) / stepX);
    idx = Math.max(0, Math.min(points.length - 1, idx));
    if (idx !== hoverIdx) {
      hoverIdx = idx;
      draw();
    }
  });
  canvas.addEventListener('mouseleave', function () {
    if (hoverIdx !== -1) {
      hoverIdx = -1;
      draw();
    }
  });

  /* -------------------------------------------------------------- boot */
  card.classList.add('loading');
  loadRange(activeRange).catch(function () { /* the retry below reports */ });
  setTimeout(function () {
    if (!gotData) {
      card.classList.remove('loading');
      statusEl.hidden = false;
      statusEl.classList.add('error');
      statusEl.textContent = 'Live feed unavailable. Please refresh.';
    }
  }, 12000);
  setInterval(function () {
    loadRange(activeRange).catch(function () { /* keep last good state */ });
  }, 10000);
  window.addEventListener('resize', draw);
})();
