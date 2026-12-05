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
  const BAR = { dark: '#014165', light: '#e6f2f8', glass: '#012b46' };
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
    reset() { Object.keys(DEFAULTS).forEach((k) => store.del('pgc-' + k)); store.del('pgc-theme'); Prefs.apply(); paint('dark'); window.dispatchEvent(new CustomEvent('pgc:prefs', { detail: { key: '*' } })); },
    apply() {
      const size = Prefs.get('size');
      if (size === 'md') delete root.dataset.size; else root.dataset.size = size;
      if (Prefs.get('motion') === 'reduced') root.dataset.motion = 'reduced'; else delete root.dataset.motion;
      if (Prefs.get('streak') === 'off') root.dataset.streak = 'off'; else delete root.dataset.streak;
    }
  };

  window.Theme = { get, set, list: THEMES };
  window.Prefs = Prefs;

  Prefs.apply();
  paint(get());
})();
