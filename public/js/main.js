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

  /* ------------------------------------------------------ live coin snapshot */
  var coinGrid = document.getElementById('coinGrid');
  if (coinGrid) {
    var coinStatus = document.getElementById('coinStatus');
    var COIN_SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'BNBUSDT', 'SOLUSDT'];
    var coinUrl = 'https://data-api.binance.vision/api/v3/ticker/24hr?symbols=' +
      encodeURIComponent(JSON.stringify(COIN_SYMBOLS));
    var formatUsd = function (value) {
      return '$' + Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    };
    var loadCoins = function () {
      fetch(coinUrl)
        .then(function (res) {
          if (!res.ok) throw new Error('Request failed');
          return res.json();
        })
        .then(function (rows) {
          var bySymbol = {};
          rows.forEach(function (row) { bySymbol[row.symbol] = row; });
          COIN_SYMBOLS.forEach(function (symbol) {
            var row = bySymbol[symbol];
            if (!row) return;
            var card = coinGrid.querySelector('[data-coin="' + symbol + '"]');
            if (!card) return;
            card.querySelector('.coin-price').textContent = formatUsd(row.lastPrice);
            var change = parseFloat(row.priceChangePercent);
            var changeEl = card.querySelector('.coin-change');
            changeEl.textContent = (change >= 0 ? '▲ +' : '▼ ') + change.toFixed(2) + '% in 24h';
            changeEl.className = 'coin-change ' + (change >= 0 ? 'up' : 'down');
          });
          if (coinStatus) coinStatus.textContent = 'Live from Binance. Prices update every 15 seconds.';
        })
        .catch(function () {
          if (coinStatus) coinStatus.textContent = 'Live feed unavailable';
        });
    };
    loadCoins();
    window.setInterval(loadCoins, 15000);
  }

  /* ------------------------------------------------------ SIP calculator */
  var sipCalc = document.getElementById('sipCalc');
  if (sipCalc) {
    var inr = function (value) {
      return '₹' + Math.round(value).toLocaleString('en-IN');
    };
    var sipOut = {
      invested: document.getElementById('sipInvested'),
      gains: document.getElementById('sipGains'),
      value: document.getElementById('sipValue')
    };
    var sipPairs = [
      { range: document.getElementById('sipMonthly'), num: document.getElementById('sipMonthlyNum') },
      { range: document.getElementById('sipYears'), num: document.getElementById('sipYearsNum') },
      { range: document.getElementById('sipReturn'), num: document.getElementById('sipReturnNum') }
    ];
    var sipCompute = function () {
      var monthly = parseFloat(sipPairs[0].range.value) || 0;
      var years = parseFloat(sipPairs[1].range.value) || 0;
      var annual = parseFloat(sipPairs[2].range.value) || 0;
      var r = annual / 12 / 100;
      var n = years * 12;
      var futureValue = r > 0
        ? monthly * (((Math.pow(1 + r, n) - 1) / r) * (1 + r))
        : monthly * n;
      var invested = monthly * n;
      if (sipOut.invested) sipOut.invested.textContent = inr(invested);
      if (sipOut.gains) sipOut.gains.textContent = inr(futureValue - invested);
      if (sipOut.value) sipOut.value.textContent = inr(futureValue);
    };
    sipPairs.forEach(function (pair) {
      if (!pair.range || !pair.num) return;
      pair.range.addEventListener('input', function () {
        pair.num.value = pair.range.value;
        sipCompute();
      });
      pair.num.addEventListener('input', function () {
        var v = parseFloat(pair.num.value);
        if (isNaN(v)) return;
        var min = parseFloat(pair.range.min);
        var max = parseFloat(pair.range.max);
        pair.range.value = String(Math.min(max, Math.max(min, v)));
        sipCompute();
      });
      pair.num.addEventListener('change', function () {
        pair.num.value = pair.range.value;
      });
    });
    sipCompute();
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

  /* ------------------------------------------------- shared market data */
  var BINANCE = 'https://data-api.binance.vision';
  var MARKET_SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'BNBUSDT', 'SOLUSDT', 'XRPUSDT', 'DOGEUSDT'];
  function fetchJson(url) {
    return fetch(url).then(function (res) {
      if (!res.ok) throw new Error('Request failed');
      return res.json();
    });
  }
  function loadCoinPrices() {
    var url = BINANCE + '/api/v3/ticker/24hr?symbols=' + encodeURIComponent(JSON.stringify(MARKET_SYMBOLS));
    return fetchJson(url).then(function (rows) {
      var map = {};
      rows.forEach(function (row) { map[row.symbol] = parseFloat(row.lastPrice); });
      return map;
    });
  }
  function loadInrRate() {
    return fetchJson('https://open.er-api.com/v6/latest/USD').then(function (data) {
      var rate = data && data.rates ? parseFloat(data.rates.INR) : NaN;
      if (!isFinite(rate) || rate <= 0) throw new Error('No INR rate');
      return rate;
    });
  }
  function inrFmt(value, decimals) {
    return '₹' + Number(value).toLocaleString('en-IN', {
      minimumFractionDigits: decimals || 0,
      maximumFractionDigits: decimals || 0
    });
  }
  function usdFmt(value) {
    return '$' + Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  /* ------------------------------------------------------ fear and greed */
  var fngCard = document.getElementById('fngCard');
  if (fngCard) {
    var fngStatus = document.getElementById('fngStatus');
    var fngGauge = document.getElementById('fngGauge');
    var fngValue = document.getElementById('fngValue');
    var fngLabel = document.getElementById('fngLabel');
    var fngArc = document.getElementById('fngArc');
    var fngNeedle = document.getElementById('fngNeedle');
    var fngMarker = document.getElementById('fngMarker');
    var fngMarkerGlow = document.getElementById('fngMarkerGlow');
    var FNG_ARC_LEN = 276.5;
    function fngBand(v) {
      if (v <= 24) return '#ea3943';
      if (v <= 44) return '#f97316';
      if (v <= 55) return '#f0b90b';
      if (v <= 74) return '#a3d635';
      return '#16c784';
    }
    fetchJson('https://api.alternative.me/fng/?limit=1')
      .then(function (data) {
        var row = data && data.data && data.data[0];
        if (!row) throw new Error('No data');
        var v = parseInt(row.value, 10);
        if (!isFinite(v)) throw new Error('Bad value');
        v = Math.max(0, Math.min(100, v));
        var color = fngBand(v);
        var angle = Math.PI * (1 - v / 100);
        var cx = 120, cy = 116, r = 88;
        var mx = cx + r * Math.cos(angle);
        var my = cy - r * Math.sin(angle);
        var nx = cx + (r - 18) * Math.cos(angle);
        var ny = cy - (r - 18) * Math.sin(angle);
        fngArc.style.strokeDasharray = (v / 100 * FNG_ARC_LEN).toFixed(1) + ' ' + FNG_ARC_LEN;
        fngNeedle.setAttribute('x2', nx.toFixed(1));
        fngNeedle.setAttribute('y2', ny.toFixed(1));
        fngNeedle.setAttribute('stroke', color);
        [fngMarker, fngMarkerGlow].forEach(function (c) {
          c.setAttribute('cx', mx.toFixed(1));
          c.setAttribute('cy', my.toFixed(1));
          c.setAttribute('fill', color);
        });
        fngValue.textContent = String(v);
        fngValue.style.color = color;
        fngLabel.textContent = row.value_classification || '';
        fngLabel.style.color = color;
        fngLabel.style.borderColor = color;
        fngLabel.style.background = color + '1f';
        fngGauge.hidden = false;
        fngStatus.hidden = true;
      })
      .catch(function () {
        fngStatus.textContent = 'Live feed unavailable';
        fngStatus.classList.add('error');
      });
  }

  /* --------------------------------------- converter and profit and loss */
  var convCard = document.getElementById('convCard');
  var plCard = document.getElementById('plCard');
  if (convCard || plCard) {
    var prices = null;
    var inrRate = null;

    var convAmount = document.getElementById('convAmount');
    var convCoin = document.getElementById('convCoin');
    var convOutInr = document.getElementById('convOutInr');
    var convOutUsd = document.getElementById('convOutUsd');
    var convInrRow = document.getElementById('convInrRow');
    var convStatus = document.getElementById('convStatus');
    var convRateLine = document.getElementById('convRateLine');

    var plCoin = document.getElementById('plCoin');
    var plBuy = document.getElementById('plBuy');
    var plQty = document.getElementById('plQty');
    var plSell = document.getElementById('plSell');
    var plInvested = document.getElementById('plInvested');
    var plValue = document.getElementById('plValue');
    var plResult = document.getElementById('plResult');
    var plResultBox = document.getElementById('plResultBox');
    var plStatus = document.getElementById('plStatus');
    var sellEdited = false;
    if (plSell) {
      plSell.addEventListener('input', function () {
        sellEdited = true;
        plCompute();
      });
    }

    function coinShort(symbol) { return symbol.replace('USDT', ''); }

    function renderConverter() {
      if (!convCard || !prices) return;
      var amount = parseFloat(convAmount.value) || 0;
      var price = prices[convCoin.value];
      if (!isFinite(price)) return;
      var usd = amount * price;
      convOutUsd.textContent = usdFmt(usd);
      if (inrRate) {
        convInrRow.style.display = '';
        convOutInr.textContent = inrFmt(usd * inrRate);
        convRateLine.textContent = '1 ' + coinShort(convCoin.value) + ' = ' + usdFmt(price) + ' · ' + inrFmt(price * inrRate);
      } else {
        convInrRow.style.display = 'none';
        convRateLine.textContent = '1 ' + coinShort(convCoin.value) + ' = ' + usdFmt(price) + '. INR rate unavailable right now, showing dollars only.';
      }
      convStatus.hidden = true;
    }

    function plCompute() {
      if (!plCard) return;
      var buy = parseFloat(plBuy.value) || 0;
      var qty = parseFloat(plQty.value) || 0;
      var sell = parseFloat(plSell.value) || 0;
      var invested = buy * qty;
      var value = sell * qty;
      var diff = value - invested;
      var pct = invested > 0 ? (diff / invested) * 100 : 0;
      plInvested.textContent = inrFmt(invested, 2);
      plValue.textContent = inrFmt(value, 2);
      var sign = diff > 0 ? '+' : (diff < 0 ? '-' : '');
      plResult.textContent = sign + inrFmt(Math.abs(diff), 2) + ' (' + sign + Math.abs(pct).toFixed(2) + '%)';
      plResultBox.classList.toggle('loss', diff < 0);
    }

    function renderPlPrice() {
      if (!plCard || !prices) return;
      var price = prices[plCoin.value];
      if (!isFinite(price)) return;
      if (inrRate) {
        if (!sellEdited) plSell.value = (price * inrRate).toFixed(2);
        plStatus.textContent = 'Live price loaded. The sell price follows the market until you edit it.';
      } else {
        plStatus.textContent = 'Live INR price unavailable. Enter your sell price manually.';
      }
      plCompute();
    }

    function refreshMarket() {
      var gotPrices = loadCoinPrices().then(function (map) {
        prices = map;
        return true;
      }, function () { return false; });
      var gotFx = loadInrRate().then(function (rate) {
        inrRate = rate;
        return true;
      }, function () { return false; });
      Promise.all([gotPrices, gotFx]).then(function (res) {
        if (res[0]) {
          renderConverter();
          renderPlPrice();
        } else {
          if (convStatus) {
            convStatus.hidden = false;
            convStatus.textContent = 'Live feed unavailable';
            convStatus.classList.add('error');
          }
          if (plStatus) plStatus.textContent = 'Live feed unavailable. You can still type prices manually.';
        }
      });
    }

    if (convCard) {
      convAmount.addEventListener('input', renderConverter);
      convCoin.addEventListener('change', renderConverter);
    }
    if (plCard) {
      plCoin.addEventListener('change', function () {
        sellEdited = false;
        renderPlPrice();
      });
      plBuy.addEventListener('input', plCompute);
      plQty.addEventListener('input', plCompute);
      plCompute();
    }
    refreshMarket();
    window.setInterval(refreshMarket, 30000);
  }

  /* ---------------------------------------------------------- top movers */
  var moversCard = document.getElementById('moversCard');
  if (moversCard) {
    var gainersList = document.getElementById('gainersList');
    var losersList = document.getElementById('losersList');
    var moversStatus = document.getElementById('moversStatus');
    var MOVERS_EXCLUDED = {
      USDC: 1, FDUSD: 1, TUSD: 1, DAI: 1, USD1: 1, XUSD: 1, BUSD: 1,
      EUR: 1, GBP: 1, JPY: 1, TRY: 1, BRL: 1, ARS: 1, UAH: 1, RUB: 1,
      NGN: 1, AUD: 1, ZAR: 1, MXN: 1, AED: 1, SAR: 1, IDR: 1, VND: 1,
      PHP: 1, PKR: 1, BDT: 1, KES: 1
    };
    function fmtMoverPrice(p) {
      if (p >= 100) return '$' + p.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      if (p >= 1) return '$' + p.toFixed(2);
      if (p >= 0.01) return '$' + p.toFixed(4);
      return '$' + parseFloat(p.toPrecision(3)).toString();
    }
    function moverRow(rank, row) {
      var li = document.createElement('li');
      li.className = 'mover-row';
      var rankEl = document.createElement('span');
      rankEl.className = 'mover-rank';
      rankEl.textContent = String(rank);
      var symEl = document.createElement('span');
      symEl.className = 'mover-sym';
      symEl.textContent = row.base;
      var priceEl = document.createElement('span');
      priceEl.className = 'mover-price';
      priceEl.textContent = fmtMoverPrice(row.price);
      var chip = document.createElement('span');
      chip.className = 'chip ' + (row.change >= 0 ? 'up' : 'down');
      chip.textContent = (row.change >= 0 ? '+' : '') + row.change.toFixed(2) + '%';
      li.appendChild(rankEl);
      li.appendChild(symEl);
      li.appendChild(priceEl);
      li.appendChild(chip);
      return li;
    }
    function loadMovers() {
      fetchJson(BINANCE + '/api/v3/ticker/24hr?type=MINI')
        .then(function (rows) {
          var clean = [];
          rows.forEach(function (t) {
            if (!/USDT$/.test(t.symbol)) return;
            if (/(UP|DOWN|BULL|BEAR)USDT$/.test(t.symbol)) return;
            var base = t.symbol.slice(0, -4);
            if (MOVERS_EXCLUDED[base]) return;
            var open = parseFloat(t.openPrice);
            var last = parseFloat(t.lastPrice);
            var vol = parseFloat(t.quoteVolume);
            if (!(open > 0) || !(vol >= 1000000)) return;
            clean.push({ base: base, price: last, change: ((last - open) / open) * 100 });
          });
          clean.sort(function (a, b) { return b.change - a.change; });
          var gainers = clean.slice(0, 5);
          var losers = clean.slice(-5).reverse();
          gainersList.innerHTML = '';
          losersList.innerHTML = '';
          gainers.forEach(function (row, i) { gainersList.appendChild(moverRow(i + 1, row)); });
          losers.forEach(function (row, i) { losersList.appendChild(moverRow(i + 1, row)); });
          moversStatus.textContent = 'Live from Binance. Updates every minute.';
          moversStatus.classList.remove('error');
        })
        .catch(function () {
          if (!gainersList.children.length) {
            moversStatus.textContent = 'Live feed unavailable';
            moversStatus.classList.add('error');
          }
        });
    }
    loadMovers();
    window.setInterval(loadMovers, 60000);
  }

  /* ------------------------------------------------------- Bitcoin DCA */
  function simulateDca(opens, lastClose, fxRate, monthly) {
    var usdMonthly = monthly / fxRate;
    var btc = 0;
    for (var i = 0; i < opens.length; i++) {
      btc += usdMonthly / opens[i];
    }
    var invested = monthly * opens.length;
    var valueInr = btc * lastClose * fxRate;
    var gain = valueInr - invested;
    return {
      months: opens.length,
      invested: invested,
      btc: btc,
      valueInr: valueInr,
      gain: gain,
      pct: invested > 0 ? (gain / invested) * 100 : 0
    };
  }

  var dcaCalc = document.getElementById('dcaCalc');
  if (dcaCalc) {
    var dcaMonthly = document.getElementById('dcaMonthly');
    var dcaMonthlyNum = document.getElementById('dcaMonthlyNum');
    var dcaStatus = document.getElementById('dcaStatus');
    var dcaInvested = document.getElementById('dcaInvested');
    var dcaBtc = document.getElementById('dcaBtc');
    var dcaValue = document.getElementById('dcaValue');
    var dcaGain = document.getElementById('dcaGain');
    var dcaGainBox = document.getElementById('dcaGainBox');
    var dcaYears = 3;
    var dcaCache = {};
    var dcaFx = null;

    function fmtBtc(b) {
      return parseFloat(b.toFixed(6)).toLocaleString('en-US', { maximumFractionDigits: 6 }) + ' BTC';
    }
    function dcaCompute() {
      var entry = dcaCache[dcaYears];
      if (!entry || !dcaFx) return;
      var monthly = parseFloat(dcaMonthly.value) || 0;
      var res = simulateDca(entry.opens, entry.lastClose, dcaFx, monthly);
      dcaInvested.textContent = inrFmt(res.invested);
      dcaBtc.textContent = fmtBtc(res.btc);
      dcaValue.textContent = inrFmt(res.valueInr);
      var sign = res.gain > 0 ? '+' : (res.gain < 0 ? '-' : '');
      dcaGain.textContent = sign + inrFmt(Math.abs(res.gain)) + ' (' + sign + Math.abs(res.pct).toFixed(2) + '%)';
      dcaGainBox.classList.toggle('loss', res.gain < 0);
      dcaStatus.hidden = true;
    }
    function dcaLoad() {
      if (dcaCache[dcaYears] && dcaFx) {
        dcaCompute();
        return;
      }
      dcaStatus.hidden = false;
      dcaStatus.textContent = 'Loading live data...';
      dcaStatus.classList.remove('error');
      var months = dcaYears * 12;
      var klineP = fetchJson(BINANCE + '/api/v3/klines?symbol=BTCUSDT&interval=1M&limit=' + months)
        .then(function (rows) {
          dcaCache[dcaYears] = {
            opens: rows.map(function (k) { return parseFloat(k[1]); }),
            lastClose: parseFloat(rows[rows.length - 1][4])
          };
        });
      var fxP = dcaFx ? Promise.resolve() : loadInrRate().then(function (rate) { dcaFx = rate; });
      Promise.all([klineP, fxP]).then(dcaCompute).catch(function () {
        dcaStatus.textContent = 'Live feed unavailable';
        dcaStatus.classList.add('error');
      });
    }
    dcaMonthly.addEventListener('input', function () {
      dcaMonthlyNum.value = dcaMonthly.value;
      dcaCompute();
    });
    dcaMonthlyNum.addEventListener('input', function () {
      var v = parseFloat(dcaMonthlyNum.value);
      if (isNaN(v)) return;
      dcaMonthly.value = String(Math.min(100000, Math.max(1000, v)));
      dcaCompute();
    });
    dcaMonthlyNum.addEventListener('change', function () {
      dcaMonthlyNum.value = dcaMonthly.value;
    });
    var periodBtns = document.querySelectorAll('#dcaPeriods button');
    periodBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        periodBtns.forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
        dcaYears = parseInt(btn.getAttribute('data-years'), 10) || 3;
        dcaLoad();
      });
    });
    dcaLoad();
  }
})();
