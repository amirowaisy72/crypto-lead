/* Live NIFTY 50 chart card (homepage hero).
   Real market data only, from the site's own market endpoints:
   the intraday line comes from /api/market/chart and the price,
   change and day stats from /api/market. Polls every 30 seconds.
   When the feed is down the card says so and shows no numbers. */
(function () {
  'use strict';

  var card = document.getElementById('niftyCard');
  if (!card) return;

  var priceEl = document.getElementById('niftyPrice');
  var changeEl = document.getElementById('niftyChange');
  var statusEl = document.getElementById('niftyStatus');
  var canvas = document.getElementById('niftyChart');
  var highEl = document.getElementById('niftyHigh');
  var lowEl = document.getElementById('niftyLow');
  var prevEl = document.getElementById('niftyPrev');
  if (!priceEl || !canvas || !canvas.getContext) return;
  var ctx = canvas.getContext('2d');

  var GREEN = '#16c784';
  var RED = '#ea3943';

  var points = []; // [{ t, c }]
  var lastPrice = null;
  var gotData = false;
  var flashTimer = null;

  /* ------------------------------------------------------------ format */
  function fmtINR(n) {
    return '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  /* ------------------------------------------------------------ render */
  function showLive() {
    card.classList.remove('loading', 'feed-down');
    statusEl.hidden = true;
    statusEl.classList.remove('error');
  }
  function showUnavailable() {
    if (gotData) return;
    card.classList.remove('loading');
    card.classList.add('feed-down');
    statusEl.hidden = false;
    statusEl.classList.add('error');
    statusEl.textContent = 'Live feed unavailable. Please refresh.';
  }

  function setPrice(p) {
    if (lastPrice !== null && p !== lastPrice) {
      priceEl.classList.remove('flash-up', 'flash-down');
      // restart the flash animation
      void priceEl.offsetWidth;
      priceEl.classList.add(p > lastPrice ? 'flash-up' : 'flash-down');
      if (flashTimer) clearTimeout(flashTimer);
      flashTimer = setTimeout(function () {
        priceEl.classList.remove('flash-up', 'flash-down');
      }, 650);
    }
    lastPrice = p;
    priceEl.textContent = fmtINR(p);
  }

  function setChange(pct) {
    var up = pct >= 0;
    changeEl.textContent = (up ? '▲ ' : '▼ ') + Math.abs(pct).toFixed(2) + '%';
    changeEl.className = 'live-change ' + (up ? 'up' : 'down');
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
    var pad = (max - min) * 0.12 || 1;
    min -= pad; max += pad;
    var stepX = w / (points.length - 1);
    function x(idx) { return idx * stepX; }
    function y(v) { return h - ((v - min) / (max - min)) * h; }

    var upWindow = points[points.length - 1].c >= points[0].c;
    var color = upWindow ? GREEN : RED;

    // area fill
    var grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, upWindow ? 'rgba(22, 199, 132, 0.32)' : 'rgba(234, 57, 67, 0.32)');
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
      for (i = 1; i < points.length; i++) ctx.lineTo(x(i), y(points[i].c));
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
    halo.addColorStop(0, upWindow ? 'rgba(22, 199, 132, 0.55)' : 'rgba(234, 57, 67, 0.55)');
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
  }

  /* ------------------------------------------------------------ data in */
  function fetchJSON(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  function loadChart() {
    return fetchJSON('/api/market/chart?symbol=' + encodeURIComponent('^NSEI') + '&range=1d')
      .then(function (data) {
        if (!data || !data.ok || !data.points || data.points.length < 2) throw new Error('no chart');
        points = data.points;
        if (!gotData) { gotData = true; showLive(); }
        if (lastPrice === null) setPrice(points[points.length - 1].c);
        draw();
      });
  }

  function loadQuote() {
    return fetchJSON('/api/market')
      .then(function (data) {
        if (!data || !data.ok || !data.quotes) throw new Error('no quotes');
        var q = null;
        data.quotes.forEach(function (item) { if (item.symbol === '^NSEI') q = item; });
        if (!q) throw new Error('no nifty');
        if (!gotData) { gotData = true; showLive(); }
        setPrice(q.price);
        setChange(q.changePct);
        if (highEl) highEl.textContent = fmtINR(q.dayHigh);
        if (lowEl) lowEl.textContent = fmtINR(q.dayLow);
        if (prevEl) prevEl.textContent = fmtINR(q.price - q.change);
      });
  }

  function loadAll() {
    loadChart().catch(function () { /* the quote may still land */ });
    loadQuote().catch(function () { /* the chart may still land */ });
  }

  /* -------------------------------------------------------------- boot */
  loadAll();
  setInterval(loadAll, 30000);
  setTimeout(showUnavailable, 12000);
  window.addEventListener('resize', draw);
})();
