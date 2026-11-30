'use strict';

/* ------------------------------------------------------ phone numbers */
/* Self-contained, country-aware handling for the WhatsApp field. The
 * field always displays "+<dial> <grouped national>", caps the national
 * part at the country's maximum length while typing, and validates the
 * length and first-digit rule for the detected country. The pure
 * functions are exported at the bottom of this block for Node tests. */
var COUNTRIES = [
  { iso: 'IN', dial: '91', name: 'India', lengths: [10], groups: [5, 5], start: '[6-9]' },
  { iso: 'PK', dial: '92', name: 'Pakistan', lengths: [10], groups: [3, 7], start: '3' },
  { iso: 'BD', dial: '880', name: 'Bangladesh', lengths: [10], groups: [3, 7], start: '1' },
  { iso: 'NP', dial: '977', name: 'Nepal', lengths: [10], groups: [3, 7], start: '9' },
  { iso: 'LK', dial: '94', name: 'Sri Lanka', lengths: [9], groups: [2, 3, 4] },
  { iso: 'AE', dial: '971', name: 'UAE', lengths: [9], groups: [2, 3, 4] },
  { iso: 'SA', dial: '966', name: 'Saudi Arabia', lengths: [9], groups: [2, 3, 4] },
  { iso: 'QA', dial: '974', name: 'Qatar', lengths: [8], groups: [4, 4] },
  { iso: 'KW', dial: '965', name: 'Kuwait', lengths: [8], groups: [4, 4] },
  { iso: 'OM', dial: '968', name: 'Oman', lengths: [8], groups: [4, 4] },
  { iso: 'BH', dial: '973', name: 'Bahrain', lengths: [8], groups: [4, 4] },
  { iso: 'US', dial: '1', name: 'United States', lengths: [10], groups: [3, 3, 4] },
  { iso: 'GB', dial: '44', name: 'United Kingdom', lengths: [10], groups: [4, 3, 3] },
  { iso: 'AU', dial: '61', name: 'Australia', lengths: [9], groups: [1, 4, 4] },
  { iso: 'SG', dial: '65', name: 'Singapore', lengths: [8], groups: [4, 4] },
  { iso: 'MY', dial: '60', name: 'Malaysia', lengths: [9, 10], groups: [2, 4, 4] },
  { iso: 'ID', dial: '62', name: 'Indonesia', lengths: [9, 10, 11, 12], groups: [3, 4, 4] },
  { iso: 'PH', dial: '63', name: 'Philippines', lengths: [10], groups: [3, 3, 4] },
  { iso: 'DE', dial: '49', name: 'Germany', lengths: [10, 11], groups: [3, 4, 4] },
  { iso: 'FR', dial: '33', name: 'France', lengths: [9], groups: [1, 2, 2, 2, 2] },
  { iso: 'IT', dial: '39', name: 'Italy', lengths: [9, 10], groups: [3, 3, 4] },
  { iso: 'ES', dial: '34', name: 'Spain', lengths: [9], groups: [3, 3, 3] },
  { iso: 'TR', dial: '90', name: 'Turkey', lengths: [10], groups: [3, 3, 2, 2] },
  { iso: 'ZA', dial: '27', name: 'South Africa', lengths: [9], groups: [2, 3, 4] },
];
var FALLBACK_COUNTRY = { iso: '', dial: '', name: 'Unknown', lengths: null, groups: [3, 3, 4], start: null };
var DEFAULT_COUNTRY = COUNTRIES[0]; // India (+91)

function maxNational(country) {
  return country.lengths ? Math.max.apply(null, country.lengths) : 15;
}

/** Match a full international digit string to a country by dial code.
 * The longest matching dial prefix wins. */
function detectCountry(digits) {
  var best = null;
  COUNTRIES.forEach(function (c) {
    if (digits.indexOf(c.dial) === 0 && (!best || c.dial.length > best.dial.length)) best = c;
  });
  return best || FALLBACK_COUNTRY;
}

/** Split any raw input into { country, national }, capping the national
 * part at the country's maximum length. */
function parsePhone(raw) {
  var str = String(raw || '').trim();
  var hasPlus = str.charAt(0) === '+';
  var digits = str.replace(/\D/g, '');
  if (hasPlus) {
    var c = detectCountry(digits);
    if (c === FALLBACK_COUNTRY) return { country: c, national: digits.slice(0, 15) };
    return { country: c, national: digits.slice(c.dial.length, c.dial.length + maxNational(c)) };
  }
  // No plus: a known dial code followed by more digits than a national
  // number of that country can hold means the number is international.
  var guess = detectCountry(digits);
  if (guess !== FALLBACK_COUNTRY &&
      digits.length > maxNational(guess) &&
      digits.length - guess.dial.length <= maxNational(guess)) {
    return { country: guess, national: digits.slice(guess.dial.length) };
  }
  // Otherwise the digits are a national number of the default country;
  // drop a single leading trunk 0.
  var national = digits;
  if (national.charAt(0) === '0') national = national.slice(1);
  return { country: DEFAULT_COUNTRY, national: national.slice(0, maxNational(DEFAULT_COUNTRY)) };
}

