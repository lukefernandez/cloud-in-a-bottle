// The dashboard's welcome tour (markup and copy in _components/welcome.html): one coach-mark card at a time,
// pointing at a real part of the page through a cutout in a dimmed backdrop. dashboard.js (or the preview)
// keeps the tour's data-state current; the open card follows it without losing its place.
(function () {
  var tour = document.getElementById('welcome');
  if (!tour) return;

  var card = tour.querySelector('.tour__card');
  var hole = tour.querySelector('.tour__hole');
  var progress = tour.querySelector('.tour__progress');
  var steps = Array.prototype.slice.call(tour.querySelectorAll('.tour__step:not([data-failed])'));
  var failedCard = tour.querySelector('.tour__step[data-failed]');
  var phone = window.matchMedia('(max-width: 640px)');
  var MARGIN = 16, GAP = 12, PAD = 6;
  var index = 0, active = null, target = null, frame = 0, settle = 0, ghost = null;

  function visible(el) { return !!el && el.getClientRects().length > 0; }
  function failed() { return !!failedCard && tour.dataset.state === 'failed'; }

  // The first of the step's "|"-separated targets that is on the page; null for a centered card.
  function findTarget(step) {
    var selectors = (step.getAttribute('data-target') || '').split('|');
    for (var i = 0; i < selectors.length; i++) {
      var el = selectors[i] && document.querySelector(selectors[i]);
      if (visible(el)) return el;
    }
    return null;
  }

  // ─── Placement ───
  //
  // The cutout frames the target; the card goes below it, else above, else beside it, else on the roomier
  // side, kept inside the viewport and clear of the preview switcher. A card with no target sits at eye level.

  // The lowest the card may reach: above the preview switcher when it is showing.
  function floor() {
    var bar = document.querySelector('.pv-bar'), vh = window.innerHeight;
    return visible(bar) ? Math.min(vh - MARGIN, bar.getBoundingClientRect().top - GAP) : vh - MARGIN;
  }

  function place() {
    frame = 0;
    var vw = document.documentElement.clientWidth, vh = window.innerHeight;
    var r = target && target.getBoundingClientRect();
    var h = r ? { x: r.left - PAD, y: r.top - PAD, w: r.width + 2 * PAD, h: r.height + 2 * PAD }
      : { x: vw / 2, y: vh / 2, w: 0, h: 0 };
    hole.style.translate = h.x + 'px ' + h.y + 'px';
    hole.style.width = h.w + 'px';
    hole.style.height = h.h + 'px';
    tour.classList.toggle('tour--centered', !r);

    // The card keeps clear of the cutout and of a previewed app's ghost row (above it in the same column).
    var a = h;
    if (r && ghost) {
      var g = ghost.getBoundingClientRect(), top = Math.min(h.y, g.top - PAD);
      a = { x: h.x, y: top, w: h.w, h: Math.max(h.y + h.h, g.bottom + PAD) - top };
    }
    var cw = card.offsetWidth, ch = card.offsetHeight, bottom = floor(), x, y;
    var below = a.y + a.h + GAP, above = a.y - GAP - ch;
    if (!r) { x = (vw - cw) / 2; y = vh / 3 - ch / 2; }
    else if (below + ch <= bottom) { x = a.x; y = below; }
    else if (above >= MARGIN) { x = a.x; y = above; }
    else if (a.x + a.w + GAP + cw <= vw - MARGIN) { x = a.x + a.w + GAP; y = a.y; }
    else if (a.x - GAP - cw >= MARGIN) { x = a.x - GAP - cw; y = a.y; }
    else { x = a.x; y = bottom - below >= a.y - GAP - MARGIN ? below : above; }
    x = Math.max(MARGIN, Math.min(x, vw - cw - MARGIN));
    y = Math.max(MARGIN, Math.min(y, bottom - ch));
    card.style.translate = Math.round(x) + 'px ' + Math.round(y) + 'px';
  }

  function schedule() { if (!frame) frame = requestAnimationFrame(place); }

  // Scroll the target into view only when it, and room for the card, are not already on screen.
  function reveal() {
    if (!target) return;
    var r = target.getBoundingClientRect(), vh = window.innerHeight, ch = card.offsetHeight, bottom = floor();
    var fits = r.top - PAD >= MARGIN && (r.bottom + PAD + GAP + ch <= bottom ||
      (r.top - PAD - GAP - ch >= MARGIN && r.bottom + PAD <= bottom));
    if (fits) return;
    var top = phone.matches ? 2 * MARGIN : vh * 0.2;
    window.scrollTo({ top: window.scrollY + r.top - top, behavior: 'instant' });
  }

  // ─── Catalog preview ───
  //
  // "+ Add" on the catalog card shows that app as a ghost row in "Added by you", lifted above the dim. It is
  // only drawn here: nothing is installed. Without own apps there is no such group, so a temporary one goes
  // where it would be, before the default apps.

  function clearGhost() {
    if (ghost) (ghost.closest('[data-ghost]') || ghost).remove();
    ghost = null;
    tour.querySelectorAll('[data-tour="try"]').forEach(function (b) { b.setAttribute('aria-pressed', 'false'); });
  }

  function showGhost(chip) {
    var name = chip.getAttribute('data-app');
    var list = document.querySelector('.app-group[data-group="own"] .app-list');
    clearGhost();
    chip.setAttribute('aria-pressed', 'true');
    ghost = document.createElement('div');
    ghost.className = 'app-row app-row--ghost';
    ghost.innerHTML = '<div class="app-row__main"><span class="app-row__name"></span><span class="status-dot"></span>' +
      '</div><span class="app-row__ghost-tag">Preview</span>';
    ghost.querySelector('.app-row__name').textContent = name;
    if (!list) {
      var group = document.createElement('div');
      group.className = 'app-group';
      group.setAttribute('data-ghost', '');
      group.innerHTML = '<div class="section-head"><h3 class="section-label">Added by you</h3></div>' +
        '<div class="app-list"></div>';
      var defaults = document.querySelector('.app-group[data-group="default"]');
      defaults.parentNode.insertBefore(group, defaults);
      list = group.lastChild;
    }
    list.appendChild(ghost);
    // Keep the row and the target in sight and clear of the card.
    place();
    var g = ghost.getBoundingClientRect(), c = card.getBoundingClientRect();
    var covered = function (r) {
      return r.bottom > c.top && r.top < c.bottom && r.right > c.left && r.left < c.right;
    };
    if (covered(g) || covered(target.getBoundingClientRect()) || g.top < MARGIN ||
      g.bottom > window.innerHeight - MARGIN) {
      window.scrollTo({ top: window.scrollY + g.top - 2 * MARGIN, behavior: 'instant' });
      place();
    }
  }

  // ─── Steps ───

  function show(i) {
    index = Math.max(0, Math.min(i, steps.length - 1));
    var next = failed() ? failedCard : steps[index];
    var moved = next !== active, first = !active;
    steps.concat(failedCard || []).forEach(function (s) { s.hidden = s !== next; });
    active = next;
    progress.hidden = failed();
    progress.textContent = (index + 1) + ' of ' + steps.length;
    card.setAttribute('aria-labelledby', next.querySelector('.tour__title').id);
    target = findTarget(next);
    if (moved) {
      clearGhost();
      reveal();
      // The cutout and card glide to the new target; scrolling and resizing follow it without lag.
      if (!first) {
        tour.classList.add('tour--moving');
        clearTimeout(settle);
        settle = setTimeout(function () { tour.classList.remove('tour--moving'); }, 320);
      }
    }
    place();
    if (moved || !visible(document.activeElement) || !card.contains(document.activeElement)) {
      card.focus({ preventScroll: true });
    }
  }

  function primary() {
    return Array.prototype.filter.call(active.querySelectorAll('.btn--primary'), visible)[0];
  }

  // Recorded on the instance, so the tour stays away on every browser the owner uses. If the request fails
  // the tour comes back with the next page load, which is the right amount of fuss.
  function dismiss() {
    if (tour.classList.contains('tour--leaving')) return;
    tour.classList.add('tour--leaving');
    document.body.classList.remove('tour-open');
    clearGhost();
    setTimeout(function () { tour.remove(); }, 160);
    fetch('/api/welcome/dismiss', { method: 'POST', credentials: 'same-origin' }).catch(function () {});
    document.dispatchEvent(new CustomEvent('welcome:dismissed'));
  }

  tour.addEventListener('click', function (e) {
    var control = e.target.closest('[data-tour]');
    var action = control && control.getAttribute('data-tour');
    if (action === 'try') {
      if (control.getAttribute('aria-pressed') === 'true') clearGhost();
      else showGhost(control);
    } else if (action === 'next') show(index + 1);
    else if (action === 'back') show(index - 1);
    // "open" is a link to the app in a new tab: it opens, and the tour is done.
    else if (action === 'dismiss' || action === 'open') dismiss();
  });

  // Enter / → next (Enter on the last card takes its primary action), ← back. Tab stays in the card. Enter
  // on a focused control is left to the control.
  document.addEventListener('keydown', function (e) {
    if (!tour.isConnected || tour.classList.contains('tour--leaving')) return;
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.tagName === 'INPUT') return;
    var onControl = e.target.closest && e.target.closest('a[href], button');
    var last = failed() || index === steps.length - 1;
    if (e.key === 'Enter' && !onControl && last) {
      e.preventDefault();
      if (primary()) primary().click();
    } else if ((e.key === 'ArrowRight' || (e.key === 'Enter' && !onControl)) && !last) {
      e.preventDefault();
      show(index + 1);
    } else if (e.key === 'ArrowLeft' && !failed() && index > 0) {
      e.preventDefault();
      show(index - 1);
    } else if (e.key === 'Tab') {
      var stops = Array.prototype.filter.call(card.querySelectorAll('a[href], button'), visible);
      var edge = e.shiftKey ? stops[0] : stops[stops.length - 1];
      if (document.activeElement === edge || document.activeElement === card || !card.contains(e.target)) {
        e.preventDefault();
        (e.shiftKey ? stops[stops.length - 1] : stops[0]).focus();
      }
    }
  });

  // A state change swaps copy in place (CSS); failing or recovering swaps the card. Retrying a failed install
  // picks the tour up at the app's own card.
  var lastState = tour.dataset.state;
  new MutationObserver(function () {
    if (lastState === 'failed' && !failed()) index = 1;
    lastState = tour.dataset.state;
    show(index);
  }).observe(tour, { attributes: true, attributeFilter: ['data-state'] });

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  if (window.ResizeObserver) {
    var watch = new ResizeObserver(schedule);
    watch.observe(document.body);
    watch.observe(card);
  }
  if (document.fonts) document.fonts.ready.then(schedule);

  tour.hidden = false;
  document.body.classList.add('tour-open');
  show(0);

  // For the demo preview's auto-play.
  window.welcomeTour = { go: function (i) { if (tour.isConnected) show(i); } };
})();
