'use strict';
(function () {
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

  function validatePersonal() {
    if (val('fullName').length < 2) return 'Please enter your full name.';
    var phone = val('phone').replace(/[\s\-()]/g, '');
    if (!/^(\+?91|0)?[6-9]\d{9}$/.test(phone) && !/^\+\d{10,15}$/.test(phone)) {
      return 'Please enter a valid WhatsApp number, e.g. 9876543210.';
    }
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
      ['WhatsApp number', val('phone')],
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
        if (err) { setError(section, err); return; }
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
      var nameEl = document.getElementById('contactNowName');
      var btns = document.getElementById('contactBtns');
      wrap.hidden = false;
      nameEl.textContent = 'Your representative: ' + data.contact.name;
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
    var err = validatePersonal() || validateProfile();
    if (err) {
      if (isWizard) {
        // Jump back to the step that has the problem.
        showStep(validatePersonal() ? 1 : 2);
        setError(form.querySelector('.wizard-step.active'), err);
      } else {
        setError(form, err);
      }
      return;
    }
    setError(section, '');
    var submitBtn = form.querySelector('[data-submit]');
    submitBtn.disabled = true;
    var originalText = submitBtn.textContent;
    submitBtn.textContent = 'Submitting…';

    var payload = {
      fullName: val('fullName'),
      phone: val('phone'),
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
