// Theme + preference manager shared by every page.
//   Theme.get() / Theme.set('dark' | 'light' | 'glass', {x, y})
//   Prefs.get(key) / Prefs.set(key, value)
// The saved theme is applied by a tiny inline script in <head> (no flash); this file takes over from there.
(function () {
  'use strict';
  const root = document.documentElement;
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* private mode */ } }
  };
  const THEMES = ['dark', 'light', 'glass'];
  const BAR = { dark: '#014165', light: '#eaf3fe', glass: '#012b46' };
  const prefersReduced = () => root.dataset.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches;

  function get() {
    const t = store.get('pgc-theme');
    return THEMES.includes(t) ? t : 'dark';
  }

  function paint(name) {
    root.style.removeProperty('--bg');
    root.dataset.theme = name;
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) { meta = document.createElement('meta'); meta.name = 'theme-color'; document.head.appendChild(meta); }
    meta.content = BAR[name];
    if (window.Liquid) { if (name === 'glass') window.Liquid.enable(); else window.Liquid.disable(); }
    window.dispatchEvent(new CustomEvent('pgc:theme', { detail: { theme: name } }));
  }

  function set(name, origin) {
    if (!THEMES.includes(name) || name === root.dataset.theme) return;
    store.set('pgc-theme', name);
    const run = () => paint(name);
    if (document.startViewTransition && !prefersReduced()) {
      // the new theme grows out of the control you clicked
      const x = origin && origin.x != null ? origin.x : innerWidth / 2;
      const y = origin && origin.y != null ? origin.y : innerHeight / 2;
      const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      const t = document.startViewTransition(run);
      t.ready.then(() => root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
        { duration: 800, easing: 'cubic-bezier(.22,1,.36,1)', pseudoElement: '::view-transition-new(root)' }
      )).catch(() => {});
    } else {
      root.classList.add('theme-switching');
      run();
      setTimeout(() => root.classList.remove('theme-switching'), 700);
    }
  }

  /* ---------------- preferences ---------------- */
  const DEFAULTS = { size: 'md', motion: 'full', streak: 'on', start: 'overview', autoopen: 'off', seasonal: 'on' };
  const Prefs = {
    defaults: DEFAULTS,
    get(k) { return store.get('pgc-' + k) || DEFAULTS[k]; },
    set(k, v) { store.set('pgc-' + k, v); Prefs.apply(); window.dispatchEvent(new CustomEvent('pgc:prefs', { detail: { key: k, value: v } })); },
    reset() { Object.keys(DEFAULTS).forEach((k) => store.del('pgc-' + k)); store.del('pgc-theme'); store.del('pgc-lg'); Glass.apply(); Prefs.apply(); paint('dark'); window.dispatchEvent(new CustomEvent('pgc:prefs', { detail: { key: '*' } })); },
    apply() {
      const size = Prefs.get('size');
      if (size === 'md') delete root.dataset.size; else root.dataset.size = size;
      if (Prefs.get('motion') === 'reduced') root.dataset.motion = 'reduced'; else delete root.dataset.motion;
      if (Prefs.get('streak') === 'off') root.dataset.streak = 'off'; else delete root.dataset.streak;
    }
  };


  /* ---------------- liquid glass customiser ----------------
     Glass.get() -> current settings   Glass.set({transparency: 60})   Glass.reset()   Glass.preset('lightblue')
     The settings are turned into CSS variables on <html>, so every slab / bar / lens follows live. */
  // Transparency is one physical dial between two kinds of glass:
  //   100%  clear liquid glass: almost no blur, the page behind is BENT at the rim (Snell's law), nothing is frosted
  //     0%  frosted glass: the page behind is scattered (heavy blur), no bending, a soft milky body
  // In between the two blend: blur fades out and refraction fades in as transparency goes up.
  // Only two glass tones exist: dark blue and light blue. The tone decides the tint, the deep edge colour and the sky.
  const GLASS_PRESETS = {
    darkblue:  { tint: '#1f5fae', deep: [2, 28, 78],   transparency: 100, tintAmt: 22, refract: 100 },
    lightblue: { tint: '#6fbfff', deep: [26, 92, 160], transparency: 100, tintAmt: 20, refract: 110 }
  };
  const GLASS_DEFAULTS = { preset: 'darkblue', tint: GLASS_PRESETS.darkblue.tint, transparency: 100, tintAmt: 22, refract: 100, glow: true, jiggle: 100 };
  const num = (v, d, a, b) => { v = Number(v); return isFinite(v) ? Math.min(Math.max(v, a), b) : d; };
  const hexRgb = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '')); if (!m) return [31, 95, 174]; const n = parseInt(m[1], 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  // everything that depends on transparency is derived here, never stored
  function derive(g) {
    if (!GLASS_PRESETS[g.preset]) g.preset = 'darkblue';
    g.tint = GLASS_PRESETS[g.preset].tint;
    g.transparency = num(g.transparency, 100, 0, 100);
    g.tintAmt = num(g.tintAmt, 22, 0, 100);
    g.refract = num(g.refract, 100, 0, 200);
    g.jiggle = num(g.jiggle, 100, 0, 200);
    g.glow = !(g.glow === false || g.glow === 'false' || g.glow === 0);
    const t = g.transparency / 100;
    const solid = 1 - t;
    // 100% transparency = 0px blur (crystal clear refracting glass); 0% = 28px heavy creamy frost
    g.frost = Math.round((Math.pow(solid, 1.45) * 28) * 10) / 10;
    g.bend = Math.pow(t, 1.25);                                                      // how much of full refraction is active
    return g;
  }
  const Glass = {
    defaults: GLASS_DEFAULTS, presets: GLASS_PRESETS,
    get() {
      let o = {};
      try { o = JSON.parse(store.get('pgc-lg') || '{}') || {}; } catch (e) { o = {}; }
      return derive(Object.assign({}, GLASS_DEFAULTS, o));
    },
    set(part) {
      const g = derive(Object.assign(Glass.get(), part || {}));
      const keep = Object.assign({}, g); delete keep.frost; delete keep.bend; delete keep.tint;
      store.set('pgc-lg', JSON.stringify(keep));
      Glass.apply(g);
      window.dispatchEvent(new CustomEvent('pgc:glass', { detail: g }));
      return g;
    },
    preset(name) {
      const p = GLASS_PRESETS[name]; if (!p) return Glass.get();
      return Glass.set({ preset: name, tintAmt: p.tintAmt, refract: p.refract });   // transparency is the user's choice, the tone does not touch it
    },
    reset() { store.del('pgc-lg'); Glass.apply(); window.dispatchEvent(new CustomEvent('pgc:glass', { detail: Glass.get() })); },
    apply(g) {
      g = g || Glass.get();
      const st = root.style, P = GLASS_PRESETS[g.preset] || GLASS_PRESETS.darkblue, t = hexRgb(P.tint), deep = P.deep;
      const clear = g.transparency / 100, solid = 1 - clear;      // 1 = clear liquid glass, 0 = frosted glass
      const ta = g.tintAmt / 100;                                  // tint strength: 0 = colourless glass, 1 = fully tinted
      root.dataset.glassTone = g.preset === 'lightblue' ? 'light' : 'dark';
      st.setProperty('--lg-tint', t.join(','));
      st.setProperty('--lg-deep', deep.map((v) => Math.round(v * (0.25 + 0.75 * ta))).join(','));
      // Luminous translucent body (never muddy black): crisp crystal at 100%, creamy frosted white mist at 0%
      st.setProperty('--lg-body', '240,248,255');
      st.setProperty('--lg-tint-a', (ta * (0.14 + solid * 0.24)).toFixed(3));
      st.setProperty('--lg-tint-k', ta.toFixed(3));
      st.setProperty('--lg-body-a', (0.01 + solid * 0.07).toFixed(3));
      st.setProperty('--lg-nav-a', (0.04 + solid * 0.10).toFixed(3));
      st.setProperty('--lg-blur', g.frost + 'px');
      st.setProperty('--lg-blur-nav', Math.round((g.frost * 1.1 + 5.5) * 10) / 10 + 'px');
      st.setProperty('--lg-sat', (1.48 + solid * 0.37).toFixed(2));
      st.setProperty('--lg-bri', (1.01 + solid * 0.05).toFixed(2));
      st.setProperty('--lg-edge', (0.08 + clear * 0.12).toFixed(3));
      st.setProperty('--lg-milk', (Math.pow(solid, 1.2) * 0.19).toFixed(3));
      st.setProperty('--lg-rim', (0.64 + solid * 0.30).toFixed(3));
      st.setProperty('--lg-glow', g.glow ? '1' : '0');
    }
  };
  window.Glass = Glass;
  Glass.apply();

  window.Theme = { get, set, list: THEMES };
  window.Prefs = Prefs;

  Prefs.apply();
  paint(get());

  /* ---------------- limited-time seasonal footer toggle ---------------- */
  function getSeasonalKind() {
    const now = new Date();
    const m = now.getMonth();
    const d = now.getDate();
    if (m === 11) return 'snow';
    if (m === 0 && d >= 1 && d <= 5) return 'fireworks';
    return '';
  }

  function syncSeasonalFooterToggle() {
    const links = document.querySelector('footer .foot-links');
    if (!links) return;
    const kind = getSeasonalKind();
    let btn = links.querySelector('.pgc-seasonal-btn');

    if (!kind) {
      if (btn && btn.parentNode) btn.parentNode.removeChild(btn);
      return;
    }

    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pgc-seasonal-btn';
      btn.style.cssText = 'padding:0;border:0;background:none;font:inherit;color:inherit;cursor:pointer;transition:color .3s ease;';
      btn.addEventListener('mouseenter', () => { btn.style.color = 'var(--strong)'; });
      btn.addEventListener('mouseleave', () => { btn.style.color = ''; });
      btn.addEventListener('click', () => {
        const next = Prefs.get('seasonal') === 'off' ? 'on' : 'off';
        Prefs.set('seasonal', next);
      });
      links.appendChild(btn);
    }

    const enabled = Prefs.get('seasonal') !== 'off';
    const label = kind === 'snow'
      ? (enabled ? 'Turn off snow' : 'Turn on snow')
      : (enabled ? 'Turn off fireworks' : 'Turn on fireworks');
    btn.textContent = label;
    btn.setAttribute('aria-pressed', String(!enabled));
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', syncSeasonalFooterToggle);
  } else {
    syncSeasonalFooterToggle();
  }
  window.addEventListener('pgc:prefs', syncSeasonalFooterToggle);
  window.addEventListener('storage', syncSeasonalFooterToggle);
  setInterval(syncSeasonalFooterToggle, 30000);
})();
