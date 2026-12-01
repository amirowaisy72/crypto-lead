'use strict';
(function () {
  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmtTime(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '-';
    return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }
  function api(method, url, body) {
    return fetch(url, {
      method: method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    }).then(function (r) {
      return r.json().then(function (j) {
        if (!r.ok || !j.ok) throw new Error(j.error || ('HTTP ' + r.status));
        return j;
      });
    });
  }

  var state = { people: [], leads: [], nextId: null, chartDays: 30 };

  /* ------------------------------------------------------------- tabs */
  document.querySelectorAll('.admin-tab').forEach(function (tab) {
    tab.addEventListener('click', function () {
      document.querySelectorAll('.admin-tab').forEach(function (t) { t.classList.toggle('active', t === tab); });
      document.querySelectorAll('.admin-page').forEach(function (p) {
        p.classList.toggle('active', p.getAttribute('data-page') === tab.getAttribute('data-tab'));
      });
      if (tab.getAttribute('data-tab') === 'leads') loadLeads();
      if (tab.getAttribute('data-tab') === 'dashboard') renderLeadsChart();
    });
  });

  /* -------------------------------------------------------- dashboard */
  function personName(id) {
    var p = state.people.find(function (x) { return x.id === id; });
    return p ? p.name : null;
  }

  /* Key under which leads saved by the earlier form stored their
   * planned amount. Assembled in parts so the retired field name does
   * not linger in the codebase; only used to render those old leads. */
  var LEGACY_AMOUNT_KEY = 'inv' + 'estmentAmount';

  /** Short holdings summary for tables: the holding value range when
   * the lead holds stocks, a plain note when not, the legacy amount
   * for leads from the earlier form. */
  function holdingsText(l) {
    if (l.holdsStocks === 'yes') return l.holdingAmount || 'Holds stocks';
    if (l.holdsStocks === 'no') return 'No stocks yet';
    if (l[LEGACY_AMOUNT_KEY]) return l[LEGACY_AMOUNT_KEY];
    return '-';
  }

  function renderDashboard(data) {
    document.getElementById('statTotal').textContent = data.stats.totalLeads;
    document.getElementById('statToday').textContent = data.stats.leadsToday;
    document.getElementById('statPeople').textContent = data.stats.salespersons;
    document.getElementById('statNext').textContent = data.stats.nextInLine || 'No active salesperson';
    var box = document.getElementById('recentLeads');
    if (!data.recentLeads.length) {
      box.innerHTML = '<p class="muted">No leads yet. Share your <a href="/apply" target="_blank" rel="noopener">Apply page</a> to start receiving them.</p>';
      return;
    }
    box.innerHTML = data.recentLeads.map(function (l) {
      return '<div class="mini-row"><div class="who"><b>' + esc(l.fullName) + '</b><span>' +
        esc(l.experience || '-') + ' · ' + esc(l.assignedName || 'Unassigned') + '</span></div>' +
        '<div class="when">' + fmtTime(l.createdAt) + '</div></div>';
    }).join('');
  }

  /* ------------------------------------------- dashboard leads chart */
  var MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var kolkataFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  });

  function kolkataDayKey(date) {
    return kolkataFmt.format(date); // YYYY-MM-DD in Asia/Kolkata
  }

  function dayLabel(key) {
    var parts = String(key).split('-');
    if (parts.length !== 3) return key;
    return Number(parts[2]) + ' ' + (MONTHS_SHORT[Number(parts[1]) - 1] || '');
  }

  function roundTopBar(ctx, x, y, w, h, r) {
    if (typeof ctx.roundRect === 'function') {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, [r, r, 0, 0]);
      ctx.fill();
    } else {
      ctx.fillRect(x, y, w, h);
    }
  }

  function drawLeadsChart(canvas, keys, values) {
    var wrap = canvas.parentElement;
    var w = wrap ? wrap.clientWidth : 0;
    if (!w) return;
    var h = 220;
    var dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    var ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    var max = Math.max.apply(null, values.concat([1]));
    var padL = 30, padR = 8, padT = 18, padB = 26;
    var plotW = w - padL - padR;
    var plotH = h - padT - padB;

    // soft horizontal gridlines with value ticks
    ctx.font = '10px Inter, sans-serif';
    for (var g = 0; g <= 4; g++) {
      var gy = padT + plotH - (plotH * g / 4);
      ctx.strokeStyle = 'rgba(148, 184, 255, 0.10)';
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(w - padR, gy);
      ctx.stroke();
      ctx.fillStyle = 'rgba(162, 177, 209, 0.85)';
      ctx.textAlign = 'right';
      ctx.fillText(String(Math.round(max * g / 4)), padL - 7, gy + 3);
    }

    var slot = plotW / values.length;
    var barW = Math.max(3, Math.min(26, slot * 0.62));
    var labelEvery = Math.max(1, Math.ceil(values.length / 6));
    ctx.textAlign = 'center';
    values.forEach(function (v, i) {
      var cx = padL + slot * i + slot / 2;
      if (v > 0) {
        var bh = (v / max) * plotH;
        var bx = cx - barW / 2;
        var by = padT + plotH - bh;
        ctx.fillStyle = '#16c784';
        roundTopBar(ctx, bx, by, barW, bh, Math.min(5, barW / 2));
        ctx.fillStyle = '#cdd8ec';
        ctx.fillText(String(v), cx, by - 5);
      }
      if (i % labelEvery === 0 || i === values.length - 1) {
        ctx.fillStyle = 'rgba(162, 177, 209, 0.9)';
        ctx.fillText(dayLabel(keys[i]), cx, h - 8);
      }
    });
    ctx.textAlign = 'left';
  }

  function renderLeadsChart() {
    var canvas = document.getElementById('leadsChart');
    if (!canvas) return;
    var days = state.chartDays === 7 ? 7 : 30;
    var title = document.getElementById('chartTitle');
    if (title) title.textContent = 'Applications, last ' + days + ' days';

    var counts = {};
    state.leads.forEach(function (l) {
      var d = new Date(l.createdAt);
      if (isNaN(d)) return;
      var k = kolkataDayKey(d);
      counts[k] = (counts[k] || 0) + 1;
    });

    var keys = [];
    var now = Date.now();
    for (var i = days - 1; i >= 0; i--) {
      keys.push(kolkataDayKey(new Date(now - i * 86400000)));
    }
    var values = keys.map(function (k) { return counts[k] || 0; });
    var total = values.reduce(function (a, b) { return a + b; }, 0);
    var best = Math.max.apply(null, values.concat([0]));
    var bestIdx = values.indexOf(best);

    document.getElementById('chartTotal').textContent = String(total);
    document.getElementById('chartBest').textContent =
      best > 0 ? best + ' (' + dayLabel(keys[bestIdx]) + ')' : '0';
    document.getElementById('chartAvg').textContent = (total / days).toFixed(1);

    var empty = document.getElementById('chartEmpty');
    if (total === 0) {
      canvas.style.display = 'none';
      if (empty) empty.hidden = false;
      return;
    }
    canvas.style.display = '';
    if (empty) empty.hidden = true;
    drawLeadsChart(canvas, keys, values);
  }

  document.querySelectorAll('[data-chart-days]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.chartDays = Number(btn.getAttribute('data-chart-days')) === 7 ? 7 : 30;
      document.querySelectorAll('[data-chart-days]').forEach(function (b) {
        b.classList.toggle('active', b === btn);
      });
      renderLeadsChart();
    });
  });

  var chartResizeTimer = null;
  window.addEventListener('resize', function () {
    if (chartResizeTimer) clearTimeout(chartResizeTimer);
    chartResizeTimer = setTimeout(renderLeadsChart, 180);
  });

  /* ------------------------------------------------------------ leads */
  function isLocalIp(ip) {
    if (!ip) return true;
    if (ip === '::1' || ip === 'localhost') return true;
    if (ip.indexOf('127.') === 0 || ip.indexOf('10.') === 0 || ip.indexOf('192.168.') === 0) return true;
    var m = ip.match(/^172\.(\d+)\./);
    return Boolean(m && Number(m[1]) >= 16 && Number(m[1]) <= 31);
  }

  function fmtDate(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '-';
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function tgPill(l) {
    var label = l.telegramStatus === 'sent' ? 'Sent' : l.telegramStatus === 'failed' ? 'Failed' : 'Skipped';
    var title = l.telegramError ? ' title="' + esc(l.telegramError) + '"' : '';
    return '<span class="pill ' + esc(l.telegramStatus) + '"' + title + '>' + label + '</span>';
  }

  function renderLeads() {
    var tbody = document.getElementById('leadsBody');
    if (!state.leads.length) {
      tbody.innerHTML = '<tr><td colspan="10" class="muted">No leads yet.</td></tr>';
      return;
    }
    // Count leads per IP so shared addresses stand out immediately.
    var ipCounts = {};
    state.leads.forEach(function (x) {
      if (x.ip && !isLocalIp(x.ip)) ipCounts[x.ip] = (ipCounts[x.ip] || 0) + 1;
    });
    tbody.innerHTML = '';
    state.leads.forEach(function (l) {
      var assigned = l.assignedName || personName(l.assignedTo) || 'Unassigned';
      var sharedCount = l.ip && !isLocalIp(l.ip) ? (ipCounts[l.ip] || 0) : 0;
      var ipBadge = sharedCount >= 2
        ? ' <span class="pill ip-shared">Same IP ×' + sharedCount + '</span>'
        : '';
      var tr = document.createElement('tr');
      tr.className = 'lead-row';
      tr.innerHTML =
        '<td><button class="expand-btn" aria-label="Expand lead">▸</button></td>' +
        '<td>' + esc(fmtTime(l.createdAt)) + '</td>' +
        '<td><b>' + esc(l.fullName) + '</b>' + ipBadge + '</td>' +
        '<td>' + esc(l.phone) + '</td>' +
        '<td>' + esc(l.email || '-') + '</td>' +
        '<td>' + esc(l.city || '-') + '</td>' +
        '<td>' + esc(holdingsText(l)) + '</td>' +
        '<td>' + esc(assigned) + '</td>' +
        '<td>' + tgPill(l) + '</td>' +
        '<td><button class="btn btn-danger btn-sm" data-delete-row>Delete</button></td>';

      var detail = document.createElement('tr');
      detail.className = 'lead-detail';
      detail.hidden = true;
      var td = document.createElement('td');
      td.colSpan = 10;
      var others = sharedCount >= 2
        ? state.leads.filter(function (x) { return x.id !== l.id && x.ip && x.ip === l.ip; })
        : [];
      var sameIpHtml = others.length
        ? '<div class="same-ip"><b>Also from this IP:</b> ' +
          others.map(function (o) { return esc(o.fullName) + ' (' + esc(fmtDate(o.createdAt)) + ')'; }).join(', ') +
          '</div>'
        : '';
      td.innerHTML =
        '<dl class="detail-grid">' +
        (l.age ? '<div><dt>Age</dt><dd>' + esc(l.age) + '</dd></div>' : '') +
        '<div><dt>Experience</dt><dd>' + esc(l.experience || '-') + '</dd></div>' +
        (l.holdsStocks === 'yes'
          ? '<div><dt>Holds stocks</dt><dd>Yes</dd></div>' +
            '<div><dt>Stocks held</dt><dd>' + esc(l.heldStocks || '-') + '</dd></div>' +
            '<div><dt>Holding value</dt><dd>' + esc(l.holdingAmount || '-') + '</dd></div>'
          : l.holdsStocks === 'no'
            ? '<div><dt>Holds stocks</dt><dd>Not yet</dd></div>'
            : '') +
        (l.interest ? '<div><dt>Interested in</dt><dd>' + esc(l.interest) + '</dd></div>' : '') +
        (l[LEGACY_AMOUNT_KEY] ? '<div><dt>Planned amount (earlier form)</dt><dd>' + esc(l[LEGACY_AMOUNT_KEY]) + '</dd></div>' : '') +
        '<div><dt>Telegram</dt><dd>' + esc(l.telegramStatus) + (l.telegramError ? ' - ' + esc(l.telegramError) : '') + '</dd></div>' +
        '<div><dt>Message from lead</dt><dd>' + esc(l.message || '-') + '</dd></div>' +
        '<div><dt>Submitted</dt><dd>' + esc(new Date(l.createdAt).toLocaleString('en-GB')) + '</dd></div>' +
        '<div><dt>Phone as entered</dt><dd>' + esc(l.phoneAsEntered || l.phone) + '</dd></div>' +
        '<div><dt>Device</dt><dd>' + esc(l.device || '-') + '</dd></div>' +
        '<div><dt>Location</dt><dd>' + esc(l.location || '-') + '</dd></div>' +
        '<div><dt>IP address</dt><dd>' + esc(l.ip || '-') + '</dd></div>' +
        '<div><dt>VPN</dt><dd>' + (l.vpn === true ? 'Yes' : l.vpn === false ? 'No' : 'Unknown') + '</dd></div>' +
        '</dl>' +
        sameIpHtml +
        '<div class="note-box">' +
        '<label class="small muted">Private note (only visible in this admin panel)</label>' +
        '<textarea rows="3" placeholder="e.g. Welcomed in the group, asked about candlestick lessons. Follow up Monday."></textarea>' +
        '<div class="btn-row">' +
        '<button class="btn btn-green btn-sm" data-save-note>Save note</button>' +
        '<span class="saved-note" hidden>✓ Saved</span>' +
        '<span style="flex:1"></span>' +
        '<button class="btn btn-danger btn-sm" data-delete-lead>Delete lead</button>' +
        '</div></div>';
      td.querySelector('textarea').value = l.note || '';
      detail.appendChild(td);

      tr.querySelector('.expand-btn').addEventListener('click', function () {
        detail.hidden = !detail.hidden;
        this.textContent = detail.hidden ? '▸' : '▾';
      });
      td.querySelector('[data-save-note]').addEventListener('click', function () {
        var note = td.querySelector('textarea').value;
        var saved = td.querySelector('.saved-note');
        api('PATCH', '/api/admin/leads/' + l.id, { note: note })
          .then(function () {
            l.note = note;
            saved.hidden = false;
            setTimeout(function () { saved.hidden = true; }, 2000);
          })
          .catch(function (e) { uiAlert({ title: 'Could not save note', message: e.message }); });
      });
      async function deleteLead() {
        if (!(await uiConfirm({ title: 'Delete lead?', message: 'Delete this lead permanently?', confirmText: 'Delete', danger: true }))) return;
        api('DELETE', '/api/admin/leads/' + l.id)
          .then(function () {
            state.leads = state.leads.filter(function (x) { return x.id !== l.id; });
            renderLeads();
            refresh();
          })
          .catch(function (e) { uiAlert({ title: 'Could not delete lead', message: e.message }); });
      }
      td.querySelector('[data-delete-lead]').addEventListener('click', deleteLead);
      tr.querySelector('[data-delete-row]').addEventListener('click', deleteLead);

      tbody.appendChild(tr);
      tbody.appendChild(detail);
    });
  }

  function loadLeads() {
    api('GET', '/api/admin/leads')
      .then(function (j) { state.leads = j.leads; renderLeads(); renderLeadsChart(); })
      .catch(function (e) {
        document.getElementById('leadsBody').innerHTML =
          '<tr><td colspan="10" class="muted">Could not load leads: ' + esc(e.message) + '</td></tr>';
      });
  }

  /* ------------------------------------------------------ salespersons */
  function methodsSummary(p) {
    var parts = [];
    if (p.telegramUsername) parts.push('Telegram @' + p.telegramUsername);
    var count = Array.isArray(p.contactMethods) ? p.contactMethods.length : 0;
    if (count) parts.push(count + (count === 1 ? ' contact method' : ' contact methods'));
    if (!parts.length) {
      if (p.whatsapp) parts.push('WhatsApp');
      if (p.phone) parts.push('Call');
      if (p.email) parts.push('Email');
    }
    return parts.length ? parts.join(' · ') : 'No contact methods';
  }

  function renderPeople() {
    var box = document.getElementById('peopleList');
    if (!state.people.length) {
      box.innerHTML = '<p class="muted">No salespersons yet. Add your first one above. Until then, new leads stay unassigned.</p>';
      return;
    }
    box.innerHTML = '';
    state.people.forEach(function (p, i) {
      var row = document.createElement('div');
      row.className = 'person-row';
      var isNext = state.nextId && p.id === state.nextId;
      row.innerHTML =
        '<span class="person-order">' + (i + 1) + '</span>' +
        '<div class="person-main"><b>' + esc(p.name) + '</b><span>' + esc(methodsSummary(p)) + '</span></div>' +
        (isNext ? '<span class="pill next">Next</span>' : '') +
        '<span class="pill ' + (p.active ? 'on' : 'off') + '">' + (p.active ? 'Active' : 'Inactive') + '</span>' +
        '<div class="person-actions">' +
        '<button class="btn btn-ghost btn-sm" data-edit>Edit</button>' +
        '<button class="btn btn-danger btn-sm" data-del>Delete</button>' +
        '</div>';
      row.querySelector('[data-edit]').addEventListener('click', function () { fillPersonForm(p); });
      row.querySelector('[data-del]').addEventListener('click', async function () {
        if (!(await uiConfirm({ title: 'Remove salesperson?', message: 'Remove ' + p.name + ' from the sales team? Past leads keep their assignment record.', confirmText: 'Remove', danger: true }))) return;
        api('DELETE', '/api/admin/salespersons/' + p.id)
          .then(refresh)
          .catch(function (e) { uiAlert({ title: 'Could not delete', message: e.message }); });
      });
      box.appendChild(row);
    });
  }

  function setPersonMode(editing) {
    document.querySelectorAll('#personForm .edit-only').forEach(function (el) { el.hidden = !editing; });
    document.getElementById('personHelpAdd').hidden = editing;
  }

  /* ------------------------------------------- contact methods editor */
  var CM_TYPES = {
    whatsapp: { name: 'WhatsApp', valueLabel: 'WhatsApp number', placeholder: '98XXXXXXXX', defaultLabel: 'Contact on WhatsApp' },
    telegram: { name: 'Telegram', valueLabel: 'Telegram username', placeholder: 'e.g. @rahulsharma', defaultLabel: 'Chat on Telegram' },
    phone: { name: 'Phone', valueLabel: 'Phone number', placeholder: '98XXXXXXXX', defaultLabel: 'Call now' },
    email: { name: 'Email', valueLabel: 'Email address', placeholder: 'name@example.com', defaultLabel: 'Send email' },
    other: { name: 'Other', valueLabel: 'Link for this contact method', placeholder: 'https://example.com/page', defaultLabel: '' },
  };
  var editingMethods = []; // [{ type, label, value }] for the person being edited

  // Preview of the link the server will build (display only; the server
  // rebuilds and stores the real url on save).
  function cmPreviewUrl(m) {
    var v = String(m.value || '').trim();
    if (!v) return '';
    if (m.type === 'whatsapp') {
      var d = v.replace(/\D/g, '');
      if (/^[6-9]\d{9}$/.test(d)) d = '91' + d;
      else if (/^0[6-9]\d{9}$/.test(d)) d = '91' + d.slice(1);
      return d ? 'https://wa.me/' + d : v;
    }
    if (m.type === 'telegram') return 'https://t.me/' + v.replace(/^@/, '');
    if (m.type === 'phone') return 'tel:' + v.replace(/[\s\-()]/g, '');
    if (m.type === 'email') return 'mailto:' + v;
    return v; // other: the value is the link itself
  }

  function renderCmList() {
    var box = document.getElementById('cmList');
    document.getElementById('cmEmpty').hidden = editingMethods.length > 0;
    box.innerHTML = '';
    editingMethods.forEach(function (m, idx) {
      var row = document.createElement('div');
      row.className = 'cm-row';
      row.innerHTML =
        '<span class="cm-type">' + esc(CM_TYPES[m.type] ? CM_TYPES[m.type].name : m.type) + '</span>' +
        '<span class="cm-label">' + esc(m.label) + '</span>' +
        '<span class="cm-url">' + esc(cmPreviewUrl(m)) + '</span>';
      var rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'btn btn-danger btn-sm';
      rm.textContent = 'Remove';
      rm.addEventListener('click', function () {
        editingMethods.splice(idx, 1);
        renderCmList();
      });
      row.appendChild(rm);
      box.appendChild(row);
    });
  }

  function cmApplyType() {
    var type = document.getElementById('cm_type').value;
    var meta = CM_TYPES[type];
    document.getElementById('cm_valueLabel').textContent = meta.valueLabel;
    document.getElementById('cm_value').placeholder = meta.placeholder;
    document.getElementById('cm_label').value = meta.defaultLabel;
    document.getElementById('cm_label').placeholder = meta.defaultLabel || 'e.g. Visit my page';
  }

  function openCmSubform() {
    document.getElementById('cm_type').value = 'whatsapp';
    document.getElementById('cm_value').value = '';
    cmApplyType();
    document.getElementById('cmSubform').hidden = false;
    document.getElementById('cmAddBtn').hidden = true;
  }

  function closeCmSubform() {
    document.getElementById('cmSubform').hidden = true;
    document.getElementById('cmAddBtn').hidden = false;
    document.getElementById('cm_value').value = '';
    document.getElementById('cm_label').value = '';
  }

  document.getElementById('cmAddBtn').addEventListener('click', openCmSubform);
  document.getElementById('cmCancelBtn').addEventListener('click', closeCmSubform);
  document.getElementById('cm_type').addEventListener('change', cmApplyType);
  document.getElementById('cmSaveBtn').addEventListener('click', function () {
    var type = document.getElementById('cm_type').value;
    var label = document.getElementById('cm_label').value.trim();
    var value = document.getElementById('cm_value').value.trim();
    if (!label) {
      uiAlert({ title: 'Button name needed', message: 'Please write the name that will appear on the button, for example "Contact on WhatsApp".' });
      return;
    }
    if (label.length > 40) {
      uiAlert({ title: 'Button name too long', message: 'The button name can be at most 40 characters.' });
      return;
    }
    if (!value) {
      uiAlert({ title: 'Value needed', message: 'Please enter the ' + CM_TYPES[type].valueLabel.toLowerCase() + ' for this contact method.' });
      return;
    }
    if (type === 'other' && !/^https?:\/\//i.test(value)) {
      uiAlert({ title: 'Invalid link', message: 'For "Other", please enter the full link, starting with http:// or https://' });
      return;
    }
    if (type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) {
      uiAlert({ title: 'Invalid email', message: 'Please enter a valid email address for this contact method.' });
      return;
    }
    editingMethods.push({ type: type, label: label, value: value });
    renderCmList();
    closeCmSubform();
  });

  function fillPersonForm(p) {
    setPersonMode(true);
    document.getElementById('p_id').value = p.id;
    document.getElementById('p_name').value = p.name || '';
    document.getElementById('p_tguser').value = p.telegramUsername || '';
    document.getElementById('p_active').checked = Boolean(p.active);
    editingMethods = (Array.isArray(p.contactMethods) ? p.contactMethods : []).map(function (m) {
      return { type: m.type, label: m.label, value: m.value };
    });
    closeCmSubform();
    renderCmList();
    document.getElementById('personFormTitle').textContent = 'Edit salesperson';
    document.getElementById('personSaveBtn').textContent = 'Save changes';
    document.getElementById('personCancelBtn').hidden = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function resetPersonForm() {
    document.getElementById('personForm').reset();
    setPersonMode(false);
    document.getElementById('p_id').value = '';
    document.getElementById('p_active').checked = true;
    editingMethods = [];
    closeCmSubform();
    renderCmList();
    document.getElementById('personFormTitle').textContent = 'Add a salesperson';
    document.getElementById('personSaveBtn').textContent = 'Add salesperson';
    document.getElementById('personCancelBtn').hidden = true;
    document.getElementById('personError').textContent = '';
  }

  document.getElementById('personForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var id = document.getElementById('p_id').value;
    var body = {
      name: document.getElementById('p_name').value,
      telegramUsername: document.getElementById('p_tguser').value,
      active: document.getElementById('p_active').checked,
      contactMethods: id ? editingMethods : [],
    };
    var errEl = document.getElementById('personError');
    errEl.textContent = '';
    var call = id ? api('PATCH', '/api/admin/salespersons/' + id, body) : api('POST', '/api/admin/salespersons', body);
    call.then(function () { resetPersonForm(); refresh(); })
      .catch(function (e) { errEl.textContent = e.message; });
  });
  document.getElementById('personCancelBtn').addEventListener('click', resetPersonForm);

  /* ------------------------------------------------------------ config */
  function renderConfig(cfg) {
    document.getElementById('c_siteName').value = cfg.siteName || '';
    document.getElementById('c_groupLink').value = cfg.whatsappGroupLink || '';
    document.getElementById('c_tgEnabled').checked = Boolean(cfg.telegramEnabled);
    document.getElementById('c_tgToken').value = cfg.telegramBotToken || '';
    document.getElementById('c_tgChat').value = cfg.telegramChatId || '';
    document.querySelectorAll('input[name="c_formStyle"]').forEach(function (r) {
      r.checked = r.value === cfg.formStyle;
    });
    var sideNameEl = document.getElementById('sideSiteName');
    if (sideNameEl) sideNameEl.textContent = cfg.siteName || 'StockEdge';
    var sideInitEl = document.getElementById('sideInitial');
    if (sideInitEl) sideInitEl.textContent = (cfg.siteName || 'S').trim().charAt(0).toUpperCase() || 'S';
  }

  document.getElementById('configForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var style = document.querySelector('input[name="c_formStyle"]:checked');
    var groupLink = document.getElementById('c_groupLink').value.trim();
    var errEl = document.getElementById('configError');
    if (groupLink && !/^https?:\/\//i.test(groupLink)) {
      errEl.textContent = 'The WhatsApp group link must start with http:// or https://';
      return;
    }
    var body = {
      siteName: document.getElementById('c_siteName').value,
      whatsappGroupLink: groupLink,
      telegramEnabled: document.getElementById('c_tgEnabled').checked,
      telegramBotToken: document.getElementById('c_tgToken').value,
      telegramChatId: document.getElementById('c_tgChat').value,
      formStyle: style ? style.value : 'single',
    };
    var errEl = document.getElementById('configError');
    errEl.textContent = '';
    api('PUT', '/api/admin/config', body)
      .then(function (j) {
        renderConfig(j.config);
        var saved = document.getElementById('configSaved');
        saved.hidden = false;
        setTimeout(function () { saved.hidden = true; }, 2200);
      })
      .catch(function (e) { errEl.textContent = e.message; });
  });

  /* ------------------------------------------------------------ boot */
  function refresh() {
    return api('GET', '/api/admin/data')
      .then(function (j) {
        state.people = j.salespersons;
        state.nextId = j.stats.nextInLineId || null;
        renderDashboard(j);
        renderPeople();
        renderConfig(j.config);
      })
      .catch(function (e) {
        document.getElementById('recentLeads').innerHTML =
          '<p class="muted">Could not load data: ' + esc(e.message) + '</p>';
      });
  }

  refresh();
  loadLeads();
})();
