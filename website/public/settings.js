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
    glass: 'Liquid glass that really bends the light behind it (Snell\'s law). Touch anything and it jiggles. Customize it below.'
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
      streak: window.Prefs.get('streak') !== 'off',
      seasonal: window.Prefs.get('seasonal') !== 'off',
      weather: window.Prefs.get('weather') !== 'off'
    };
    $$('[data-switch]').forEach((s) => s.setAttribute('aria-checked', String(flags[s.dataset.switch])));
    syncSeasonalRow();
    lgSync();
  }

  function syncSeasonalRow() {
    const row = $('#seasonalEffectsRow');
    if (!row) return;
    const now = new Date();
    const m = now.getMonth();
    const d = now.getDate();
    const isDec = m === 11;
    const isNY = m === 0 && d >= 1 && d <= 5;
    if (!isDec && !isNY) {
      row.style.display = 'none';
      return;
    }
    row.style.display = '';
    const titleEl = $('#seasonalEffectsTitle');
    const descEl = $('#seasonalEffectsDesc');
    if (isDec) {
      if (titleEl) titleEl.textContent = 'Holiday snow & hats';
      if (descEl) descEl.textContent = 'Show December snowflakes, snow pile, and Santa hats.';
    } else {
      if (titleEl) titleEl.textContent = 'New Year fireworks';
      if (descEl) descEl.textContent = 'Show subtle celebratory fireworks in the background sky.';
    }
    const sw = $('[data-switch="seasonal"]', row);
    if (sw) sw.setAttribute('aria-checked', String(window.Prefs.get('seasonal') !== 'off'));
  }

  /* ---------- liquid glass customiser ---------- */
  const lg = $('#lgCustom'), lgBtn = $('#lgCustomBtn');
  const FMT = { transparency: (v) => v + '%', tintAmt: (v) => v + '%', refract: (v) => v + '%', jiggle: (v) => v + '%' };
  function lgSync() {
    if (!lg || !window.Glass) return;
    const g = window.Glass.get();
    $$('.lg-slider input[type=range]', lg).forEach((r) => {
      const k = r.dataset.k;
      r.value = g[k];
      r.style.setProperty('--p', ((g[k] - r.min) / (r.max - r.min) * 100) + '%');
      const o = $('output[data-for="' + k + '"]', lg); if (o) o.textContent = FMT[k](g[k]);
    });
    const gl = $('#lgGlow'); if (gl) gl.setAttribute('aria-checked', String(g.glow));
    $$('#lgPresets button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.preset === g.preset)));
    const canR = !window.Liquid || window.Liquid.canRefract;
    const rr = $('input[data-k="refract"]', lg);
    rr.disabled = !canR; rr.closest('.lg-slider').classList.toggle('off', !canR);
    $('#lgRefractNote').textContent = canR ? 'How strongly the glass bends the page behind it.' : 'Bending the page needs Chrome, Edge or another Chromium browser.';
  }
  if (lg) {
    lgBtn.addEventListener('click', (e) => {
      const open = !lg.classList.contains('open');
      lg.classList.toggle('open', open);
      lgBtn.setAttribute('aria-expanded', String(open));
      if (open) setTimeout(() => lg.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 260);
    });
    $$('.lg-slider input[type=range]', lg).forEach((r) => r.addEventListener('input', () => {
      window.Glass.set({ [r.dataset.k]: Number(r.value) }); lgSync();
    }));
    const glow = $('#lgGlow');
    if (glow) glow.addEventListener('click', () => { window.Glass.set({ glow: glow.getAttribute('aria-checked') !== 'true' }); lgSync(); });
    $('#lgPresets').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-preset]'); if (!b) return;
      window.Glass.preset(b.dataset.preset); lgSync();
    });
    $('#lgReset').addEventListener('click', () => { window.Glass.reset(); lgSync(); });
    window.addEventListener('pgc:theme', (e) => {
      if (e.detail.theme !== 'glass') { lg.classList.remove('open'); lgBtn.setAttribute('aria-expanded', 'false'); }
    });
  }

  /* ---------- open / close ---------- */
  let lastFocus = null;
  function open() {
    lastFocus = document.activeElement;
    sync(false);
    if (window.CardAnim) window.CardAnim.markOrigin(modal, gear);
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
    streak: (on) => window.Prefs.set('streak', on ? 'on' : 'off'),
    seasonal: (on) => window.Prefs.set('seasonal', on ? 'on' : 'off'),
    weather: (on) => window.Prefs.set('weather', on ? 'on' : 'off')
  };
  window.addEventListener('pgc:prefs', syncSeasonalRow);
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
    if (u.name) {
      const clean = String(u.name).trim().replace(/^(?:gav\.?|tm)\s+/i, '');
      const prefix = /\bcounsell?or\b/i.test(String(u.role || '').trim()) ? 'TM' : 'Gav.';
      $('#setName').textContent = clean ? `${prefix} ${clean}` : prefix;
    }
    if (u.role) $('#setRole').textContent = u.role;
    if (u.admission) $('#setAdm').textContent = u.admission;
    if (u.email) $('#setEmail').textContent = u.email;
    if (u.imageUrl) {
      try {
        const parsed = new URL(String(u.imageUrl).trim());
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') $('#setPic').src = parsed.href;
      } catch (_) {}
    }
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
  window.addEventListener('storage', syncSeasonalRow);
  setInterval(syncSeasonalRow, 30000);
  sync(false);
})();