function groupDigits(digits, groups) {
  var parts = [];
  var i = 0;
  for (var g = 0; g < groups.length && i < digits.length; g++) {
    var size = g === groups.length - 1 ? digits.length - i : groups[g];
    parts.push(digits.slice(i, i + size));
    i += size;
  }
  return parts.join(' ');
}

/** Display form: "+<dial> <grouped national>". */
function formatPhone(raw) {
  var str = String(raw || '');
  if (!/\d/.test(str)) return str.trim() === '+' ? '+' : '';
  var p = parsePhone(str);
  var grouped = groupDigits(p.national, p.country.groups);
  if (p.country === FALLBACK_COUNTRY) return '+' + grouped;
  return '+' + p.country.dial + (grouped ? ' ' + grouped : '');
}

/** Canonical form for submission: "+<dial><national>", no spaces. */
function phoneE164(raw) {
  var p = parsePhone(raw);
  if (!p.national) return '';
  if (p.country === FALLBACK_COUNTRY) return '+' + p.national;
  return '+' + p.country.dial + p.national;
}

/** { ok, country, expected }: ok requires an allowed national length
 * and, where defined, the first-digit rule. */
function validatePhone(raw) {
  var p = parsePhone(raw);
  var c = p.country;
  var ok;
  if (c === FALLBACK_COUNTRY) {
    ok = p.national.length >= 7 && p.national.length <= 15;
  } else {
    ok = c.lengths.indexOf(p.national.length) !== -1;
    if (ok && c.start) ok = new RegExp('^' + c.start).test(p.national);
  }
  return { ok: ok, country: c, expected: c.lengths };
}

if (typeof module !== 'undefined' && module.exports) module.exports = { COUNTRIES, detectCountry, formatPhone, validatePhone, phoneE164 };

