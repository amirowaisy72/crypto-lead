/* Live Bitcoin chart card (homepage hero).
   Real market data only, from Binance public endpoints (no API key):
   REST  https://data-api.binance.vision
   WS    wss://data-stream.binance.vision/ws/btcusdt@kline_1m
   Falls back to REST polling every 10 seconds if the socket fails. */
(function () {
  'use strict';

  var card = document.getElementById('btcCard');
  if (!card) return;

  var priceEl = document.getElementById('btcPrice');
  var changeEl = document.getElementById('btcChange');
  var statusEl = document.getElementById('btcStatus');
  var canvas = document.getElementById('btcChart');
  var highEl = document.getElementById('btcHigh');
  var lowEl = document.getElementById('btcLow');
  var volumeEl = document.getElementById('btcVolume');
  if (!priceEl || !canvas || !canvas.getContext) return;
  var ctx = canvas.getContext('2d');

  var REST_BASE = 'https://data-api.binance.vision';
  var WS_URL = 'wss://data-stream.binance.vision/ws/btcusdt@kline_1m';
  var MAX_POINTS = 120;
  var GREEN = '#16c784';
  var RED = '#ea3943';

  var candles = []; // [{ t: openTimeMs, c: closePrice }]
  var lastPrice = null;
  var gotData = false;
  var pollTimer = null;
  var flashTimer = null;

  /* ------------------------------------------------------------ format */
  function fmtUSD(n) {
    return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function fmtBTC(n) {
    return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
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
    priceEl.textContent = fmtUSD(p);
  }

  function setChange(pct) {
    var up = pct >= 0;
    changeEl.textContent = (up ? '▲ ' : '▼ ') + Math.abs(pct).toFixed(2) + '%';
    changeEl.className = 'live-change ' + (up ? 'up' : 'down');
  }

  function setStats(ticker) {
    highEl.textContent = fmtUSD(parseFloat(ticker.highPrice));
    lowEl.textContent = fmtUSD(parseFloat(ticker.lowPrice));
    volumeEl.textContent = fmtBTC(parseFloat(ticker.volume));
    setChange(parseFloat(ticker.priceChangePercent));
  }

  function draw() {
    if (candles.length < 2) return;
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
    for (i = 0; i < candles.length; i++) {
      p = candles[i].c;
      if (p < min) min = p;
      if (p > max) max = p;
    }
    var pad = (max - min) * 0.12 || 1;
    min -= pad; max += pad;
    var stepX = w / (MAX_POINTS - 1);
    var startX = w - (candles.length - 1) * stepX;
    function y(v) { return h - ((v - min) / (max - min)) * h; }

    var upWindow = candles[candles.length - 1].c >= candles[0].c;
    var color = upWindow ? GREEN : RED;

    // area fill
    var grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, upWindow ? 'rgba(22, 199, 132, 0.32)' : 'rgba(234, 57, 67, 0.32)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.beginPath();
    ctx.moveTo(startX, y(candles[0].c));
    for (i = 1; i < candles.length; i++) ctx.lineTo(startX + i * stepX, y(candles[i].c));
    ctx.lineTo(startX + (candles.length - 1) * stepX, h);
    ctx.lineTo(startX, h);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // line path (built once, stroked in passes)
    function tracePath() {
      ctx.beginPath();
      ctx.moveTo(startX, y(candles[0].c));
      for (i = 1; i < candles.length; i++) ctx.lineTo(startX + i * stepX, y(candles[i].c));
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
    var lx = startX + (candles.length - 1) * stepX;
    var ly = y(candles[candles.length - 1].c);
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
  function onData() {
    if (!gotData) {
      gotData = true;
      showLive();
    }
    draw();
  }

  function applyKlines(rows) {
    var fresh = rows.map(function (k) { return { t: k[0], c: parseFloat(k[4]) }; });
    if (!fresh.length) return;
    var ourLast = candles.length ? candles[candles.length - 1].t : 0;
    if (fresh[fresh.length - 1].t >= ourLast) {
      candles = fresh.slice(-MAX_POINTS);
    }
    setPrice(fresh[fresh.length - 1].c);
    onData();
  }

  function applyTick(close, openTime) {
    var last = candles[candles.length - 1];
    if (last && last.t === openTime) {
      last.c = close;
    } else if (!last || openTime > last.t) {
      candles.push({ t: openTime, c: close });
      if (candles.length > MAX_POINTS) candles.splice(0, candles.length - MAX_POINTS);
    }
    setPrice(close);
    onData();
  }

  function fetchJSON(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  function loadRest() {
    return Promise.all([
      fetchJSON(REST_BASE + '/api/v3/klines?symbol=BTCUSDT&interval=1m&limit=' + MAX_POINTS),
      fetchJSON(REST_BASE + '/api/v3/ticker/24hr?symbol=BTCUSDT')
    ]).then(function (res) {
      applyKlines(res[0]);
      setStats(res[1]);
    });
  }

  /* ------------------------------------------------- polling fallback */
  function startPolling() {
    if (pollTimer) return;
    pollTimer = setInterval(function () {
      loadRest().catch(function () { /* keep last good state */ });
    }, 10000);
  }
  function stopPolling() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  }

  /* ------------------------------------------------------------ socket */
  function connectWS() {
    var ws;
    try {
      ws = new WebSocket(WS_URL);
    } catch (e) {
      startPolling();
      return;
    }
    ws.onopen = function () { stopPolling(); };
    ws.onmessage = function (ev) {
      try {
        var msg = JSON.parse(ev.data);
        if (msg && msg.k) applyTick(parseFloat(msg.k.c), msg.k.t);
      } catch (e) { /* ignore malformed frames */ }
    };
    ws.onerror = function () {
      try { ws.close(); } catch (e) { /* already closed */ }
    };
    ws.onclose = function () { startPolling(); };
  }

  /* -------------------------------------------------------------- boot */
  loadRest().catch(function () { /* socket or polling may still deliver */ });
  connectWS();
  setTimeout(showUnavailable, 12000);
  window.addEventListener('resize', draw);
})();
