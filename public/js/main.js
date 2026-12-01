'use strict';
(function () {
  var toggle = document.getElementById('navToggle');
  var nav = document.getElementById('mainNav');
  if (toggle && nav) {
    toggle.addEventListener('click', function () {
      var open = nav.classList.toggle('open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }
  var year = document.getElementById('year');
  if (year) year.textContent = String(new Date().getFullYear());

  /* ------------------------------------------------------ service worker */
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js').catch(function () { /* offline support unavailable */ });
    });
  }

  var header = document.getElementById('siteHeader');
  if (header) {
    var onScroll = function () {
      header.style.boxShadow = window.scrollY > 8 ? '0 10px 30px rgba(0,0,0,.35)' : 'none';
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  /* ------------------------------------------------------ theme switcher */
  var themeBtn = document.getElementById('themeToggle');
  function syncThemeLabel() {
    if (!themeBtn) return;
    var isLight = document.documentElement.getAttribute('data-theme') === 'light';
    themeBtn.setAttribute('aria-label', isLight ? 'Switch to dark theme' : 'Switch to light theme');
  }
  if (themeBtn) {
    syncThemeLabel();
    themeBtn.addEventListener('click', function () {
      var next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', next);
      try { localStorage.setItem('stockedge-theme', next); } catch (e) { /* storage unavailable */ }
      syncThemeLabel();
    });
  }

  /* ------------------------------------------------------ scroll reveal */
  var revealEls = document.querySelectorAll('.reveal');
  if (revealEls.length) {
    var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion || !('IntersectionObserver' in window)) {
      revealEls.forEach(function (el) { el.classList.add('visible'); });
    } else {
      var revealObserver = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('visible');
            revealObserver.unobserve(entry.target);
          }
        });
      }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
      revealEls.forEach(function (el) { revealObserver.observe(el); });
    }
  }

  /* ------------------------------------------------------ FAQ accordion */
  var faqItems = document.querySelectorAll('.faq-item');
  if (faqItems.length) {
    faqItems.forEach(function (item) {
      var btn = item.querySelector('.faq-q');
      var panel = item.querySelector('.faq-a');
      if (!btn || !panel) return;
      btn.addEventListener('click', function () {
        var wasOpen = item.classList.contains('open');
        faqItems.forEach(function (other) {
          other.classList.remove('open');
          var otherPanel = other.querySelector('.faq-a');
          var otherBtn = other.querySelector('.faq-q');
          if (otherPanel) otherPanel.style.maxHeight = null;
          if (otherBtn) otherBtn.setAttribute('aria-expanded', 'false');
        });
        if (!wasOpen) {
          item.classList.add('open');
          panel.style.maxHeight = panel.scrollHeight + 'px';
          btn.setAttribute('aria-expanded', 'true');
        }
      });
    });
  }

  /* ------------------------------------------------- shared market data
   * One poll of /api/market feeds the snapshot cards, the market
   * breadth gauge and the top movers lists. When the feed is down,
   * each tool shows an honest unavailable state with no numbers. */
  function inrFmt(value, decimals) {
    return '₹' + Number(value).toLocaleString('en-IN', {
      minimumFractionDigits: decimals || 0,
      maximumFractionDigits: decimals || 0
    });
  }
  function pctFmt(v) { return (v >= 0 ? '+' : '') + Number(v).toFixed(2) + '%'; }

  var marketQuotes = null;
  var marketCallbacks = [];
  function onMarketQuotes(fn) {
    marketCallbacks.push(fn);
    if (marketQuotes) fn(marketQuotes);
  }
  function loadMarket() {
    fetch('/api/market', { headers: { Accept: 'application/json' } })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (!data || !data.ok || !data.quotes || !data.quotes.length) throw new Error('feed down');
        marketQuotes = data.quotes;
        marketCallbacks.forEach(function (fn) { fn(marketQuotes, true); });
      })
      .catch(function () {
        if (marketQuotes) return; /* keep the last good numbers on a blip */
        marketCallbacks.forEach(function (fn) { fn(null, false); });
      });
  }
  var snapGrid = document.querySelector('.snap-grid');
  var breadthCard = document.getElementById('breadthCard');
  var moversCard = document.getElementById('moversCard');
  if (snapGrid || breadthCard || moversCard) {
    loadMarket();
    window.setInterval(loadMarket, 30000);
  }

  /* ------------------------------------------------ live market snapshot */
  if (snapGrid) {
    var snapStatus = document.getElementById('snapStatus');
    onMarketQuotes(function (quotes, ok) {
      if (!ok) {
        if (snapStatus) snapStatus.textContent = 'Live feed unavailable. Please refresh.';
        return;
      }
      var bySymbol = {};
      quotes.forEach(function (q) { bySymbol[q.symbol] = q; });
      snapGrid.querySelectorAll('.snap-card').forEach(function (card) {
        var q = bySymbol[card.getAttribute('data-symbol')];
        if (!q) return;
        card.querySelector('.snap-price').textContent = inrFmt(q.price, 2);
        var chip = card.querySelector('.snap-change');
        chip.textContent = pctFmt(q.changePct);
        chip.className = 'snap-change ' + (q.changePct >= 0 ? 'up' : 'down');
      });
      if (snapStatus) snapStatus.textContent = 'Live from NSE and BSE. Refreshes every 30 seconds.';
    });
  }

  /* ------------------------------------------------------ market breadth */
  if (breadthCard) {
    var breadthStatus = document.getElementById('breadthStatus');
    var breadthGauge = document.getElementById('breadthGauge');
    var breadthArc = document.getElementById('breadthArc');
    var breadthNeedle = document.getElementById('breadthNeedle');
    var breadthMarker = document.getElementById('breadthMarker');
    var breadthMarkerGlow = document.getElementById('breadthMarkerGlow');
    var breadthValue = document.getElementById('breadthValue');
    var breadthLabel = document.getElementById('breadthLabel');
    var breadthCounts = document.getElementById('breadthCounts');
    var BREADTH_ARC_LEN = 276.5;
    onMarketQuotes(function (quotes, ok) {
      if (!ok || !quotes) {
        if (breadthStatus) {
          breadthStatus.textContent = 'Live feed unavailable. Please refresh.';
          breadthStatus.classList.add('error');
        }
        return;
      }
      var up = 0, down = 0, flat = 0;
      quotes.forEach(function (q) {
        if (q.symbol.indexOf('.NS') === -1) return; /* stocks only, not indices */
        if (q.changePct > 0.005) up += 1;
        else if (q.changePct < -0.005) down += 1;
        else flat += 1;
      });
      var total = up + down;
      if (!total) return;
      var pct = (up / total) * 100;
      var col = pct < 35 ? '#ea3943' : pct <= 55 ? '#f0b90b' : '#16c784';
      var angle = Math.PI * (1 - pct / 100);
      var cx = 120, cy = 116, r = 88;
      var mx = cx + r * Math.cos(angle);
      var my = cy - r * Math.sin(angle);
      var nx = cx + (r - 18) * Math.cos(angle);
      var ny = cy - (r - 18) * Math.sin(angle);
      if (breadthArc) {
        breadthArc.style.strokeDasharray = (pct / 100 * BREADTH_ARC_LEN).toFixed(1) + ' ' + BREADTH_ARC_LEN;
      }
      if (breadthNeedle) {
        breadthNeedle.setAttribute('x2', nx.toFixed(1));
        breadthNeedle.setAttribute('y2', ny.toFixed(1));
        breadthNeedle.setAttribute('stroke', col);
      }
      [breadthMarker, breadthMarkerGlow].forEach(function (el) {
        if (!el) return;
        el.setAttribute('cx', mx.toFixed(1));
        el.setAttribute('cy', my.toFixed(1));
        el.setAttribute('fill', col);
      });
      if (breadthValue) {
        breadthValue.textContent = Math.round(pct) + '%';
        breadthValue.style.color = col;
      }
      if (breadthLabel) {
        breadthLabel.textContent = (pct < 35 ? 'Weak breadth' : pct <= 55 ? 'Mixed breadth' : 'Strong breadth') + ' - advancing';
        breadthLabel.style.color = col;
        breadthLabel.style.borderColor = col;
        breadthLabel.style.background = col + '1f';
      }
      if (breadthCounts) breadthCounts.textContent = up + ' up · ' + down + ' down · ' + flat + ' flat';
      if (breadthGauge) breadthGauge.hidden = false;
      if (breadthStatus) {
        breadthStatus.textContent = 'Counted from the popular stocks in the snapshot above, live from NSE.';
        breadthStatus.classList.remove('error');
      }
    });
  }

  /* ---------------------------------------------------------- top movers */
  if (moversCard) {
    var gainersList = document.getElementById('gainersList');
    var losersList = document.getElementById('losersList');
    var moversStatus = document.getElementById('moversStatus');
    function moverRow(rank, q) {
      var li = document.createElement('li');
      li.className = 'mover-row';
      var rankEl = document.createElement('span');
      rankEl.className = 'mover-rank';
      rankEl.textContent = String(rank);
      var nameEl = document.createElement('span');
      nameEl.className = 'mover-sym';
      nameEl.textContent = q.name;
      var priceEl = document.createElement('span');
      priceEl.className = 'mover-price';
      priceEl.textContent = inrFmt(q.price, 2);
      var chip = document.createElement('span');
      chip.className = 'chip ' + (q.changePct >= 0 ? 'up' : 'down');
      chip.textContent = pctFmt(q.changePct);
      li.appendChild(rankEl);
      li.appendChild(nameEl);
      li.appendChild(priceEl);
      li.appendChild(chip);
      return li;
    }
    onMarketQuotes(function (quotes, ok) {
      if (!ok) {
        if (moversStatus) moversStatus.textContent = 'Live feed unavailable. Please refresh.';
        return;
      }
      var stocks = quotes.filter(function (q) { return q.symbol.indexOf('.NS') !== -1; });
      var sorted = stocks.slice().sort(function (a, b) { return b.changePct - a.changePct; });
      gainersList.innerHTML = '';
      losersList.innerHTML = '';
      sorted.slice(0, 5).forEach(function (q, i) { gainersList.appendChild(moverRow(i + 1, q)); });
      sorted.slice(-5).reverse().forEach(function (q, i) { losersList.appendChild(moverRow(i + 1, q)); });
      if (moversStatus) moversStatus.textContent = 'From the popular stocks in the snapshot above, live from NSE.';
    });
  }

  /* --------------------------------------- brokerage and charges tool
   * Standard published Indian charges, computed locally. Delivery:
   * brokerage 0.1% of turnover, STT 0.1% of turnover, exchange charges
   * 0.00297% of turnover, GST 18% on (brokerage + exchange charges),
   * SEBI charges 0.0001% of turnover, stamp duty 0.015% on the buy
   * side. Intraday: brokerage 0.03% of turnover, STT 0.025% on the
   * sell side only, stamp duty 0.003% on the buy side, rest the same. */
  var chargesCard = document.getElementById('chargesCard');
  if (chargesCard) {
    var chBuy = document.getElementById('chBuy');
    var chSell = document.getElementById('chSell');
    var chQty = document.getElementById('chQty');
    var chType = document.getElementById('chType');
    var chargesBreakup = document.getElementById('chargesBreakup');
    var chargesTotal = document.getElementById('chargesTotal');
    var chargesNet = document.getElementById('chargesNet');
    var chargesNetBox = document.getElementById('chargesNetBox');
    function chNum(el) {
      var v = parseFloat(el.value);
      return isFinite(v) && v > 0 ? v : 0;
    }
    function chRow(label, value) {
      var div = document.createElement('div');
      div.className = 'chart-row';
      var s = document.createElement('span');
      s.textContent = label;
      var b = document.createElement('b');
      b.textContent = inrFmt(value, 2);
      div.appendChild(s);
      div.appendChild(b);
      return div;
    }
    function chCalc() {
      var buyValue = chNum(chBuy) * chNum(chQty);
      var sellValue = chNum(chSell) * chNum(chQty);
      var turnover = buyValue + sellValue;
      var intraday = chType.value === 'intraday';
      var brokerage = turnover * (intraday ? 0.0003 : 0.001);
      var stt = intraday ? sellValue * 0.00025 : turnover * 0.001;
      var exchange = turnover * 0.0000297;
      var gst = (brokerage + exchange) * 0.18;
      var sebi = turnover * 0.000001;
      var stamp = buyValue * (intraday ? 0.00003 : 0.00015);
      var total = brokerage + stt + exchange + gst + sebi + stamp;
      var net = (sellValue - buyValue) - total;
      chargesBreakup.innerHTML = '';
      chargesBreakup.appendChild(chRow('Brokerage', brokerage));
      chargesBreakup.appendChild(chRow('STT', stt));
      chargesBreakup.appendChild(chRow('Exchange charges', exchange));
      chargesBreakup.appendChild(chRow('GST', gst));
      chargesBreakup.appendChild(chRow('SEBI charges', sebi));
      chargesBreakup.appendChild(chRow('Stamp duty', stamp));
      chargesTotal.textContent = inrFmt(total, 2);
      chargesNet.textContent = (net < 0 ? '-' : '') + inrFmt(Math.abs(net), 2);
      chargesNetBox.classList.toggle('loss', net < 0);
    }
    [chBuy, chSell, chQty].forEach(function (el) { el.addEventListener('input', chCalc); });
    chType.addEventListener('change', chCalc);
    chCalc();
  }

  /* ------------------------------------------------ profit and loss tool */
  var plCard = document.getElementById('plCard');
  if (plCard) {
    var plBuy = document.getElementById('plBuy');
    var plQty = document.getElementById('plQty');
    var plSell = document.getElementById('plSell');
    var plPaid = document.getElementById('plPaid');
    var plValue = document.getElementById('plValue');
    var plResult = document.getElementById('plResult');
    var plResultBox = document.getElementById('plResultBox');
    function plCompute() {
      var buy = parseFloat(plBuy.value) || 0;
      var qty = parseFloat(plQty.value) || 0;
      var sell = parseFloat(plSell.value) || 0;
      var paidAmt = buy * qty;
      var valueAmt = sell * qty;
      var diff = valueAmt - paidAmt;
      var pct = paidAmt > 0 ? (diff / paidAmt) * 100 : 0;
      plPaid.textContent = inrFmt(paidAmt, 2);
      plValue.textContent = inrFmt(valueAmt, 2);
      var sign = diff > 0 ? '+' : (diff < 0 ? '-' : '');
      plResult.textContent = sign + inrFmt(Math.abs(diff), 2) + ' (' + sign + Math.abs(pct).toFixed(2) + '%)';
      plResultBox.classList.toggle('loss', diff < 0);
    }
    [plBuy, plQty, plSell].forEach(function (el) { el.addEventListener('input', plCompute); });
    plCompute();
  }

  /* ----------------------------------------- candlestick pattern guide
   * Each pattern is drawn from simple OHLC candle data on a 0 to 100
   * scale: green when the close is above the open, red otherwise. */
  var candleCard = document.getElementById('candleCard');
  if (candleCard) {
    var candleCanvas = document.getElementById('candleCanvas');
    var candleMeaning = document.getElementById('candleMeaning');
    var candleBtns = candleCard.querySelectorAll('[data-pattern]');
    var CANDLE_PATTERNS = {
      hammer: [{ o: 70, c: 62, h: 72, l: 58 }, { o: 62, c: 54, h: 64, l: 50 }, { o: 46, c: 50, h: 52, l: 18 }],
      doji: [{ o: 60, c: 52, h: 63, l: 49 }, { o: 50, c: 50, h: 66, l: 34 }],
      bullEngulf: [{ o: 56, c: 46, h: 58, l: 43 }, { o: 44, c: 60, h: 62, l: 42 }],
      bearEngulf: [{ o: 44, c: 54, h: 56, l: 42 }, { o: 56, c: 42, h: 58, l: 40 }],
      morningStar: [{ o: 66, c: 48, h: 68, l: 45 }, { o: 44, c: 42, h: 47, l: 39 }, { o: 45, c: 64, h: 66, l: 43 }],
      eveningStar: [{ o: 40, c: 58, h: 60, l: 38 }, { o: 62, c: 60, h: 65, l: 57 }, { o: 58, c: 40, h: 60, l: 37 }],
      shootingStar: [{ o: 52, c: 60, h: 62, l: 50 }, { o: 62, c: 66, h: 64, l: 60 }, { o: 64, c: 60, h: 92, l: 58 }]
    };
    var candleCurrent = 'hammer';
    function candleDraw() {
      if (!candleCanvas || !candleCanvas.getContext) return;
      var dpr = window.devicePixelRatio || 1;
      var w = candleCanvas.clientWidth;
      var h = candleCanvas.clientHeight;
      if (!w || !h) return;
      if (candleCanvas.width !== Math.round(w * dpr) || candleCanvas.height !== Math.round(h * dpr)) {
        candleCanvas.width = Math.round(w * dpr);
        candleCanvas.height = Math.round(h * dpr);
      }
      var ctx = candleCanvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      var light = document.documentElement.getAttribute('data-theme') === 'light';
      var grid = light ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.08)';
      var padTop = 14, padBottom = 14;
      function y(v) { return padTop + (1 - v / 100) * (h - padTop - padBottom); }
      ctx.strokeStyle = grid;
      ctx.lineWidth = 1;
      [20, 40, 60, 80].forEach(function (v) {
        ctx.beginPath();
        ctx.moveTo(0, y(v));
        ctx.lineTo(w, y(v));
        ctx.stroke();
      });
      var candles = CANDLE_PATTERNS[candleCurrent] || [];
      var slot = w / candles.length;
      var bodyW = Math.min(64, slot * 0.42);
      candles.forEach(function (cd, i) {
        var cx = slot * i + slot / 2;
        var color = cd.c >= cd.o ? '#0ecb81' : '#f6465d';
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx, y(cd.h));
        ctx.lineTo(cx, y(cd.l));
        ctx.stroke();
        var top = y(Math.max(cd.o, cd.c));
        var height = Math.max(3, Math.abs(y(cd.o) - y(cd.c)));
        ctx.fillRect(cx - bodyW / 2, top, bodyW, height);
      });
    }
    function candleSelect(name) {
      if (!CANDLE_PATTERNS[name]) return;
      candleCurrent = name;
      candleBtns.forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-pattern') === name); });
      if (candleMeaning) {
        candleMeaning.setAttribute('data-i18n', 'home.candle.' + name + '.meaning');
        var lang = document.documentElement.getAttribute('lang') === 'hi' ? 'hi' : 'en';
        var dict = window.stockedgeI18n && window.stockedgeI18n.strings;
        var text = (dict && dict[lang] && dict[lang]['home.candle.' + name + '.meaning']) ||
          (dict && dict.en && dict.en['home.candle.' + name + '.meaning']);
        if (text) candleMeaning.textContent = text;
      }
      candleDraw();
    }
    candleBtns.forEach(function (b) {
      b.addEventListener('click', function () { candleSelect(b.getAttribute('data-pattern')); });
    });
    window.addEventListener('resize', candleDraw);
    candleDraw();
  }
})();
