'use strict';
/*
 * StockEdge popup system.
 * Replaces the browser's native confirm() and alert() boxes with a
 * themed popup that matches the site design.
 *
 *   uiConfirm({ title, message, confirmText, cancelText, danger })
 *     -> Promise<boolean>  (true when confirmed, false otherwise)
 *   uiAlert({ title, message, okText })
 *     -> Promise<void>
 */
(function () {
  var overlay = null;
  var card, badge, titleEl, msgEl, cancelBtn, okBtn;
  var pending = null; // { resolve, isConfirm }
  var prevOverflow = '';

  function build() {
    overlay = document.createElement('div');
    overlay.className = 'ui-overlay';
    overlay.hidden = true;
    overlay.innerHTML =
      '<div class="ui-card" role="alertdialog" aria-modal="true" aria-labelledby="uiPopupTitle" aria-describedby="uiPopupMsg">' +
      '<div class="ui-badge" aria-hidden="true"></div>' +
      '<h3 class="ui-title" id="uiPopupTitle"></h3>' +
      '<p class="ui-msg" id="uiPopupMsg"></p>' +
      '<div class="ui-actions">' +
      '<button type="button" class="btn btn-ghost ui-cancel"></button>' +
      '<button type="button" class="btn ui-ok"></button>' +
      '</div>' +
      '</div>';
    document.body.appendChild(overlay);
    card = overlay.querySelector('.ui-card');
    badge = overlay.querySelector('.ui-badge');
    titleEl = overlay.querySelector('.ui-title');
    msgEl = overlay.querySelector('.ui-msg');
    cancelBtn = overlay.querySelector('.ui-cancel');
    okBtn = overlay.querySelector('.ui-ok');

    okBtn.addEventListener('click', function () { close(true); });
    cancelBtn.addEventListener('click', function () { close(false); });
    overlay.addEventListener('mousedown', function (e) {
      if (e.target === overlay) close(false);
    });
    document.addEventListener('keydown', function (e) {
      if (!overlay.hidden && (e.key === 'Escape' || e.key === 'Esc')) close(false);
    });
  }

  function open(opts, isConfirm) {
    if (!overlay) build();
    if (pending) { var old = pending; pending = null; old.resolve(false); }

    var danger = Boolean(opts.danger);
    titleEl.textContent = opts.title || '';
    msgEl.textContent = opts.message || '';
    titleEl.hidden = !opts.title;
    msgEl.hidden = !opts.message;

    if (isConfirm && danger) {
      badge.textContent = '!';
      badge.className = 'ui-badge ui-badge-danger';
    } else if (isConfirm) {
      badge.textContent = '?';
      badge.className = 'ui-badge ui-badge-info';
    } else {
      badge.textContent = '✓';
      badge.className = 'ui-badge ui-badge-success';
    }

    cancelBtn.textContent = opts.cancelText || 'Cancel';
    cancelBtn.hidden = !isConfirm;
    okBtn.textContent = isConfirm ? (opts.confirmText || 'Confirm') : (opts.okText || 'OK');
    okBtn.className = 'btn ui-ok ' + (danger ? 'ui-btn-danger' : 'btn-green');

    prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    overlay.hidden = false;
    // Force a reflow so the entrance transition runs.
    void overlay.offsetWidth;
    overlay.classList.add('open');

    // Focus the safe choice first on destructive confirms.
    (danger && isConfirm ? cancelBtn : okBtn).focus();

    return new Promise(function (resolve) {
      pending = { resolve: resolve, isConfirm: isConfirm };
    });
  }

  function close(result) {
    if (!pending) return;
    var done = pending;
    pending = null;
    overlay.classList.remove('open');
    document.body.style.overflow = prevOverflow;
    setTimeout(function () { overlay.hidden = true; }, 180);
    done.resolve(done.isConfirm ? Boolean(result) : undefined);
  }

  window.uiConfirm = function (opts) { return open(opts || {}, true); };
  window.uiAlert = function (opts) { return open(opts || {}, false); };
})();
