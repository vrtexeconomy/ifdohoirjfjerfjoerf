// Liquid glass engine (used by the "Liquid glass" theme on every page).
//
// Glass (what the media tab bar already does)
//   Chromium really refracts whatever is behind a slab: an SVG displacement map is used as a
//   backdrop-filter. The bend at the rim follows Snell's law for a rounded bevel and red/green/blue
//   bend by slightly different amounts, which gives the thin rainbow fringe.
//
// Liquid (what was missing - flat glass does not move)
//   * A second, noise driven displacement sits in front of the rim map. At rest it is a faint
//     swell; when you touch a slab it is hit with an impulse and rings like a disturbed puddle.
//   * Slabs are jelly: they squash, stretch and wobble back on a spring when pressed or hovered.
//   * A specular sheen follows the pointer, like a light skating over a wet surface.
//   * The page behind is alive too (see theme.css): drifting colour pools and droplets that the
//     glass bends, so you can see the liquid through it.
//
// Safari / Firefox cannot refract the backdrop; they get frosted + tinted glass and every other
// liquid effect.
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const IOR = 1.5;
  const DISP = { r: 0.84, g: 1.0, b: 1.16 };
  const ua = navigator.userAgent || '';
  const canRefract = /Chrome\//.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
  const root = document.documentElement;

  // slabs that get real refraction
  const SURFACES = '.nav-inner,.dash-card,.modal-card,.attendance-card,.media-card,.yt-post,.yt-sheet,.quote-card,.card,.stats,.excom-card,.info-card,.step-card';
  // things that react to the pointer
  const JELLY = '.btn,.btn-profile,.dash-card,.excom-card,.card,.step-card,.info-card,.ticket-item,.support-tab,.yt-chip,.mi-head';
  const NO_JELLY_BIG = '.modal-card,.attendance-card,.nav-inner,.stats,.quote-card';

  const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
  const reduced = () => root.dataset.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------------------------------------------------------- refraction maths */
  function bevelBend(u) {
    if (u <= 0 || u >= 1) return 0;
    const k = 1 - u;
    const h = Math.sqrt(1 - k * k);
    const theta = Math.atan(k / h);
    const delta = theta - Math.asin(Math.sin(theta) / IOR);
    return Math.tan(delta) * h / 0.23;
  }

  const mapCache = new Map();
  function buildMap(w, h, radius, bevel) {
    const key = [w, h, Math.round(radius), Math.round(bevel)].join('x');
    if (mapCache.has(key)) return mapCache.get(key);
    // the map is smooth, so it is built small and stretched by feImage
    const k = Math.min(1, 200 / Math.max(w, h));
    const cw = Math.max(8, Math.round(w * k)), ch = Math.max(8, Math.round(h * k));
    const c = document.createElement('canvas');
    c.width = cw; c.height = ch;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(cw, ch);
    const hw = cw / 2, hh = ch / 2;
    const r = Math.min(radius * k, hw, hh), bv = Math.max(2, bevel * k);
    const d = img.data;
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const px = x + 0.5 - hw, py = y + 0.5 - hh;
        const qx = Math.abs(px) - (hw - r), qy = Math.abs(py) - (hh - r);
        const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
        const inside = -(outside + Math.min(Math.max(qx, qy), 0) - r);
        let nx = 0, ny = 0;
        if (qx > 0 && qy > 0) { nx = Math.sign(px) * qx / outside; ny = Math.sign(py) * qy / outside; }
        else if (qx > qy) nx = Math.sign(px); else ny = Math.sign(py);
        const m = bevelBend(clamp(inside / bv, 0, 1));
        const i = (y * cw + x) * 4;
        d[i] = 128 + 127 * clamp(-nx * m, -1, 1);
        d[i + 1] = 128 + 127 * clamp(-ny * m, -1, 1);
        d[i + 2] = 128; d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const url = c.toDataURL();
    mapCache.set(key, url);
    return url;
  }

  /* ---------------------------------------------------------- SVG filter per slab */
  let defs = null;
  function ensureDefs() {
    if (defs) return defs;
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('width', '0'); svg.setAttribute('height', '0');
    svg.style.cssText = 'position:absolute;width:0;height:0;pointer-events:none';
    defs = document.createElementNS(NS, 'defs');
    svg.appendChild(defs);
    document.body.appendChild(svg);
    return defs;
  }
  const el = (tag, attrs) => {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  };
  let uid = 0;
  function makeFilter(seed) {
    const id = 'lq-f' + (++uid);
    const f = el('filter', { id, x: '0', y: '0', width: '1', height: '1', 'color-interpolation-filters': 'sRGB' });
    const map = el('feImage', { href: '', x: '0', y: '0', width: '10', height: '10', preserveAspectRatio: 'none', result: 'map' });
    const noise = el('feTurbulence', { type: 'fractalNoise', baseFrequency: '0.009 0.014', numOctaves: '2', seed: String(seed), result: 'noise' });
    const blur = el('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: '0.6', result: 'soft0' });
    const wob = el('feDisplacementMap', { in: 'soft0', in2: 'noise', scale: '0', xChannelSelector: 'R', yChannelSelector: 'G', result: 'soft' });
    f.append(map, noise, blur, wob);
    const mats = {
      r: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
      g: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
      b: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0'
    };
    const disp = {};
    for (const ch of ['r', 'g', 'b']) {
      disp[ch] = el('feDisplacementMap', { in: 'soft', in2: 'map', scale: '1', xChannelSelector: 'R', yChannelSelector: 'G', result: 'd' + ch });
      f.append(disp[ch], el('feColorMatrix', { in: 'd' + ch, type: 'matrix', values: mats[ch], result: 'c' + ch }));
    }
    f.append(el('feBlend', { in: 'cr', in2: 'cg', mode: 'screen', result: 'rg' }), el('feBlend', { in: 'rg', in2: 'cb', mode: 'screen' }));
    ensureDefs().appendChild(f);
    return { id, f, map, noise, wob, disp };
  }

  /* ---------------------------------------------------------- attached slabs */
  const slabs = new Map();      // element -> state
  let enabled = false;
  let ro = null, mo = null;

  function slabOptions(elm, w, h) {
    const small = Math.min(w, h);
    const isNav = elm.matches('.nav-inner');
    const isModal = elm.matches('.modal-card,.attendance-card');
    return {
      bevel: clamp(small / 2.2, 10, isNav ? 22 : 34),
      shift: isNav ? 16 : clamp(small / 5, 8, 24),
      blur: isNav ? 6 : isModal ? 4 : 2,
      wobBase: isNav ? 1.4 : 2.4,
      wobMax: isNav ? 8 : 14
    };
  }

  function sizeSlab(elm, st) {
    const w = elm.offsetWidth, h = elm.offsetHeight;
    if (!w || !h || (Math.abs(w - st.w) < 1 && Math.abs(h - st.h) < 1)) return;
    st.w = w; st.h = h;
    const cs = getComputedStyle(elm);
    const rad = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, w / 2, h / 2);
    const o = slabOptions(elm, w, h);
    Object.assign(st, { wobBase: o.wobBase, wobMax: o.wobMax });
    const F = st.filter;
    F.map.setAttribute('href', buildMap(w, h, rad, o.bevel));
    F.map.setAttribute('width', w); F.map.setAttribute('height', h);
    F.disp.r.setAttribute('scale', (o.shift * 2 * DISP.r).toFixed(2));
    F.disp.g.setAttribute('scale', (o.shift * 2 * DISP.g).toFixed(2));
    F.disp.b.setAttribute('scale', (o.shift * 2 * DISP.b).toFixed(2));
    F.wob.setAttribute('scale', st.wobBase.toFixed(2));
    const val = `url(#${F.id}) blur(${o.blur}px) saturate(1.55) brightness(.95)`;
    elm.style.webkitBackdropFilter = val;
    elm.style.backdropFilter = val;
  }

  function attach(elm) {
    if (slabs.has(elm) || !canRefract || root.classList.contains('lq-lite')) return;
    const st = { w: 0, h: 0, amp: 0, phase: Math.random() * 6, wobBase: 2, wobMax: 12, filter: makeFilter(1 + Math.floor(Math.random() * 90)) };
    slabs.set(elm, st);
    ro.observe(elm);
    sizeSlab(elm, st);
  }
  function detach(elm) {
    const st = slabs.get(elm);
    if (!st) return;
    ro && ro.unobserve(elm);
    st.filter.f.remove();
    elm.style.backdropFilter = '';
    elm.style.webkitBackdropFilter = '';
    slabs.delete(elm);
  }
  function scan(node) {
    if (!canRefract) return;
    if (node.matches && node.matches(SURFACES)) attach(node);
    if (node.querySelectorAll) node.querySelectorAll(SURFACES).forEach(attach);
  }

  /* ---------------------------------------------------------- animation loop (wobble + jelly) */
  const jelly = new Map();       // element -> spring state
  const live = new Set();        // slabs currently rippling
  let raf = 0, last = 0;

  function jellyFor(elm) {
    let j = jelly.get(elm);
    if (!j) {
      const big = elm.matches('.dash-card,.excom-card,.card,.step-card,.info-card,.mi-head,.ticket-item');
      j = { sx: 1, sy: 1, vx: 0, vy: 0, tx: 1, ty: 1, hover: big ? 1.008 : 1.045, press: big ? 0.992 : 0.94, big };
      jelly.set(elm, j);
    }
    return j;
  }
  function kick() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); } }
  function loop(now) {
    const dt = Math.min((now - last) / 1000 || 0.016, 0.034);
    last = now;
    // ripple on slabs
    live.forEach((elm) => {
      const st = slabs.get(elm);
      if (!st) { live.delete(elm); return; }
      st.amp *= Math.exp(-dt * 2.4);
      st.phase += dt * (1.6 + st.amp * 7);
      const s = st.wobBase + st.amp * st.wobMax * (0.7 + 0.3 * Math.sin(st.phase * 3.3));
      st.filter.wob.setAttribute('scale', s.toFixed(2));
      st.filter.noise.setAttribute('baseFrequency',
        `${(0.009 + 0.004 * Math.sin(st.phase)).toFixed(4)} ${(0.014 + 0.004 * Math.cos(st.phase * 0.8)).toFixed(4)}`);
      if (st.amp < 0.012) { st.amp = 0; st.filter.wob.setAttribute('scale', st.wobBase.toFixed(2)); live.delete(elm); }
    });
    // jelly springs (under-damped, so they overshoot and settle like a drop)
    let moving = live.size > 0;
    jelly.forEach((j, elm) => {
      const k = j.big ? 300 : 380, c = j.big ? 24 : 15;
      j.vx += (-k * (j.sx - j.tx) - c * j.vx) * dt; j.sx += j.vx * dt;
      j.vy += (-k * (j.sy - j.ty) - c * j.vy) * dt; j.sy += j.vy * dt;
      const settled = Math.abs(j.sx - j.tx) < 0.0004 && Math.abs(j.sy - j.ty) < 0.0004 && Math.abs(j.vx) < 0.01 && Math.abs(j.vy) < 0.01;
      if (settled) {
        j.sx = j.tx; j.sy = j.ty; j.vx = j.vy = 0;
        elm.style.scale = (j.tx === 1 && j.ty === 1) ? '' : `${j.tx} ${j.ty}`;
        if (j.tx === 1 && j.ty === 1) jelly.delete(elm);
      } else { elm.style.scale = `${j.sx.toFixed(4)} ${j.sy.toFixed(4)}`; moving = true; }
    });
    raf = moving ? requestAnimationFrame(loop) : 0;
  }
  function poke(elm, amt) {
    const st = slabs.get(elm);
    if (!st || reduced() || root.classList.contains('lq-lite')) return;
    st.amp = Math.min(1.5, st.amp + amt);
    live.add(elm); kick();
  }
  function setJelly(elm, mode, vel) {
    if (reduced()) return;
    const j = jellyFor(elm);
    if (mode === 'hover') { j.tx = j.hover; j.ty = j.hover; }
    else if (mode === 'press') { j.tx = j.press * (j.big ? 1 : 1.03); j.ty = j.press; }
    else if (mode === 'stretch') { j.vx += vel * 0.4; j.vy -= vel * 0.25; }
    else { j.tx = 1; j.ty = 1; }
    kick();
  }

  /* ---------------------------------------------------------- pointer */
  let hot = null, sheenRaf = 0, px = 0, py = 0, pel = null;
  function closestFx(t) {
    if (!t || !t.closest) return null;
    return t.closest(JELLY) || t.closest(SURFACES);
  }
  function onMove(e) {
    if (!enabled || e.pointerType === 'touch') return;
    const fx = closestFx(e.target);
    if (fx !== hot) {
      if (hot) { setJelly(hot, 'leave'); }
      hot = fx;
      if (hot) {
        if (hot.matches(JELLY)) setJelly(hot, 'hover');
        const slab = hot.matches(SURFACES) ? hot : hot.closest(SURFACES);
        if (slab) poke(slab, hot === slab ? 0.55 : 0.3);
      }
    }
    if (hot) {
      pel = hot; px = e.clientX; py = e.clientY;
      if (!sheenRaf) sheenRaf = requestAnimationFrame(() => {
        sheenRaf = 0;
        if (!pel) return;
        const r = pel.getBoundingClientRect();
        pel.style.setProperty('--mx', (px - r.left).toFixed(0) + 'px');
        pel.style.setProperty('--my', (py - r.top).toFixed(0) + 'px');
      });
    }
  }
  function onDown(e) {
    if (!enabled) return;
    const fx = closestFx(e.target);
    if (!fx) return;
    if (fx.matches(JELLY)) setJelly(fx, 'press');
    const slab = fx.matches(SURFACES) ? fx : fx.closest(SURFACES);
    if (slab) poke(slab, 0.9);
    if (fx.matches('.btn') && !reduced()) {
      const r = fx.getBoundingClientRect();
      const rip = document.createElement('span');
      rip.className = 'lq-ripple';
      rip.style.left = (e.clientX - r.left) + 'px';
      rip.style.top = (e.clientY - r.top) + 'px';
      fx.appendChild(rip);
      setTimeout(() => rip.remove(), 850);
    }
  }
  function onUp(e) {
    if (!enabled) return;
    const fx = closestFx(e.target);
    if (fx && fx.matches(JELLY)) setJelly(fx, e.pointerType === 'touch' ? 'leave' : 'hover');
  }
  function onLeaveDoc() { if (hot) { setJelly(hot, 'leave'); hot = null; } }

  /* ---------------------------------------------------------- backdrop layer */
  function ensureBlobs() {
    if (document.querySelector('.lq-blobs')) return;
    const host = document.querySelector('.bg') || document.body;
    const wrap = document.createElement('div');
    wrap.className = 'lq-blobs';
    wrap.setAttribute('aria-hidden', 'true');
    ['lq-blob lq-b1', 'lq-blob lq-b2', 'lq-blob lq-b3', 'lq-blob lq-b4',
      'lq-drop lq-d1', 'lq-drop lq-d2', 'lq-drop lq-d3', 'lq-drop lq-d4', 'lq-drop lq-d5'].forEach((c) => {
      const d = document.createElement('div'); d.className = c; wrap.appendChild(d);
    });
    host.appendChild(wrap);
  }

  /* ---------------------------------------------------------- fps guard: weak GPUs fall back to frosted glass */
  let guardRaf = 0;
  function guard() {
    cancelAnimationFrame(guardRaf);
    let frames = 0, t0 = 0, slow = 0, ok = 0;
    const tick = (t) => {
      if (!enabled) return;
      if (document.hidden) { t0 = 0; frames = 0; guardRaf = requestAnimationFrame(tick); return; }
      if (!t0) { t0 = t; guardRaf = requestAnimationFrame(tick); return; }
      frames++;
      if (t - t0 >= 2200) {
        const fps = (frames * 1000) / (t - t0);
        t0 = t; frames = 0;
        if (fps < 30) { ok = 0; if (++slow >= 2) { lite(); return; } }
        else { slow = 0; if (++ok >= 2) return; }   // healthy: stop measuring
      }
      guardRaf = requestAnimationFrame(tick);
    };
    guardRaf = requestAnimationFrame(tick);
  }
  function lite() {
    root.classList.add('lq-lite');
    Array.from(slabs.keys()).forEach(detach);
  }

  /* ---------------------------------------------------------- public API */
  function enable() {
    if (enabled) return;
    enabled = true;
    root.classList.remove('lq-lite');
    ensureBlobs();
    if (canRefract) {
      ro = new ResizeObserver((entries) => entries.forEach((en) => {
        const st = slabs.get(en.target);
        if (st) sizeSlab(en.target, st);
      }));
      document.fonts && document.fonts.ready && document.fonts.ready.then(() => slabs.forEach((st, e) => { st.w = 0; sizeSlab(e, st); }));
      scan(document.body);
      mo = new MutationObserver((muts) => muts.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && scan(n))));
      mo.observe(document.body, { childList: true, subtree: true });
    }
    document.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerdown', onDown, { passive: true });
    document.addEventListener('pointerup', onUp, { passive: true });
    document.addEventListener('pointerleave', onLeaveDoc);
    guard();
  }
  function disable() {
    if (!enabled) return;
    enabled = false;
    cancelAnimationFrame(guardRaf);
    mo && mo.disconnect(); mo = null;
    Array.from(slabs.keys()).forEach(detach);
    ro && ro.disconnect(); ro = null;
    jelly.forEach((j, e) => { e.style.scale = ''; }); jelly.clear(); live.clear();
    hot = null;
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerdown', onDown);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointerleave', onLeaveDoc);
    root.classList.remove('lq-lite');
  }

  window.Liquid = { enable, disable, canRefract, poke, get enabled() { return enabled; } };
})();
