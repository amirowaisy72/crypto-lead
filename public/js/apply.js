'use strict';

/* ------------------------------------------------------ phone numbers */
/* Self-contained, country-aware handling for the WhatsApp field. The
 * editable input shows ONLY the grouped national number; the flag and
 * dial code live in a fixed chip beside it, so the dial code can never
 * appear twice. Typing or pasting a full international number (with a
 * dial code, with or without "+") is normalised: the country is
 * detected, the dial code and any trunk 0 are stripped, and the national
 * part is capped at the country's maximum length. The pure functions
 * are exported at the bottom of this block for Node tests. */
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

/** Display form: "+<dial> <grouped national>" (used in the review step). */
function formatPhone(raw) {
  var str = String(raw || '');
  if (!/\d/.test(str)) return str.trim() === '+' ? '+' : '';
  var p = parsePhone(str);
  var grouped = groupDigits(p.national, p.country.groups);
  if (p.country === FALLBACK_COUNTRY) return '+' + grouped;
  return '+' + p.country.dial + (grouped ? ' ' + grouped : '');
}

/** Input display form: the grouped national number only, no dial code.
 * The dial code is shown by the fixed chip next to the input. */
function formatNational(raw) {
  var str = String(raw || '');
  if (!/\d/.test(str)) return '';
  var p = parsePhone(str);
  return groupDigits(p.national, p.country.groups);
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

if (typeof module !== 'undefined' && module.exports) module.exports = { COUNTRIES, detectCountry, parsePhone, formatPhone, formatNational, validatePhone, phoneE164 };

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

  function dictText(key, fallback) {
    var lang = document.documentElement.getAttribute('lang') === 'hi' ? 'hi' : 'en';
    var dict = window.stockedgeI18n && window.stockedgeI18n.strings;
    return (dict && dict[lang] && dict[lang][key]) ||
      (dict && dict.en && dict.en[key]) || fallback;
  }

  function phoneErrorText(pv) {
    var tpl = dictText('apply.phoneInvalid', 'Enter a valid {country} WhatsApp number ({digits} digits).');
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

  /* The country is chosen by the user from the picker beside the field
   * (India by default) and NEVER changes while typing. An earlier
   * version guessed the country from the typed digits, which flipped
   * the flag to Spain for Indian numbers starting with 34 and confused
   * everyone. Only a pasted full international number (with a "+" or
   * clearly longer than a national number) may switch the picker. */
  var phoneCountry = DEFAULT_COUNTRY;
  var phonePicker = phoneWrap ? phoneWrap.querySelector('.phone-picker') : null;
  var phoneMenu = phoneWrap ? phoneWrap.querySelector('.phone-menu') : null;

  var PHONE_SAMPLES = {
    IN: '98123 45678', PK: '316 0606651', BD: '1712 345678', NP: '981 2345678',
    LK: '77 123 4567', AE: '50 123 4567', SA: '50 123 4567', QA: '5511 2233',
    KW: '9911 2233', OM: '9911 2233', BH: '3311 2233', US: '212 555 0147',
    GB: '7123 456 789', AU: '4 1234 5678', SG: '8123 4567', MY: '12 3456 7890',
    ID: '812 3456 7890', PH: '912 345 6789', DE: '151 2345 6789', FR: '6 12 34 56 78',
    IT: '312 345 6789', ES: '612 345 678', TR: '532 123 45 67', ZA: '82 123 4567'
  };

  /** The field's national digits under the SELECTED country: digits
   * only, one trunk 0 dropped, capped at the country's maximum. */
  function readPhoneField() {
    var digits = String(phoneInput.value || '').replace(/\D/g, '');
    if (digits.charAt(0) === '0') digits = digits.slice(1);
    return { country: phoneCountry, national: digits.slice(0, maxNational(phoneCountry)) };
  }

  /** The field's value as a full international string, for validation,
   * the review step and submission. */
  function fullPhoneValue() {
    var f = readPhoneField();
    return f.national ? '+' + f.country.dial + f.national : '';
  }

  /** The validatePhone result when the current value is invalid, else null. */
  function phoneProblem() {
    if (!phoneInput) return null;
    var pv = validatePhone(fullPhoneValue());
    return pv.ok ? null : pv;
  }

  function syncPhoneUi() {
    if (!phoneInput) return;
    if (phoneCode) phoneCode.textContent = '+' + phoneCountry.dial;
    if (phoneFlag) {
      phoneFlag.src = 'https://flagcdn.com/w80/' + phoneCountry.iso.toLowerCase() + '.png';
      phoneFlag.style.display = '';
    }
    var sample = PHONE_SAMPLES[phoneCountry.iso];
    if (sample) phoneInput.placeholder = sample;
  }

  function setPhoneCountry(country) {
    phoneCountry = country;
    syncPhoneUi();
    var f = readPhoneField();
    phoneInput.value = groupDigits(f.national, country.groups);
  }

  function closePhoneMenu() {
    if (phoneMenu) phoneMenu.hidden = true;
    if (phonePicker) phonePicker.setAttribute('aria-expanded', 'false');
  }

  function buildPhoneMenu() {
    if (!phoneMenu) return;
    phoneMenu.innerHTML = '';
    COUNTRIES.forEach(function (c) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'phone-menu-item';
      b.setAttribute('role', 'option');
      var img = document.createElement('img');
      img.src = 'https://flagcdn.com/w80/' + c.iso.toLowerCase() + '.png';
      img.alt = '';
      img.width = 22;
      img.loading = 'lazy';
      var nm = document.createElement('span');
      nm.className = 'pm-name';
      nm.textContent = c.name;
      var dl = document.createElement('span');
      dl.className = 'pm-dial';
      dl.textContent = '+' + c.dial;
      b.appendChild(img);
      b.appendChild(nm);
      b.appendChild(dl);
      b.addEventListener('click', function () {
        setPhoneCountry(c);
        closePhoneMenu();
        phoneInput.focus();
      });
      phoneMenu.appendChild(b);
    });
  }

  if (phoneInput) {
    buildPhoneMenu();
    if (phonePicker) {
      phonePicker.addEventListener('click', function (e) {
        e.stopPropagation();
        if (!phoneMenu) return;
        if (phoneMenu.hidden) {
          phoneMenu.hidden = false;
          phonePicker.setAttribute('aria-expanded', 'true');
        } else {
          closePhoneMenu();
        }
      });
    }
    document.addEventListener('click', function (e) {
      if (phoneWrap && !phoneWrap.contains(e.target)) closePhoneMenu();
    });
    phoneInput.addEventListener('input', function () {
      var rawStr = String(phoneInput.value || '');
      var rawDigits = rawStr.replace(/\D/g, '');
      var hadPlus = rawStr.trim().charAt(0) === '+';
      var national;
      if (hadPlus || rawDigits.length > maxNational(phoneCountry)) {
        var p = parsePhone(rawStr);
        if (p.country !== FALLBACK_COUNTRY) {
          phoneCountry = p.country;
          national = p.national;
          syncPhoneUi();
        } else {
          national = rawDigits.slice(0, maxNational(phoneCountry));
        }
      } else {
        national = rawDigits;
        if (national.charAt(0) === '0') national = national.slice(1);
        national = national.slice(0, maxNational(phoneCountry));
      }
      var formatted = groupDigits(national, phoneCountry.groups);
      if (formatted !== phoneInput.value) {
        phoneInput.value = formatted;
        try { phoneInput.setSelectionRange(formatted.length, formatted.length); } catch (e) { /* caret stays at end */ }
      }
      clearPhoneError();
    });
    syncPhoneUi();
  }

  /* --------------------------------------------------------- age field */
  var ageInput = form.querySelector('[name="age"]');
  var ageError = document.getElementById('ageError');

  function ageProblem() {
    if (!ageInput) return false;
    var n = Number(ageInput.value);
    return !(Number.isInteger(n) && n >= 10 && n <= 100);
  }

  function clearAgeError() {
    if (ageError) { ageError.textContent = ''; ageError.hidden = true; }
  }

  function showAgeError() {
    if (ageError) {
      ageError.textContent = dictText('apply.ageInvalid', 'Enter your age (10 to 100).');
      ageError.hidden = false;
    }
    if (ageInput) ageInput.focus();
  }

  if (ageInput) ageInput.addEventListener('input', clearAgeError);

  /* ---------------------------------------------- holdings (step 2) */
  var holdsSelect = form.querySelector('[name="holdsStocks"]');
  var holdsFields = document.getElementById('holdsFields');

  function syncHoldsFields() {
    if (!holdsFields || !holdsSelect) return;
    holdsFields.hidden = holdsSelect.value !== 'yes';
  }

  if (holdsSelect) {
    holdsSelect.addEventListener('change', syncHoldsFields);
    syncHoldsFields();
  }

  function validatePersonal() {
    if (val('fullName').length < 2) return 'Please enter your full name.';
    var pp = phoneProblem();
    if (pp) return phoneErrorText(pp);
    var email = val('email');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return 'Please enter a valid email address, or leave it blank.';
    }
    if (ageProblem()) return dictText('apply.ageInvalid', 'Enter your age (10 to 100).');
    return '';
  }

  function validateProfile() {
    if (!val('holdsStocks')) return 'Please tell us whether you hold any stocks right now.';
    if (val('holdsStocks') === 'yes') {
      if (val('heldStocks').length < 2) return 'Please name the stock or stocks you hold.';
      if (!val('holdingAmount')) return 'Please select the approx. total value of your holdings.';
    }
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
    var holdsText = '-';
    var holdsSel = form.querySelector('[name="holdsStocks"]');
    if (holdsSel && holdsSel.value) {
      var opt = holdsSel.options[holdsSel.selectedIndex];
      holdsText = opt ? opt.textContent : holdsSel.value;
    }
    var rows = [
      ['Full name', val('fullName')],
      ['WhatsApp number', formatPhone(fullPhoneValue())],
      ['Email', val('email') || '-'],
      ['City', val('city') || '-'],
      ['Age', val('age') || '-'],
      ['Experience', val('experience') || '-'],
      ['Holds stocks', holdsText],
    ];
    if (val('holdsStocks') === 'yes') {
      rows.push(['Stocks held', val('heldStocks')]);
      rows.push(['Holding value', val('holdingAmount')]);
    }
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
          else if (currentStep === 1 && ageProblem()) { showAgeError(); setError(section, ''); }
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
    var joined = false;
    if (data.community && data.community.link) {
      var joinBox = document.getElementById('joinCommunity');
      var joinBtn = document.getElementById('joinCommunityBtn');
      if (joinBox && joinBtn) {
        joinBtn.href = data.community.link;
        joinBox.hidden = false;
        joined = true;
      }
    }
    if (data.contact && data.contact.methods && data.contact.methods.length) {
      var divider = document.getElementById('contactDivider');
      if (divider && joined) divider.hidden = false;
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
      else if (ageProblem()) { showAgeError(); setError(section, ''); }
      else setError(section, err);
      return;
    }
    clearPhoneError();
    clearAgeError();
    setError(section, '');
    var submitBtn = form.querySelector('[data-submit]');
    submitBtn.disabled = true;
    var originalText = submitBtn.textContent;
    submitBtn.textContent = 'Submitting…';

    var payload = {
      fullName: val('fullName'),
      phone: phoneE164(fullPhoneValue()),
      email: val('email'),
      city: val('city'),
      age: Number(val('age')),
      experience: val('experience'),
      holdsStocks: val('holdsStocks'),
      heldStocks: val('holdsStocks') === 'yes' ? val('heldStocks') : '',
      holdingAmount: val('holdsStocks') === 'yes' ? val('holdingAmount') : '',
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
