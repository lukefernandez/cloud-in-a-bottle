// Demo preview of the onboarding states (/dashboard?preview=<state>). Switches states by URL, fakes the
// setup submit, dismiss and deploy progress in the browser, and never sends a write to the instance.
(function () {
  var STATES = ['setup', 'deploying', 'ready', 'failed', 'none', 'dismissed'];
  var LABELS = { setup: 'Setup', deploying: 'Deploying', ready: 'Ready', failed: 'Failed', none: 'No seed', dismissed: 'Dismissed' };
  var me = document.currentScript || document.querySelector('script[data-preview]');
  var state = me.getAttribute('data-preview');
  var params = new URLSearchParams(location.search);
  var controls = params.get('controls') !== '0';

  function url(next, opts) {
    opts = opts || {};
    var q = new URLSearchParams({ preview: next });
    if (opts.controls === false || !controls) q.set('controls', '0');
    if (opts.auto) q.set('auto', '1');
    return '/dashboard?' + q.toString();
  }

  // Nothing in preview mode writes: the dismiss POST and the setup POST are swallowed here.
  var realFetch = window.fetch;
  window.fetch = function (input, init) {
    var method = ((init && init.method) || 'GET').toUpperCase();
    if (typeof input === 'string' && input.indexOf('/api/') === 0 && method !== 'GET') {
      return Promise.resolve(new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    }
    return realFetch.apply(this, arguments);
  };

  // The dashboard poll would overwrite the mocked seed-app state with the real apps.
  var cfg = document.getElementById('page-config');
  if (cfg) cfg.textContent = '{"apiAppsUrl": null}';

  function setSeedState(next) {
    var panel = document.getElementById('welcome');
    var app = document.querySelector('.welcome-app');
    if (!panel || !app) return;
    var s = next === 'ready' ? 'running' : 'installing';
    panel.dataset.state = s;
    app.dataset.state = s;
    var row = document.querySelector('.app-row[data-app-name="mealie"]');
    if (row) {
      row.dataset.status = next === 'ready' ? 'running' : 'building';
      var st = row.querySelector('.app-row__status');
      if (st) st.textContent = row.dataset.status;
    }
    state = next;
    markBar();
    try { history.replaceState(null, '', url(next)); } catch (e) {}
  }
  function simulateReady(delay) { setTimeout(function () { setSeedState('ready'); }, delay); }

  // Setup: submitting goes on to the deploying dashboard instead of posting.
  var form = document.getElementById('setup-form');
  if (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      e.stopImmediatePropagation();
      var pw = document.getElementById('password'), cf = document.getElementById('confirm-password');
      if (!pw.value || !cf.value) return; // the browser's own required-field check applies on a real submit
      if (pw.value !== cf.value) { cf.setCustomValidity('Passwords do not match'); cf.reportValidity(); return; }
      var btn = document.getElementById('submit-btn');
      btn.disabled = true;
      btn.textContent = 'Setting up\u2026';
      setTimeout(function () { location.href = url('deploying', { auto: true }); }, 900);
    }, true);
    document.getElementById('confirm-password').addEventListener('input', function (e) { e.target.setCustomValidity(''); });
  }

  // Dismiss: the panel goes (welcome.js), then the dismissed dashboard, without recording it.
  var dismiss = document.getElementById('welcome-dismiss');
  if (dismiss) dismiss.addEventListener('click', function () {
    setTimeout(function () { location.href = url('dismissed'); }, 180);
  });

  // Links to other pages of the instance would leave the preview; keep the preview's own links working.
  document.addEventListener('click', function (e) {
    var a = e.target.closest('a[href]');
    if (!a || a.hasAttribute('data-spotlight')) return;
    var href = a.getAttribute('href');
    if (href.charAt(0) === '/' && href.indexOf('/dashboard?preview=') !== 0) e.preventDefault();
  });

  if (state === 'deploying' && params.get('auto') === '1') simulateReady(2500);

  // Floating switcher.
  var bar = document.createElement('div');
  bar.className = 'pv-bar';
  bar.setAttribute('aria-label', 'Preview states');
  STATES.forEach(function (s, i) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = LABELS[s];
    b.dataset.state = s;
    b.title = 'Press ' + (i + 1);
    b.addEventListener('click', function () { location.href = url(s); });
    bar.appendChild(b);
  });
  var sep = document.createElement('span'); sep.className = 'pv-sep'; bar.appendChild(sep);
  var play = document.createElement('button');
  play.type = 'button'; play.className = 'pv-auto'; play.textContent = '\u25b6 Auto-play flow';
  play.title = 'Setup \u2192 deploying \u2192 ready \u2192 dismissed';
  play.addEventListener('click', function () {
    if (state !== 'setup') { location.href = url('setup') + '&play=1'; return; }
    form.requestSubmit();
  });
  bar.appendChild(play);
  var sim = document.createElement('button');
  sim.type = 'button'; sim.textContent = 'Simulate \u2192 Ready';
  sim.addEventListener('click', function () { simulateReady(1200); });
  sim.hidden = state !== 'deploying';
  bar.appendChild(sim);
  var hide = document.createElement('button');
  hide.type = 'button'; hide.textContent = 'Hide'; hide.title = 'Press H';
  hide.addEventListener('click', function () { bar.hidden = true; });
  bar.appendChild(hide);
  document.body.appendChild(bar);
  bar.hidden = !controls;

  function markBar() {
    bar.querySelectorAll('button[data-state]').forEach(function (b) {
      b.setAttribute('aria-current', b.dataset.state === state ? 'true' : 'false');
    });
    sim.hidden = state !== 'deploying';
  }
  markBar();

  // Auto-play: setup fills itself in and submits, deploying becomes ready, ready is dismissed.
  function flow(step) { try { sessionStorage.setItem('pv-flow', step); } catch (e) {} }
  function flowing() { try { return sessionStorage.getItem('pv-flow'); } catch (e) { return null; } }
  if (params.get('play') === '1') flow('setup');
  if (state === 'setup' && flowing() === 'setup') {
    setTimeout(function () {
      document.getElementById('password').value = 'preview-password';
      document.getElementById('confirm-password').value = 'preview-password';
      flow('deploying');
      form.requestSubmit();
    }, 2200);
  }
  if (state === 'deploying' && params.get('auto') === '1' && flowing() === 'deploying') {
    flow('ready');
    setTimeout(function () { if (state === 'ready') location.href = url('dismissed'); }, 6500);
  }

  document.addEventListener('keydown', function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    var t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    if (e.key === 'h' || e.key === 'H') { bar.hidden = !bar.hidden; return; }
    var n = parseInt(e.key, 10);
    if (n >= 1 && n <= STATES.length) location.href = url(STATES[n - 1]);
  });
})();
