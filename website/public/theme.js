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
  const DEFAULTS = { size: 'md', motion: 'full', streak: 'on', start: 'overview', autoopen: 'off' };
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
     Glass.get() -> current settings   Glass.set({transparency: 60})   Glass.reset()   Glass.preset('rose')
     The settings are turned into CSS variables on <html>, so every slab / bar / lens follows live. */
  // Transparency = how clear the glass is. 100 = clear water-glass, 0 = fully FROSTED glass: the less see-through
  // it is, the more it scatters (blurs) what is behind it and the milkier / grainier its surface becomes.
  // It never turns into a flat opaque panel. There is no separate frost control, it is derived from transparency.
  const GLASS_DEFAULTS = { preset: 'ocean', tint: '#2296aa', transparency: 72, tintAmt: 22, refract: 100, reflect: 100, jiggle: 100 };
  const GLASS_PRESETS = {
    ocean:    { tint: '#2296aa', transparency: 72, tintAmt: 22, refract: 100, reflect: 100 },
    aurora:   { tint: '#22b07a', transparency: 70, tintAmt: 26, refract: 100, reflect: 110 },
    rose:     { tint: '#d9558c', transparency: 70, tintAmt: 28, refract: 100, reflect: 110 },
    amber:    { tint: '#e0983a', transparency: 68, tintAmt: 28, refract: 100, reflect: 115 },
    violet:   { tint: '#7a5cf0', transparency: 70, tintAmt: 30, refract: 100, reflect: 110 },
    graphite: { tint: '#8196a6', transparency: 52, tintAmt: 18, refract: 80,  reflect: 90 },
    crystal:  { tint: '#9fdcff', transparency: 96, tintAmt: 0,  refract: 140, reflect: 140 }
  };
  const frostFor = (t) => Math.round(6 + (100 - t) * 0.36);   // blur radius in px: 6 (clear) ... 42 (frosted)
  const num = (v, d, a, b) => { v = Number(v); return isFinite(v) ? Math.min(Math.max(v, a), b) : d; };
  const hexRgb = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '')); if (!m) return [34, 150, 170]; const n = parseInt(m[1], 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  // frosted-glass grain: a tiny tiled noise tile whose strength follows how frosted the glass is
  let grainKey = -1, grainVal = 'none';
  const grain = (solid) => {
    const a = Math.round(solid * 12) / 12;
    if (a === grainKey) return grainVal;
    grainKey = a;
    grainVal = a <= 0 ? 'none' : 'url("data:image/svg+xml,' + encodeURIComponent(
      "<svg xmlns='http://www.w3.org/2000/svg' width='140' height='140'><filter id='n' x='0' y='0' width='100%' height='100%'>" +
      "<feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' seed='4' stitchTiles='stitch'/>" +
      "<feColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  " + (a * .6).toFixed(3) + " 0 0 0 -" + (a * .08).toFixed(3) + "'/></filter>" +
      "<rect width='140' height='140' filter='url(#n)'/></svg>") + '")';
    return grainVal;
  };
  const Glass = {
    defaults: GLASS_DEFAULTS, presets: GLASS_PRESETS,
    get() {
      let o = {};
      try { o = JSON.parse(store.get('pgc-lg') || '{}') || {}; } catch (e) { o = {}; }
      const g = Object.assign({}, GLASS_DEFAULTS, o);
      g.transparency = num(g.transparency, 72, 0, 100); g.tintAmt = num(g.tintAmt, 22, 0, 100);
      g.frost = frostFor(g.transparency);                        // derived from transparency, never stored
      g.refract = num(g.refract, 100, 0, 200);
      g.reflect = num(g.reflect, 100, 0, 200); g.jiggle = num(g.jiggle, 100, 0, 200);
      return g;
    },
    set(part) {
      const g = Object.assign(Glass.get(), part || {});
      g.transparency = num(g.transparency, 72, 0, 100);
      g.frost = frostFor(g.transparency);
      const keep = Object.assign({}, g); delete keep.frost;
      store.set('pgc-lg', JSON.stringify(keep));
      Glass.apply(g);
      window.dispatchEvent(new CustomEvent('pgc:glass', { detail: g }));
      return g;
    },
    preset(name) {
      const p = GLASS_PRESETS[name]; if (!p) return Glass.get();
      return Glass.set(Object.assign({ preset: name }, p));
    },
    reset() { store.del('pgc-lg'); Glass.apply(); window.dispatchEvent(new CustomEvent('pgc:glass', { detail: Glass.get() })); },
    apply(g) {
      g = g || Glass.get();
      const st = root.style, t = hexRgb(g.tint);
      const stock = g.tint.toLowerCase() === GLASS_DEFAULTS.tint;
      const deep = stock ? [0, 52, 84] : [Math.round(t[0] * .28), Math.round(t[1] * .28 + 14), Math.round(t[2] * .3 + 34)];
      st.setProperty('--lg-tint', t.join(','));
      st.setProperty('--lg-deep', deep.join(','));
      st.setProperty('--lg-tint-a', (g.tintAmt / 100 * .45).toFixed(3));
      const solid = (100 - g.transparency) / 100;                // 0 = clear glass, 1 = fully frosted
      // frosted, not opaque: a thin milky body + a white veil + fine grain, all sitting on a heavily blurred backdrop
      st.setProperty('--lg-body-a', (solid * .52).toFixed(3));
      st.setProperty('--lg-veil-a', (solid * .08).toFixed(3));
      st.setProperty('--lg-grain-img', grain(solid));
      st.setProperty('--lg-nav-a', Math.min(.1 + solid * .5, .6).toFixed(3));     // header keeps a little body so its text stays legible
      st.setProperty('--lg-blur', g.frost + 'px');
      st.setProperty('--lg-blur-nav', Math.round(g.frost * 1.25 + 6) + 'px');
      st.setProperty('--lg-refl', (g.reflect / 100).toFixed(2));
    }
  };
  window.Glass = Glass;
  Glass.apply();

  window.Theme = { get, set, list: THEMES };
  window.Prefs = Prefs;

  Prefs.apply();
  paint(get());
})();
