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
//   * The page behind carries light (see theme.css): soft blue light pouring in from the sides of the screen,
//     each side a different shade. The glass bends it. (No bubbles, no beams or lines.)
//   * Every button, tab and card is jelly with the SAME spring as the media tab bar lens, and the header
//     gets its own sliding lens that flies to the link you touch.
//   * The header is not refracted, it is a frosted pane that follows the Transparency setting (theme.css).
//   * Everything is tunable live from Settings -> Liquid glass -> Customize (window.Glass, see theme.js).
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
  const SURFACES = '.dash-card,.modal-card,.attendance-card,.media-card,.yt-post,.yt-sheet,.quote-card,.card,.stats,.excom-card,.info-card,.step-card';
  // things that react to the pointer
  // every kind of control + the big cards
  const JELLY = 'button,.btn,[role=button],.btn-profile,.dash-card,.excom-card,.card,.step-card,.info-card,.ticket-item,.support-tab,.yt-chip,.mi-head,.theme-opt,.sw,.nav-toggle,.modal-close';
  // these run their own physics (media tab bar, video player, header lens)
  const NO_JELLY = '.yt-bar,.gp,.nav-links,.lg-tabs,[disabled],.nav-lens';
  const BIG = '.dash-card,.excom-card,.card,.step-card,.info-card,.mi-head,.ticket-item';
  const gset = () => (window.Glass ? window.Glass.get() : { frost: 20, refract: 100, jiggle: 100 });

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
    const isLens = elm.matches('.nav-lens');
    const g = gset(), ref = g.refract / 100, fr = g.frost / 10;       // customiser: refraction 1 = default; frost follows transparency
    if (isLens) return { bevel: clamp(small / 2.2, 8, 16), shift: 9 * ref, blur: 1, wobBase: 0.8, wobMax: 5 };
    return {
      bevel: clamp(small / 2.2, 10, isNav ? 22 : 34),
      shift: (isNav ? 16 : clamp(small / 5, 8, 24)) * ref,
      blur: (isNav ? 6 : isModal ? 3.2 : 2.6) * fr,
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
      const big = elm.matches(BIG);
      j = { sx: 1, sy: 1, vx: 0, vy: 0, tx: 1, ty: 1, big, mode: 'leave' };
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
      const k = j.big ? 300 : 360, c = j.big ? 24 : 20;          // small controls: exactly the media lens spring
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
    if (reduced() || elm.classList.contains('mt-open')) return;
    const jig = gset().jiggle / 100;
    if (jig <= 0) return;
    const j = jellyFor(elm), prev = j.mode;
    j.mode = mode;
    if (mode === 'hover') {
      j.tx = j.ty = 1 + (j.big ? 0.008 : 0.05) * jig;
      if (!j.big) {                                   // a little wobble on arrival / when you let go
        const rel = prev === 'press';
        j.vx += (rel ? 1.6 : 0.8) * jig; j.vy -= (rel ? 1.1 : 0.55) * jig;
      }
    } else if (mode === 'press') {                    // swells under the finger like the media lens (x1.17)
      j.tx = j.ty = j.big ? 1 - 0.008 * jig : 1 + 0.13 * jig;
    } else if (mode === 'stretch') { j.vx += vel * 0.4; j.vy -= vel * 0.25; }
    else {
      j.tx = j.ty = 1;
      if (!j.big && prev === 'press') { j.vx += 1.2 * jig; j.vy -= 0.8 * jig; }
    }
    kick();
  }

  /* ---------------------------------------------------------- pointer */
  let hot = null, sheenRaf = 0, px = 0, py = 0, pel = null;
  function closestFx(t) {
    if (!t || !t.closest) return null;
    let j = t.closest(JELLY);
    while (j && j.closest(NO_JELLY)) j = j.parentElement && j.parentElement.closest(JELLY);
    return j || t.closest(SURFACES) || t.closest('.nav-inner');
  }
  function onMove(e) {
    if (!enabled || e.pointerType === 'touch') return;
    const fx = closestFx(e.target);
    if (fx !== hot) {
      if (hot) { setJelly(hot, 'leave'); }
      hot = fx;
      if (hot) {
        if (hot.matches(JELLY) && !hot.closest(NO_JELLY)) setJelly(hot, 'hover');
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
    if (fx.matches(JELLY) && !fx.closest(NO_JELLY)) setJelly(fx, 'press');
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
    if (fx && fx.matches(JELLY) && !fx.closest(NO_JELLY)) setJelly(fx, e.pointerType === 'touch' ? 'leave' : 'hover');
  }
  function onLeaveDoc() { if (hot) { setJelly(hot, 'leave'); hot = null; } }

  /* ---------------------------------------------------------- coloured side light (replaces the old bubbles) */
  function ensureLight() {
    if (document.querySelector('.lq-light')) return;
    const host = document.querySelector('.bg') || document.body;
    const wrap = document.createElement('div');
    wrap.className = 'lq-light';
    wrap.setAttribute('aria-hidden', 'true');
    ['lq-side l', 'lq-side r', 'lq-side b', 'lq-side t'].forEach((c) => {
      const d = document.createElement('div'); d.className = c; wrap.appendChild(d);
    });
    host.appendChild(wrap);
  }

  /* ---------------------------------------------------------- header lens (same physics as the media tab bar) */
  const LZ = { x: 0, y: 0, w: 0, h: 0, s: 1, vx: 0, vy: 0, vw: 0, vh: 0, vs: 0 };       // centre, size, swell + velocities
  const LT = { x: 0, y: 0, w: 0, h: 0, s: 1 };                                             // targets
  let lens = null, lensWrap = null, lensRaf = 0, lensLast = 0, lensHover = null, lensTO = 0, lensRO = null, lensMO = null, lensBox = [0, 0];
  const lensH = {};
  function lensTarget() { return lensHover || (lensWrap && lensWrap.querySelector('a.active')); }
  function lensPlace(instant) {
    if (!lens || !lensWrap) return;
    const a = lensTarget();
    if (!a || !a.offsetWidth) { lens.classList.remove('on'); return; }
    const col = getComputedStyle(lensWrap).flexDirection === 'column';
    const px = col ? 0 : 14, py = col ? 0 : 4;
    const w = a.offsetWidth + px * 2, h = a.offsetHeight + py * 2;
    LT.x = a.offsetLeft - px + w / 2; LT.y = a.offsetTop - py + h / 2; LT.w = w; LT.h = h;
    if (lensBox[0] !== w || lensBox[1] !== h) {         // the box is the target size; scale carries the in-between sizes
      lensBox = [w, h];
      lens.style.width = w + 'px'; lens.style.height = h + 'px';
      const st = slabs.get(lens); if (st) sizeSlab(lens, st);
    }
    const first = !lens.classList.contains('on');
    lens.classList.add('on');
    if (instant || first || reduced()) { LZ.x = LT.x; LZ.y = LT.y; LZ.w = LT.w; LZ.h = LT.h; LZ.vx = LZ.vy = LZ.vw = LZ.vh = 0; lensPaint(); }
    else lensKick();
  }
  function lensPaint() {
    const sp = Math.hypot(LZ.vx, LZ.vy);
    const stretch = 1 + Math.min(sp / 2600, 0.22), squash = 1 - Math.min(sp / 7000, 0.07);
    const horiz = Math.abs(LZ.vx) >= Math.abs(LZ.vy);
    const sx = (LZ.w / lensBox[0]) * LZ.s * (horiz ? stretch : squash), sy = (LZ.h / lensBox[1]) * LZ.s * (horiz ? squash : stretch);
    lens.style.transform = `translate3d(${(LZ.x - lensBox[0] / 2).toFixed(2)}px,${(LZ.y - lensBox[1] / 2).toFixed(2)}px,0) scale(${sx.toFixed(4)},${sy.toFixed(4)})`;
    // the faster the lens moves, the more the glass rippling inside it
    const st = slabs.get(lens);
    if (st) { const wob = Math.min(sp / 90, 6) * (gset().jiggle / 100); st.filter.wob.setAttribute('scale', (st.wobBase + wob).toFixed(2)); }
  }
  function lensStep(dt) {
    const sp = (p, v, t, k, c) => { v += (-k * (p - t) - c * v) * dt; return [p + v * dt, v]; };
    [LZ.x, LZ.vx] = sp(LZ.x, LZ.vx, LT.x, 420, 25);
    [LZ.y, LZ.vy] = sp(LZ.y, LZ.vy, LT.y, 420, 25);
    [LZ.w, LZ.vw] = sp(LZ.w, LZ.vw, LT.w, 420, 25);
    [LZ.h, LZ.vh] = sp(LZ.h, LZ.vh, LT.h, 420, 25);
    [LZ.s, LZ.vs] = sp(LZ.s, LZ.vs, LT.s, 360, 20);
  }
  function lensFrame(now) {
    const dt = Math.min((now - lensLast) / 1000 || 0.016, 0.032); lensLast = now;
    lensStep(dt); lensPaint();
    const rest = Math.abs(LZ.x - LT.x) < .05 && Math.abs(LZ.y - LT.y) < .05 && Math.abs(LZ.w - LT.w) < .05 && Math.abs(LZ.h - LT.h) < .05 &&
      Math.abs(LZ.vx) + Math.abs(LZ.vy) + Math.abs(LZ.vw) + Math.abs(LZ.vh) < .5 && Math.abs(LZ.s - LT.s) < .001 && Math.abs(LZ.vs) < .01;
    if (rest) { LZ.x = LT.x; LZ.y = LT.y; LZ.w = LT.w; LZ.h = LT.h; LZ.s = LT.s; LZ.vx = LZ.vy = LZ.vw = LZ.vh = LZ.vs = 0; lensPaint(); lensRaf = 0; return; }
    lensRaf = requestAnimationFrame(lensFrame);
  }
  function lensKick() { if (!lensRaf) { lensLast = performance.now(); lensRaf = requestAnimationFrame(lensFrame); } }
  function lensSwell(on) { LT.s = on ? 1 + 0.17 * Math.min(gset().jiggle / 100, 1.5) : 1; if (reduced()) { LZ.s = LT.s; lensPaint(); } else lensKick(); }

  function setupLens() {
    lensWrap = document.querySelector('header.nav .nav-links');
    if (!lensWrap || lens) return;
    lens = document.createElement('span');
    lens.className = 'nav-lens'; lens.setAttribute('aria-hidden', 'true');
    lensWrap.insertBefore(lens, lensWrap.firstChild);
    if (canRefract) attach(lens);
    lensH.over = (e) => {
      if (e.pointerType === 'touch') return;
      const a = e.target.closest && e.target.closest('a');
      if (a && lensWrap.contains(a)) { lensHover = a; lensPlace(); }
    };
    lensH.leave = () => { if (lensHover) { lensHover = null; lensPlace(); } };
    lensH.down = (e) => {
      const a = e.target.closest && e.target.closest('a');
      if (!a || !lensWrap.contains(a)) return;
      clearTimeout(lensTO); lensHover = a; lensPlace(); lensSwell(true);
    };
    lensH.up = (e) => {
      lensSwell(false);
      if (e.pointerType === 'touch') { clearTimeout(lensTO); lensTO = setTimeout(() => { lensHover = null; lensPlace(); }, 420); }
    };
    lensWrap.addEventListener('pointerover', lensH.over);
    lensWrap.addEventListener('pointerleave', lensH.leave);
    lensWrap.addEventListener('pointerdown', lensH.down);
    document.addEventListener('pointerup', lensH.up);
    document.addEventListener('pointercancel', lensH.up);
    lensMO = new MutationObserver((m) => { if (m.some((r) => r.target !== lens)) lensPlace(); });   // 'active' moved
    lensMO.observe(lensWrap, { attributes: true, attributeFilter: ['class'], subtree: true });
    lensRO = new ResizeObserver(() => { lensBox = [0, 0]; lensPlace(true); });
    lensRO.observe(lensWrap);
    document.fonts && document.fonts.ready && document.fonts.ready.then(() => lensPlace(true));
    lensPlace(true);
  }
  function teardownLens() {
    if (!lens) return;
    cancelAnimationFrame(lensRaf); lensRaf = 0; clearTimeout(lensTO);
    lensWrap.removeEventListener('pointerover', lensH.over);
    lensWrap.removeEventListener('pointerleave', lensH.leave);
    lensWrap.removeEventListener('pointerdown', lensH.down);
    document.removeEventListener('pointerup', lensH.up);
    document.removeEventListener('pointercancel', lensH.up);
    lensMO && lensMO.disconnect(); lensRO && lensRO.disconnect();
    detach(lens); lens.remove(); lens = null; lensHover = null; lensBox = [0, 0]; LT.s = LZ.s = 1;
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

  /* ---------------------------------------------------------- customiser changed */
  let glassRaf = 0;
  function onGlass() {
    if (!enabled) return;
    cancelAnimationFrame(glassRaf);
    glassRaf = requestAnimationFrame(() => slabs.forEach((st, e) => { st.w = 0; sizeSlab(e, st); }));   // refraction / frost
  }

  /* ---------------------------------------------------------- public API */
  function enable() {
    if (enabled) return;
    enabled = true;
    root.classList.remove('lq-lite');
    ensureLight();
    if (canRefract) {
      ro = new ResizeObserver((entries) => entries.forEach((en) => {
        const st = slabs.get(en.target);
        if (!st) return;
        clearTimeout(st.rt);                              // cards animating their size: rebuild once they settle
        st.rt = setTimeout(() => sizeSlab(en.target, st), 90);
      }));
      document.fonts && document.fonts.ready && document.fonts.ready.then(() => slabs.forEach((st, e) => { st.w = 0; sizeSlab(e, st); }));
      scan(document.body);
      mo = new MutationObserver((muts) => muts.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && scan(n))));
      mo.observe(document.body, { childList: true, subtree: true });
    }
    setupLens();
    window.addEventListener('pgc:glass', onGlass);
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
    teardownLens();
    window.removeEventListener('pgc:glass', onGlass);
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

  window.Liquid = { enable, disable, canRefract, poke, refresh: onGlass, get enabled() { return enabled; } };
})();