(function () {
  if (typeof document === 'undefined') return;
  var form = document.getElementById('applyForm');
  if (!form) return;
  var successBox = document.getElementById('applySuccess');
  var isWizard = form.classList.contains('wizard');

  function val(name) {
    var el = form.querySelector('[name="' + name + '"]');
    return el ? el.value.trim() : '';
  }

  function setError(scopeEl, msg) {
    var err = (scopeEl || form).querySelector('[data-error]');
    if (err) err.textContent = msg || '';
  }

  /* ---------------------------------------------------- phone field */
  var phoneInput = form.querySelector('[name="phone"]');
  var phoneWrap = phoneInput ? phoneInput.closest('.phone-field') : null;
  var phoneFlag = phoneWrap ? phoneWrap.querySelector('.phone-flag') : null;
  var phoneCode = phoneWrap ? phoneWrap.querySelector('.phone-code') : null;
  var phoneError = document.getElementById('phoneError');
  var lastPhoneIso = null;

  function phoneErrorText(pv) {
    var lang = document.documentElement.getAttribute('lang') === 'hi' ? 'hi' : 'en';
    var dict = window.stockedgeI18n && window.stockedgeI18n.strings;
    var tpl = (dict && dict[lang] && dict[lang]['apply.phoneInvalid']) ||
      (dict && dict.en && dict.en['apply.phoneInvalid']) ||
      'Enter a valid {country} WhatsApp number ({digits} digits).';
    var digits = pv.country.lengths ? pv.country.lengths.join(' or ') : '7 to 15';
    return tpl.replace('{country}', pv.country.name).replace('{digits}', digits);
  }

  function clearPhoneError() {
    if (phoneWrap) phoneWrap.classList.remove('invalid');
    if (phoneError) { phoneError.textContent = ''; phoneError.hidden = true; }
  }

  function showPhoneError(pv) {
    if (phoneWrap) phoneWrap.classList.add('invalid');
    if (phoneError) { phoneError.textContent = phoneErrorText(pv); phoneError.hidden = false; }
    if (phoneInput) phoneInput.focus();
  }

  /** The validatePhone result when the current value is invalid, else null. */
  function phoneProblem() {
    if (!phoneInput) return null;
    var pv = validatePhone(phoneInput.value);
    return pv.ok ? null : pv;
  }

  function syncPhoneUi() {
    if (!phoneInput) return;
    var p = parsePhone(phoneInput.value);
    if (phoneCode) phoneCode.textContent = p.country.dial ? '+' + p.country.dial : '+';
    if (phoneFlag && p.country.iso !== lastPhoneIso) {
      lastPhoneIso = p.country.iso;
      if (p.country.iso) {
        phoneFlag.src = 'https://flagcdn.com/w80/' + p.country.iso.toLowerCase() + '.png';
        phoneFlag.style.display = '';
      } else {
        phoneFlag.style.display = 'none';
      }
    }
  }

  if (phoneInput) {
    phoneInput.addEventListener('input', function () {
      var formatted = formatPhone(phoneInput.value);
      if (formatted !== phoneInput.value) {
        phoneInput.value = formatted;
        try { phoneInput.setSelectionRange(formatted.length, formatted.length); } catch (e) { /* caret stays at end */ }
      }
      syncPhoneUi();
      clearPhoneError();
    });
    syncPhoneUi();
  }

  function validatePersonal() {
    if (val('fullName').length < 2) return 'Please enter your full name.';
    var pp = phoneProblem();
    if (pp) return phoneErrorText(pp);
    var email = val('email');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return 'Please enter a valid email address, or leave it blank.';
    }
    return '';
  }

  function validateProfile() {
    if (!val('investmentAmount')) return 'Please select your planned investment amount.';
    return '';
  }

  /* ------------------------------------------------------------ wizard */
  var currentStep = 1;
  var steps = form.querySelectorAll('.wizard-step');
  var dots = form.querySelectorAll('.step-dot');

  function showStep(n) {
    currentStep = n;
    steps.forEach(function (s) {
      s.classList.toggle('active', Number(s.getAttribute('data-step')) === n);
    });
    dots.forEach(function (d) {
      var dn = Number(d.getAttribute('data-dot'));
      d.classList.toggle('active', dn === n);
      d.classList.toggle('done', dn < n);
    });
    if (n === 3) fillReview();
    window.scrollTo({ top: form.offsetTop - 90, behavior: 'smooth' });
  }

  function fillReview() {
    var rows = [
      ['Full name', val('fullName')],
      ['WhatsApp number', formatPhone(val('phone'))],
      ['Email', val('email') || '-'],
      ['City', val('city') || '-'],
      ['Investment amount', val('investmentAmount')],
      ['Experience', val('experience') || '-'],
      ['Interested in', val('interest') || '-'],
    ];
    var list = document.getElementById('reviewList');
    if (list) {
      list.innerHTML = rows.map(function (r) {
        return '<div><dt></dt><dd></dd></div>';
      }).join('');
      var divs = list.querySelectorAll('div');
      rows.forEach(function (r, i) {
        divs[i].querySelector('dt').textContent = r[0];
        divs[i].querySelector('dd').textContent = r[1];
      });
    }
  }

  if (isWizard) {
    form.querySelectorAll('[data-next]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var section = btn.closest('.wizard-step');
        var err = currentStep === 1 ? validatePersonal() : validateProfile();
        if (err) {
          var pp = currentStep === 1 ? phoneProblem() : null;
          if (pp) { showPhoneError(pp); setError(section, ''); }
          else setError(section, err);
          return;
        }
        setError(section, '');
        showStep(currentStep + 1);
      });
    });
    form.querySelectorAll('[data-back]').forEach(function (btn) {
      btn.addEventListener('click', function () { showStep(currentStep - 1); });
    });
  }

  /* ------------------------------------------------------------ submit */
  var ICONS = {
    whatsapp: '💬',
    telegram: '✈️',
    call: '📞',
    phone: '📞',
    email: '✉️',
    other: '🔗',
  };

  function showSuccess(data) {
    form.hidden = true;
    successBox.hidden = false;
    if (data.contact && data.contact.methods && data.contact.methods.length) {
      var wrap = document.getElementById('contactNow');
      var btns = document.getElementById('contactBtns');
      wrap.hidden = false;
      btns.innerHTML = '';
      data.contact.methods.forEach(function (m) {
        var a = document.createElement('a');
        a.className = 'contact-btn ' + m.type;
        a.href = m.url;
        if (m.type === 'whatsapp' || m.type === 'telegram' || m.type === 'other') {
          a.target = '_blank';
          a.rel = 'noopener';
        }
        a.textContent = (ICONS[m.type] || '') + ' ' + m.label;
        btns.appendChild(a);
      });
    }
    successBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var section = isWizard ? form.querySelector('.wizard-step.active') : form;
    var personalErr = validatePersonal();
    var err = personalErr || validateProfile();
    if (err) {
      if (isWizard) {
        // Jump back to the step that has the problem.
        showStep(personalErr ? 1 : 2);
        section = form.querySelector('.wizard-step.active');
      }
      var pp = phoneProblem();
      if (pp) { showPhoneError(pp); setError(section, ''); }
      else setError(section, err);
      return;
    }
    clearPhoneError();
    setError(section, '');
    var submitBtn = form.querySelector('[data-submit]');
    submitBtn.disabled = true;
    var originalText = submitBtn.textContent;
    submitBtn.textContent = 'Submitting…';

    var payload = {
      fullName: val('fullName'),
      phone: phoneE164(val('phone')),
      email: val('email'),
      city: val('city'),
      investmentAmount: val('investmentAmount'),
      experience: val('experience'),
      interest: val('interest'),
      message: val('message'),
    };

    fetch('/api/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
      .then(function (r) { return r.json().then(function (j) { return { status: r.status, body: j }; }); })
      .then(function (out) {
        if (out.status === 200 && out.body.ok) {
          showSuccess(out.body);
        } else {
          setError(section, out.body.error || 'Something went wrong. Please try again.');
          submitBtn.disabled = false;
          submitBtn.textContent = originalText;
        }
      })
      .catch(function () {
        setError(section, 'Network error. Please check your connection and try again.');
        submitBtn.disabled = false;
        submitBtn.textContent = originalText;
      });
  });
})();
