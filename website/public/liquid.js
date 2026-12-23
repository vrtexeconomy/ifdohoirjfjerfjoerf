// Liquid glass engine (used by the "Liquid glass" theme on every page).
//
// Optical Refraction (Chromium):
//   * Each glass slab gets an SVG displacement filter combining:
//     1. Snell's law convex meniscus bevel refraction at the curved edge
//     2. Subtle convex lens magnification across the interior
//     3. RGB chromatic dispersion at the curved rim
//     4. Noise-driven surface ripples triggered by pointer velocity, hover, and press
//   * Transparency 100% = crystal clear (0px blur, full refraction & dispersion).
//   * Transparency 0% = frosted glass (28px blur, 0px bend, luminous frost + crisp bevel rim).
//
// Real-Life Physics (All browsers):
//   * Volume-preserving damped spring squash & stretch on press, hover, and release
//   * Dynamic Fresnel specular reflection angle (--lg-ang) tracking pointer inertia
//   * Damped 3D perspective tilt on interactive buttons and controls
//   * Pointer-velocity liquid wake ripples
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const IOR = 1.52;
  const DISP = { r: 0.90, g: 1.0, b: 1.10 };
  const ua = navigator.userAgent || '';
  const canRefract = /Chrome\//.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
  const root = document.documentElement;

  const ATTACH_EXTRA = ',.nav-inner';
  const SURFACES = '.dash-card,.modal-card,.attendance-card,.media-card,.yt-post,.yt-sheet,.quote-card,.card,.stats,.excom-card,.info-card,.step-card';
  const JELLY = 'button,.btn,[role=button],.btn-profile,.dash-card,.excom-card,.card,.step-card,.info-card,.ticket-item,.support-tab,.yt-chip,.mi-head,.theme-opt,.sw,.nav-toggle,.modal-close';
  const NO_JELLY = '.yt-bar,.gp,.nav-links,.lg-tabs,[disabled],.nav-lens';
  const BIG = '.dash-card,.excom-card,.card,.step-card,.info-card,.mi-head,.ticket-item';
  const TILT_CTL = '.btn,.btn-nav,.btn-edit,.btn-attendance,.btn-cancel,.btn-absent,.support-tab,.yt-chip,.theme-opt,.modal-close';
  const gset = () => (window.Glass ? window.Glass.get() : { transparency: 100, frost: 0, bend: 1, refract: 100, jiggle: 100, glow: true });

  const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
  const reduced = () => root.dataset.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------------------------------------------------------- refraction maths
     Convex meniscus + squircle bevel profile (n = 1.52). Smoothly bends rays across the curved
     shoulder and adds gentle interior convex magnification. */
  const HB = 1.2;
  const PROF = [];
  let PMAX = 0;
  (function () {
    for (let i = 0; i <= 96; i++) {
      const u = i / 96, k = 1 - u;
      const q = Math.max(1 - Math.pow(k, 3.2), 1e-9);
      const f = Math.pow(q, 1 / 3.2);
      const df = Math.pow(k, 2.2) * Math.pow(q, 1 / 3.2 - 1);
      const th = Math.atan(HB * df);
      const dl = th - Math.asin(Math.sin(th) / IOR);
      const sh = HB * f * Math.tan(dl);
      PROF.push(sh);
      if (sh > PMAX) PMAX = sh;
    }
  })();
  function bevelBend(u) {
    if (u <= 0 || u >= 1) return 0;
    const t = u * 96, i = Math.min(95, Math.floor(t));
    return (PROF[i] + (PROF[i + 1] - PROF[i]) * (t - i)) / PMAX;
  }

  const mapCache = new Map();
  function buildMap(w, h, radius, bevel, magnify, sideBoost = 0) {
    const key = [w, h, Math.round(radius), Math.round(bevel), Math.round(magnify * 100), Math.round(sideBoost * 100)].join('x');
    if (mapCache.has(key)) return mapCache.get(key);
    if (mapCache.size > 80) mapCache.clear();
    const maxDim = (w > h * 3 && h < 120) ? 760 : 360;
    const k = Math.min(1, maxDim / Math.max(w, h));
    const cw = Math.max(12, Math.round(w * k)), ch = Math.max(12, Math.round(h * k));
    const c = document.createElement('canvas');
    c.width = cw; c.height = ch;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(cw, ch);
    const hw = cw / 2, hh = ch / 2;
    const r = Math.min(radius * k, hw, hh), bv = Math.max(3, bevel * k);
    const d = img.data;
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const px = x + 0.5 - hw, py = y + 0.5 - hh;
        const qx = Math.abs(px) - (hw - r), qy = Math.abs(py) - (hh - r);
        const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
        const inside = -(outside + Math.min(Math.max(qx, qy), 0) - r);
        let nx = 0, ny = 0;
        if (qx > 0 && qy > 0 && outside > 1e-6) { nx = Math.sign(px) * qx / outside; ny = Math.sign(py) * qy / outside; }
        else if (qx > qy) nx = Math.sign(px); else ny = Math.sign(py);
        const sideW = sideBoost > 0 ? nx * nx : 0;
        const bvEff = bv * (1 + sideBoost * sideW);
        const u = clamp(inside / bvEff, 0, 1);
        const mRim = bevelBend(u);
        const m = sideW > 0
          ? mRim * (1 - sideW * 0.55) + Math.max(mRim, Math.pow(1 - u, 1.45) * 0.88) * (sideW * 0.55)
          : mRim;
        const flat = u * u * (3 - 2 * u);
        const amp = sideBoost > 0 ? (0.72 + 0.28 * sideW) : 1;
        let vx = -nx * m * amp - (px / hw) * magnify * flat;
        let vy = -ny * m * amp - (py / hh) * magnify * flat;
        const i = (y * cw + x) * 4;
        d[i] = 128 + 127 * clamp(vx, -1, 1);
        d[i + 1] = 128 + 127 * clamp(vy, -1, 1);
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
    const noise = el('feTurbulence', { type: 'fractalNoise', baseFrequency: '0.011 0.016', numOctaves: '2', seed: String(seed), result: 'noise' });
    const wob = el('feDisplacementMap', { in: 'SourceGraphic', in2: 'noise', scale: '0', xChannelSelector: 'R', yChannelSelector: 'G', result: 'soft' });
    f.append(map, noise, wob);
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
  const slabs = new Map();
  let enabled = false;
  let ro = null, mo = null;

  function slabOptions(elm, w, h) {
    const small = Math.min(w, h);
    const isNav = elm.matches('.nav-inner');
    const isModal = elm.matches('.modal-card,.attendance-card');
    const g = gset();
    const t = clamp((g.transparency == null ? 100 : g.transparency) / 100, 0, 1);
    const solid = 1 - t;
    const bend = g.bend == null ? 1 : g.bend;
    const k = (g.refract / 100) * bend;
    const bevel = clamp(small / 1.85, 16, isNav ? 28 : 48);
    const frost = g.frost == null ? 0 : g.frost;
    const magnify = (isNav ? 0.09 : isModal ? 0.08 : 0.16) * clamp(k, 0, 1.8);
    return {
      bevel,
      magnify,
      sideBoost: isNav ? 0.45 : 0,
      shift: PMAX * bevel * (isNav ? 2.45 : 2.15) * k,
      k,
      blur: isNav ? frost * 1.1 + 3.8 : isModal ? frost * 1.05 : frost,
      sat: (1.48 + solid * 0.37).toFixed(2),
      bri: (1.01 + solid * 0.05).toFixed(2),
      wobBase: 0,
      wobMax: (isNav ? 9 : 16) * clamp(0.4 + 0.6 * (g.jiggle / 100), 0.25, 1.8)
    };
  }

  function sizeSlab(elm, st) {
    const w = elm.offsetWidth, h = elm.offsetHeight;
    if (!w || !h) return;
    const g = gset();
    const cfgKey = `${Math.round(w)}x${Math.round(h)}x${g.transparency}x${g.refract}x${g.jiggle}`;
    if (st.cfgKey === cfgKey) return;
    st.cfgKey = cfgKey;
    st.w = w; st.h = h;
    const cs = getComputedStyle(elm);
    const rad = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, w / 2, h / 2);
    const o = slabOptions(elm, w, h);
    Object.assign(st, { wobBase: o.wobBase, wobMax: o.wobMax });
    const F = st.filter;
    let val = '';
    const blurPart = o.blur > 0.1 ? `blur(${o.blur.toFixed(1)}px) ` : '';
    if (o.k > 0.015) {
      F.map.setAttribute('href', buildMap(w, h, rad, o.bevel, o.magnify, o.sideBoost));
      F.map.setAttribute('width', w); F.map.setAttribute('height', h);
      F.disp.r.setAttribute('scale', (o.shift * 2 * DISP.r).toFixed(2));
      F.disp.g.setAttribute('scale', (o.shift * 2 * DISP.g).toFixed(2));
      F.disp.b.setAttribute('scale', (o.shift * 2 * DISP.b).toFixed(2));
      F.wob.setAttribute('scale', st.wobBase.toFixed(2));
      val = `${blurPart}url(#${F.id}) saturate(${o.sat}) brightness(${o.bri})`;
    } else {
      val = `${blurPart}saturate(${o.sat}) brightness(${o.bri})`;
    }
    if (elm.matches('.nav-inner')) { elm.style.setProperty('--lq-bf', val); return; }
    elm.style.webkitBackdropFilter = val;
    elm.style.backdropFilter = val;
  }

  function attach(elm) {
    if (slabs.has(elm) || !canRefract || root.classList.contains('lq-lite')) return;
    const st = { w: 0, h: 0, cfgKey: '', amp: 0, phase: Math.random() * 6, wobBase: 0, wobMax: 14, filter: makeFilter(1 + Math.floor(Math.random() * 90)) };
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
    elm.style.removeProperty('--lq-bf');
    slabs.delete(elm);
  }
  function scan(node) {
    if (!canRefract) return;
    const sel = SURFACES + ATTACH_EXTRA;
    if (node.matches && node.matches(sel)) attach(node);
    if (node.querySelectorAll) node.querySelectorAll(sel).forEach(attach);
  }

  /* ---------------------------------------------------------- physics loop (ripples + jelly + 3D tilt + Fresnel rim) */
  const jelly = new Map();
  const live = new Set();
  let raf = 0, last = 0;

  function jellyFor(elm) {
    let j = jelly.get(elm);
    if (!j) {
      const big = elm.matches(BIG);
      const tiltable = elm.matches(TILT_CTL);
      j = { sx: 1, sy: 1, vx: 0, vy: 0, tx: 1, ty: 1, rx: 0, ry: 0, vrx: 0, vry: 0, trx: 0, try_: 0, ang: 135, vang: 0, tang: 135, big, tiltable, mode: 'leave' };
      jelly.set(elm, j);
    }
    return j;
  }
  function kick() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); } }
  function loop(now) {
    const dt = Math.min((now - last) / 1000 || 0.016, 0.034);
    last = now;

    // Surface ripples on glass slabs
    live.forEach((elm) => {
      const st = slabs.get(elm);
      if (!st) { live.delete(elm); return; }
      st.amp *= Math.exp(-dt * 2.1);
      st.phase += dt * (2.2 + st.amp * 8.5);
      const s = st.wobBase + st.amp * st.wobMax * (0.65 + 0.35 * Math.sin(st.phase * 3.6));
      st.filter.wob.setAttribute('scale', s.toFixed(2));
      st.filter.noise.setAttribute('baseFrequency',
        `${(0.010 + 0.005 * Math.sin(st.phase)).toFixed(4)} ${(0.015 + 0.005 * Math.cos(st.phase * 0.85)).toFixed(4)}`);
      if (st.amp < 0.01) { st.amp = 0; st.filter.wob.setAttribute('scale', st.wobBase.toFixed(2)); live.delete(elm); }
    });

    // Damped spring physics (squash/stretch + 3D tilt + Fresnel specular angle)
    let moving = live.size > 0;
    jelly.forEach((j, elm) => {
      const k = j.big ? 280 : 350, c = j.big ? 21 : 19;
      j.vx += (-k * (j.sx - j.tx) - c * j.vx) * dt; j.sx += j.vx * dt;
      j.vy += (-k * (j.sy - j.ty) - c * j.vy) * dt; j.sy += j.vy * dt;
      j.vrx += (-240 * (j.rx - j.trx) - 22 * j.vrx) * dt; j.rx += j.vrx * dt;
      j.vry += (-240 * (j.ry - j.try_) - 22 * j.vry) * dt; j.ry += j.vry * dt;
      j.vang += (-180 * (j.ang - j.tang) - 20 * j.vang) * dt; j.ang += j.vang * dt;

      const settled =
        Math.abs(j.sx - j.tx) < 0.0004 && Math.abs(j.sy - j.ty) < 0.0004 &&
        Math.abs(j.vx) < 0.01 && Math.abs(j.vy) < 0.01 &&
        Math.abs(j.rx - j.trx) < 0.02 && Math.abs(j.ry - j.try_) < 0.02 &&
        Math.abs(j.vrx) < 0.2 && Math.abs(j.vry) < 0.2 &&
        Math.abs(j.ang - j.tang) < 0.15 && Math.abs(j.vang) < 1;

      if (settled) {
        j.sx = j.tx; j.sy = j.ty; j.vx = j.vy = 0;
        j.rx = j.trx; j.ry = j.try_; j.vrx = j.vry = 0;
        j.ang = j.tang; j.vang = 0;
        elm.style.scale = (j.tx === 1 && j.ty === 1) ? '' : `${j.tx} ${j.ty}`;
        if (j.tiltable) {
          elm.style.transform = (j.rx === 0 && j.ry === 0) ? '' : `perspective(560px) rotateX(${j.rx.toFixed(2)}deg) rotateY(${j.ry.toFixed(2)}deg)`;
        }
        if (j.ang === 135 && j.tx === 1 && j.ty === 1) {
          elm.style.removeProperty('--lg-ang');
          jelly.delete(elm);
        } else {
          elm.style.setProperty('--lg-ang', j.ang.toFixed(1) + 'deg');
        }
      } else {
        elm.style.scale = `${j.sx.toFixed(4)} ${j.sy.toFixed(4)}`;
        if (j.tiltable) {
          elm.style.transform = `perspective(560px) rotateX(${j.rx.toFixed(2)}deg) rotateY(${j.ry.toFixed(2)}deg)`;
        }
        elm.style.setProperty('--lg-ang', j.ang.toFixed(1) + 'deg');
        moving = true;
      }
    });
    raf = moving ? requestAnimationFrame(loop) : 0;
  }

  function poke(elm, amt) {
    const st = slabs.get(elm);
    if (!st || reduced() || root.classList.contains('lq-lite')) return;
    const bend = gset().bend == null ? 1 : gset().bend;
    const ref = clamp((gset().refract / 100) * (0.35 + 0.65 * bend), 0, 1.8);
    if (ref <= 0.02) return;
    st.amp = Math.min(1.6, st.amp + amt * ref);
    live.add(elm); kick();
  }

  function setJelly(elm, mode, vel) {
    if (reduced() || elm.classList.contains('mt-open')) return;
    const jig = gset().jiggle / 100;
    if (jig <= 0) return;
    const j = jellyFor(elm), prev = j.mode;
    j.mode = mode;
    if (mode === 'hover') {
      j.tx = j.ty = 1 + (j.big ? 0.015 : 0.045) * jig;
      if (!j.big) {
        const rel = prev === 'press';
        j.vx += (rel ? 1.8 : 0.9) * jig; j.vy -= (rel ? 1.3 : 0.65) * jig;
      } else {
        j.vx += 0.35 * jig; j.vy -= 0.25 * jig;
      }
    } else if (mode === 'press') {
      // Volume-preserving squash & stretch impact
      if (j.big) {
        j.tx = 1 + 0.010 * jig;
        j.ty = 1 - 0.014 * jig;
      } else {
        j.tx = 1 + 0.11 * jig;
        j.ty = 1 + 0.07 * jig;
      }
      j.vx += 0.9 * jig; j.vy -= 0.9 * jig;
    } else if (mode === 'stretch') {
      j.vx += vel * 0.45; j.vy -= vel * 0.28;
    } else {
      j.tx = j.ty = 1;
      j.trx = 0; j.try_ = 0; j.tang = 135;
      if (prev === 'press') {
        const k = j.big ? 0.55 : 1.4;
        j.vx += k * jig; j.vy -= k * 0.7 * jig;
      }
    }
    kick();
  }

  /* ---------------------------------------------------------- pointer */
  let hot = null, sheenRaf = 0, px = 0, py = 0, lastPx = 0, lastPy = 0, glowEls = [];
  function closestFx(t) {
    if (!t || !t.closest) return null;
    let j = t.closest(JELLY);
    while (j && j.closest(NO_JELLY)) j = j.parentElement && j.parentElement.closest(JELLY);
    return j || t.closest(SURFACES) || t.closest('.nav-inner');
  }

  const glowMap = new Map();
  let glowRaf = 0;
  function glowTo(elm, t) {
    let g = glowMap.get(elm);
    if (!g) { if (!t) return; g = { v: 0, t: 0 }; glowMap.set(elm, g); }
    g.t = t;
    if (!glowRaf) glowRaf = requestAnimationFrame(glowLoop);
  }
  function glowLoop() {
    glowRaf = 0;
    let more = false;
    glowMap.forEach((g, elm) => {
      g.v += (g.t - g.v) * 0.2;
      if (Math.abs(g.t - g.v) < 0.012) g.v = g.t;
      if (g.v === 0 && g.t === 0) { glowMap.delete(elm); elm.style.removeProperty('--gl'); return; }
      elm.style.setProperty('--gl', g.v.toFixed(3));
      if (g.v !== g.t) more = true;
    });
    if (more) glowRaf = requestAnimationFrame(glowLoop);
  }
  function setGlow(list) {
    glowEls.forEach((e) => { if (list.indexOf(e) < 0) glowTo(e, 0); });
    list.forEach((e) => { if (glowEls.indexOf(e) < 0) glowTo(e, 1); });
    glowEls = list;
  }
  function glowOn() { return gset().glow !== false; }

  function onMove(e) {
    if (!enabled || e.pointerType === 'touch') return;
    const fx = closestFx(e.target);
    if (fx !== hot) {
      if (hot) { setJelly(hot, 'leave'); }
      hot = fx;
      if (hot) {
        if (hot.matches(JELLY) && !hot.closest(NO_JELLY)) setJelly(hot, 'hover');
        const slab = hot.matches(SURFACES) ? hot : hot.closest(SURFACES);
        if (slab) poke(slab, hot === slab ? 0.65 : 0.35);
      }
      const list = [];
      if (hot && glowOn()) {
        list.push(hot);
        const host = hot.closest(SURFACES + ATTACH_EXTRA);
        if (host && host !== hot) list.push(host);
      }
      setGlow(list);
    }

    const speed = Math.hypot(e.clientX - lastPx, e.clientY - lastPy);
    lastPx = e.clientX; lastPy = e.clientY;
    px = e.clientX; py = e.clientY;

    if (!sheenRaf) sheenRaf = requestAnimationFrame(() => {
      sheenRaf = 0;
      const jig = gset().jiggle / 100;
      glowEls.forEach((el) => {
        const r = el.getBoundingClientRect();
        el.style.setProperty('--mx', (px - r.left).toFixed(0) + 'px');
        el.style.setProperty('--my', (py - r.top).toFixed(0) + 'px');
      });
      if (hot && !reduced() && jig > 0) {
        const r = hot.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          const nx = clamp(((px - r.left) / r.width) * 2 - 1, -1, 1);
          const ny = clamp(((py - r.top) / r.height) * 2 - 1, -1, 1);
          const j = jellyFor(hot);
          j.tang = 135 + nx * 24 - ny * 18;
          if (j.tiltable) {
            j.trx = -ny * 4.5 * clamp(jig, 0, 1.5);
            j.try_ = nx * 4.5 * clamp(jig, 0, 1.5);
          }
          kick();
        }
      }
      // Subtle liquid wake ripple when sweeping swiftly across a glass slab
      if (hot && speed > 18) {
        const slab = hot.matches(SURFACES + ATTACH_EXTRA) ? hot : hot.closest(SURFACES + ATTACH_EXTRA);
        if (slab) poke(slab, clamp(speed / 260, 0.04, 0.22));
      }
    });
  }
  function onDown(e) {
    if (!enabled) return;
    const fx = closestFx(e.target);
    if (!fx) return;
    if (fx.matches(JELLY) && !fx.closest(NO_JELLY)) setJelly(fx, 'press');
    const slab = fx.matches(SURFACES + ATTACH_EXTRA) ? fx : fx.closest(SURFACES + ATTACH_EXTRA);
    if (slab) poke(slab, 1.0);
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
  function onLeaveDoc() { if (hot) { setJelly(hot, 'leave'); hot = null; } setGlow([]); }

  /* ---------------------------------------------------------- coloured light & caustic orbs */
  function ensureLight() {
    if (document.querySelector('.lq-light')) return;
    const host = document.querySelector('.bg') || document.body;
    const wrap = document.createElement('div');
    wrap.className = 'lq-light';
    wrap.setAttribute('aria-hidden', 'true');
    ['lq-side l', 'lq-side r', 'lq-side b', 'lq-side t', 'lq-orb a', 'lq-orb b', 'lq-orb c'].forEach((c) => {
      const d = document.createElement('div'); d.className = c; wrap.appendChild(d);
    });
    host.appendChild(wrap);
  }

  /* ---------------------------------------------------------- header bubble (see nav-pill.js) */
  function setupLens() { if (window.NavPill) window.NavPill.enable(); }
  function teardownLens() { if (window.NavPill) window.NavPill.disable(); }

  /* ---------------------------------------------------------- fps guard: only trigger on severely struggling GPUs */
  let guardRaf = 0;
  function guard() {
    cancelAnimationFrame(guardRaf);
    let frames = 0, t0 = 0, slow = 0, ok = 0;
    const tick = (t) => {
      if (!enabled) return;
      if (document.hidden) { t0 = 0; frames = 0; guardRaf = requestAnimationFrame(tick); return; }
      if (!t0) { t0 = t; guardRaf = requestAnimationFrame(tick); return; }
      frames++;
      if (t - t0 >= 2500) {
        const fps = (frames * 1000) / (t - t0);
        t0 = t; frames = 0;
        if (fps < 14) { ok = 0; if (++slow >= 4) { lite(); return; } }
        else { slow = 0; if (++ok >= 2) return; }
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
    if (!glowOn()) setGlow([]);
    cancelAnimationFrame(glassRaf);
    glassRaf = requestAnimationFrame(() => slabs.forEach((st, e) => { st.cfgKey = ''; sizeSlab(e, st); }));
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
        cancelAnimationFrame(st.rt);
        st.rt = requestAnimationFrame(() => { st.cfgKey = ''; sizeSlab(en.target, st); });
      }));
      document.fonts && document.fonts.ready && document.fonts.ready.then(() => slabs.forEach((st, e) => { st.cfgKey = ''; sizeSlab(e, st); }));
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
  function refreshCard(elm) {
    if (!enabled || !canRefract || !elm) return;
    if (elm.matches && elm.matches(SURFACES + ATTACH_EXTRA)) {
      if (!slabs.has(elm)) attach(elm);
      const st = slabs.get(elm);
      if (st) { st.cfgKey = ''; sizeSlab(elm, st); }
    }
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
    jelly.forEach((j, e) => {
      e.style.scale = '';
      if (j.tiltable) e.style.transform = '';
      e.style.removeProperty('--lg-ang');
    });
    jelly.clear(); live.clear();
    hot = null; setGlow([]);
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerdown', onDown);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointerleave', onLeaveDoc);
    root.classList.remove('lq-lite');
  }

  window.Liquid = { enable, disable, canRefract, poke, refresh: onGlass, refreshCard, get enabled() { return enabled; } };
})();
