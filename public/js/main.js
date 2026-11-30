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
})();
