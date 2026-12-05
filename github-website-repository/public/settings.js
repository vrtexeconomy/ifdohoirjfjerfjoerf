// Settings panel (dashboard header gear). Everything here is stored on this device.
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const modal = $('#settingsModal');
  const gear = $('#settingsBtn');
  if (!modal || !gear) return;

  const NOTES = {
    dark: 'The classic deep-ocean look.',
    light: 'Bright and crisp, easy on the eyes in daylight.',
    glass: 'Refracting, liquid glass. Touch the panels and they ripple.'
  };

  /* ---------- sliding thumb for the segmented controls ---------- */
  function placeThumb(seg, animate) {
    const on = $('[aria-checked="true"]', seg);
    const thumb = $('.seg-thumb', seg);
    if (!on || !thumb) return;
    if (!animate) seg.classList.add('no-anim');
    thumb.style.setProperty('--x', (on.offsetLeft - 4) + 'px');
    thumb.style.setProperty('--w', on.offsetWidth + 'px');
    if (!animate) { void seg.offsetWidth; seg.classList.remove('no-anim'); }
  }

  /* ---------- reflect current state in the controls ---------- */
  function sync(animate) {
    const theme = window.Theme.get();
    $$('[data-theme-opt]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.themeOpt === theme)));
    $('#themeNote').textContent = NOTES[theme] || '';

    $$('.seg').forEach((seg) => {
      const val = window.Prefs.get(seg.dataset.pref);
      $$('button', seg).forEach((b) => b.setAttribute('aria-checked', String(b.dataset.value === val)));
      placeThumb(seg, animate);
    });
    const flags = {
      motion: window.Prefs.get('motion') === 'reduced',
      autoopen: window.Prefs.get('autoopen') === 'on',
      streak: window.Prefs.get('streak') !== 'off'
    };
    $$('[data-switch]').forEach((s) => s.setAttribute('aria-checked', String(flags[s.dataset.switch])));
  }

  /* ---------- open / close ---------- */
  let lastFocus = null;
  function open() {
    lastFocus = document.activeElement;
    sync(false);
    modal.classList.add('open');
    gear.classList.add('active');
    requestAnimationFrame(() => sync(false));       // re-measure once the card is laid out
    setTimeout(() => { const c = $('.modal-close', modal); c && c.focus({ preventScroll: true }); }, 60);
  }
  function close() {
    if (!modal.classList.contains('open')) return;
    modal.classList.remove('open');
    gear.classList.remove('active');
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }
  window.openSettings = open;
  window.closeSettings = close;
  gear.addEventListener('click', (e) => { e.stopPropagation(); modal.classList.contains('open') ? close() : open(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

  /* ---------- controls ---------- */
  $$('[data-theme-opt]').forEach((b) => b.addEventListener('click', (e) => {
    const r = b.getBoundingClientRect();
    const x = e.clientX || r.left + r.width / 2, y = e.clientY || r.top + r.height / 2;
    window.Theme.set(b.dataset.themeOpt, { x, y });
    $$('[data-theme-opt]').forEach((o) => o.setAttribute('aria-checked', String(o === b)));
    $('#themeNote').textContent = NOTES[b.dataset.themeOpt] || '';
  }));

  $$('.seg').forEach((seg) => seg.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-value]');
    if (!b) return;
    window.Prefs.set(seg.dataset.pref, b.dataset.value);
    $$('button', seg).forEach((o) => o.setAttribute('aria-checked', String(o === b)));
    placeThumb(seg, true);
    if (seg.dataset.pref === 'size') setTimeout(() => $$('.seg').forEach((s) => placeThumb(s, false)), 60);  // text size changes widths
  }));

  const SWITCH = {
    motion: (on) => window.Prefs.set('motion', on ? 'reduced' : 'full'),
    autoopen: (on) => window.Prefs.set('autoopen', on ? 'on' : 'off'),
    streak: (on) => window.Prefs.set('streak', on ? 'on' : 'off')
  };
  $$('[data-switch]').forEach((s) => s.addEventListener('click', () => {
    const on = s.getAttribute('aria-checked') !== 'true';
    s.setAttribute('aria-checked', String(on));
    SWITCH[s.dataset.switch](on);
  }));

  $('#resetPrefsBtn').addEventListener('click', () => { window.Prefs.reset(); sync(true); });
  $('#settingsLogoutBtn').addEventListener('click', () => { close(); const l = $('#logoutBtn'); l && l.click(); });

  /* ---------- who is signed in ---------- */
  window.addEventListener('pgc:user', (e) => {
    const u = e.detail || {};
    if (u.name) $('#setName').textContent = 'Gav. ' + u.name;
    if (u.role) $('#setRole').textContent = u.role;
    if (u.admission) $('#setAdm').textContent = u.admission;
    if (u.email) $('#setEmail').textContent = u.email;
    if (u.imageUrl) $('#setPic').src = u.imageUrl;
  });

  /* ---------- streak number counts up ---------- */
  const sc = $('#streakCount');
  if (sc) {
    let shown = 0, busy = false;
    new MutationObserver(() => {
      if (busy) return;
      const n = parseInt(sc.textContent, 10);
      if (isNaN(n) || n === shown) return;
      if (document.documentElement.dataset.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches) { shown = n; return; }
      const from = shown, t0 = performance.now(), dur = 1100;
      busy = true;
      (function frame(t) {
        const p = Math.min((t - t0) / dur, 1);
        sc.textContent = Math.round(from + (n - from) * (1 - Math.pow(1 - p, 4)));
        if (p < 1) requestAnimationFrame(frame);
        else { shown = n; busy = false; }
      })(t0);
    }).observe(sc, { childList: true, characterData: true, subtree: true });
  }

  window.addEventListener('resize', () => $$('.seg').forEach((s) => placeThumb(s, false)));
  sync(false);
})();
