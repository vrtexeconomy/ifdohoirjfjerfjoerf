// Header bubble for the "Liquid glass" theme: real curved glass droplet + mercury bud physics.
//
//   * Follows ALL Liquid Glass settings live (Transparency, Tint colour/strength, Refraction, Hover glow, Jiggle):
//     - 0% Transparency: Frosted glass bubble (heavy blur, luminous frost, crisp diagonal bevel rim, no distortion)
//     - 100% Transparency: Crystal-clear liquid glass with gentle, legibility-safe SDF rim refraction
//     - Jiggle scales spring overshoot, stretch/squash, and press swell
//     - Hover glow adds a soft pointer-tracking light inside the bubble
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const root = document.documentElement;
  const ua = navigator.userAgent || '';
  const canRefract = /Chrome\//.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
  const PADX = 44, PADY = 26;
  const reduced = () => root.dataset.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
  const sstep = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const gset = () => (window.Glass ? window.Glass.get() : { transparency: 100, frost: 0, bend: 1, refract: 100, jiggle: 100, glow: true });

  /*GEOM-START*/
  function sdPill(px, py, hx, hy) {
    const r = Math.min(hx, hy);
    const qx = Math.abs(px) - (hx - r), qy = Math.abs(py) - (hy - r);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  }
  function outline(shapes, reach, ox, oy, out) {
    const n = shapes.length;
    if (!n) return '';
    const s0 = shapes[0], s1 = shapes[1];
    const KF0 = 14;
    let KF = KF0, rod = false, xc = 0, half = 0, tnMax = 0, hyMin = 0;
    if (n > 1 && reach > 1) {
      const L = s0.cx <= s1.cx ? s0 : s1, R = L === s0 ? s1 : s0;
      const gL = L.cx + L.hx, gR = R.cx - R.hx, G = gR - gL;
      hyMin = Math.min(s0.hy, s1.hy);
      if (G > -6 && G < reach) {
        rod = true; xc = (gL + gR) / 2; half = Math.max(G, 0) / 2 + 6;
        tnMax = hyMin * 0.92 * sstep(1 - Math.max(G, 0) / reach);
        KF = KF0 * sstep(tnMax / (hyMin * 0.3));
      }
    }
    const cy = s0.cy;
    let maxHy = 0, xmin = 1e9, xmax = -1e9;
    for (const s of shapes) { maxHy = Math.max(maxHy, s.hy); xmin = Math.min(xmin, s.cx - s.hx); xmax = Math.max(xmax, s.cx + s.hx); }
    const field = (x, y) => {
      let m = sdPill(x - s0.cx, y - s0.cy, s0.hx, s0.hy);
      if (n > 1) m = Math.min(m, sdPill(x - s1.cx, y - s1.cy, s1.hx, s1.hy));
      if (rod && tnMax > 0.05 && KF > 0.3) {
        const u = Math.min(Math.abs(x - xc) / half, 1);
        const tn = tnMax * (0.4 + 0.6 * u * u);
        const dr = Math.max(Math.abs(y - cy) - tn, Math.abs(x - xc) - half);
        const hh = Math.max(KF - Math.abs(m - dr), 0) / KF;
        m = Math.min(m, dr) - hh * hh * KF * 0.25;
      }
      return m;
    };
    if (out) { out.field = field; out.xmin = xmin; out.xmax = xmax; out.cy = cy; out.maxHy = maxHy; }
    const xs = [];
    for (const s of shapes) {
      const r = Math.min(s.hx, s.hy);
      for (let i = 0; i <= 10; i++) {
        const dx = r * (1 - Math.cos(i / 10 * Math.PI / 2));
        xs.push(s.cx - s.hx + dx, s.cx + s.hx - dx);
      }
    }
    for (let x = xmin; x < xmax; x += 3) xs.push(x);
    xs.push(xmax);
    xs.sort((a, b) => a - b);
    const hiMax = maxHy + 4;
    const runs = [];
    let run = [], prev = -1e9;
    for (const x of xs) {
      if (x - prev < 0.2) continue;
      prev = x;
      const f0 = field(x, cy);
      if (f0 < 0.15) {
        let e = 0;
        if (f0 < 0) {
          let lo = 0, hi = hiMax;
          for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (field(x, cy + mid) < 0) lo = mid; else hi = mid; }
          e = lo;
        }
        run.push(x, e);
      } else if (run.length) { runs.push(run); run = []; }
    }
    if (run.length) runs.push(run);
    const f = (v) => v.toFixed(1);
    let d = '';
    for (const r of runs) {
      if (r.length < 4) continue;
      d += 'M' + f(r[0] + ox) + ' ' + f(cy - r[1] + oy);
      for (let i = 2; i < r.length; i += 2) d += 'L' + f(r[i] + ox) + ' ' + f(cy - r[i + 1] + oy);
      for (let i = r.length - 2; i >= 0; i -= 2) d += 'L' + f(r[i] + ox) + ' ' + f(cy + r[i + 1] + oy);
      d += 'Z';
    }
    return d;
  }
  /*GEOM-END*/
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  /* ------------------------------------------------------------------ state */
  let wrap = null, lens = null, svg = null, defs = null, filterSvg = null, P = {}, enabled = false, col = false;
  let fNodes = null, mapCanvas = null, mapCtx = null, lastMapAt = 0;
  let links = [], hoverA = null, anchorA = null, lockA = null, lockTO = 0, spy = false, spyCur = null, spyRaf = 0;
  let raf = 0, last = 0, boxW = 0, boxH = 0;
  const H = {};

  const M = { cx: 0, cy: 0, w: 0, h: 0, s: 0, vx: 0, vy: 0, vw: 0, vh: 0, vs: 0 };
  const MT = { cx: 0, cy: 0, w: 0, h: 0, s: 0 };
  const B = { active: false, cx: 0, cy: 0, w: 0, h: 0, s: 0, vx: 0, vy: 0, vw: 0, vh: 0, vs: 0, tether: 1 };
  const BT = { cx: 0, cy: 0, w: 0, h: 0 };
  const SW = { s: 1, v: 0, t: 1 };
  const BRIDGE = 120;

  const isLink = (a) => !!a && a.offsetWidth > 0;
  const cxOf = (a) => a.offsetLeft + a.offsetWidth / 2;
  const cyOf = (a) => a.offsetTop + a.offsetHeight / 2;

  /* ------------------------------------------------------------------ real-life optical refraction filter for the bubble */
  const DISP = { r: 0.90, g: 1.00, b: 1.10 };
  function ensureFilter() {
    if (!canRefract || fNodes) return;
    const el = (tag, attrs) => {
      const n = document.createElementNS(NS, tag);
      for (const k in attrs) n.setAttribute(k, attrs[k]);
      return n;
    };
    if (!filterSvg) {
      filterSvg = el('svg', { 'aria-hidden': 'true', width: '0', height: '0' });
      filterSvg.style.cssText = 'position:absolute;width:0;height:0;pointer-events:none;overflow:hidden';
      const fDefs = el('defs', {});
      filterSvg.appendChild(fDefs);
      document.body.appendChild(filterSvg);
    }
    const fDefs = filterSvg.firstChild;
    const f = el('filter', { id: 'npLensF', x: '0', y: '0', width: '1', height: '1', 'color-interpolation-filters': 'sRGB' });
    const map = el('feImage', { href: '', x: '0', y: '0', width: '10', height: '10', preserveAspectRatio: 'none', result: 'map' });
    const disp = {
      r: el('feDisplacementMap', { in: 'SourceGraphic', in2: 'map', scale: '0', xChannelSelector: 'R', yChannelSelector: 'G', result: 'dr' }),
      g: el('feDisplacementMap', { in: 'SourceGraphic', in2: 'map', scale: '0', xChannelSelector: 'R', yChannelSelector: 'G', result: 'dg' }),
      b: el('feDisplacementMap', { in: 'SourceGraphic', in2: 'map', scale: '0', xChannelSelector: 'R', yChannelSelector: 'G', result: 'db' })
    };
    f.append(
      map,
      disp.r, el('feColorMatrix', { in: 'dr', type: 'matrix', values: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0', result: 'cr' }),
      disp.g, el('feColorMatrix', { in: 'dg', type: 'matrix', values: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0', result: 'cg' }),
      disp.b, el('feColorMatrix', { in: 'db', type: 'matrix', values: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0', result: 'cb' }),
      el('feBlend', { in: 'cr', in2: 'cg', mode: 'screen', result: 'rg' }),
      el('feBlend', { in: 'rg', in2: 'cb', mode: 'screen' })
    );
    fDefs.appendChild(f);
    fNodes = { f, map, disp };
  }

  const MENISCUS = [];
  (function () {
    const ior = 1.52, hb = 1.15;
    let pmax = 0;
    for (let i = 0; i <= 64; i++) {
      const u = i / 64, k = 1 - u;
      const q = Math.max(1 - Math.pow(k, 3.4), 1e-9);
      const f = Math.pow(q, 1 / 3.4);
      const df = Math.pow(k, 2.4) * Math.pow(q, 1 / 3.4 - 1);
      const th = Math.atan(hb * df);
      const dl = th - Math.asin(Math.sin(th) / ior);
      const sh = hb * f * Math.tan(dl);
      MENISCUS.push(sh);
      if (sh > pmax) pmax = sh;
    }
    if (pmax > 0) for (let i = 0; i <= 64; i++) MENISCUS[i] /= pmax;
  })();
  function meniscusBend(u) {
    if (u <= 0) return 1;
    if (u >= 1) return 0;
    const t = u * 64, i = Math.min(63, Math.floor(t));
    return MENISCUS[i] + (MENISCUS[i + 1] - MENISCUS[i]) * (t - i);
  }

  function updateBubbleMap(fo, force) {
    if (!canRefract || !fNodes || !fo.field || !boxW || !boxH) return;
    const g = gset();
    const bend = g.bend == null ? 1 : g.bend;
    const ref = (g.refract / 100) * bend;
    const baseBevel = clamp(fo.maxHy * 0.78, 12, 20);
    const sideExtra = Math.min(5, fo.maxHy * 0.22);
    // Real-life convex glass meniscus refraction + interior lens dome matching liquid.js physics
    const maxShift = clamp(baseBevel * 1.15 * ref, 0, 26);
    if (maxShift <= 0.08) return;
    const magnify = clamp(0.24 * ref, 0, 0.34);
    const now = performance.now();
    if (!force && now - lastMapAt < 24) return;
    lastMapAt = now;

    const sc = Math.min(1, 760 / Math.max(boxW, boxH));
    const cw = Math.max(16, Math.round(boxW * sc));
    const ch = Math.max(12, Math.round(boxH * sc));
    if (!mapCanvas) {
      mapCanvas = document.createElement('canvas');
      mapCtx = mapCanvas.getContext('2d');
    }
    if (mapCanvas.width !== cw || mapCanvas.height !== ch) {
      mapCanvas.width = cw; mapCanvas.height = ch;
    }
    const img = mapCtx.createImageData(cw, ch);
    const d = img.data;
    const x0 = Math.max(0, Math.floor((fo.xmin + PADX - 4) * sc));
    const x1 = Math.min(cw - 1, Math.ceil((fo.xmax + PADX + 4) * sc));
    const y0 = Math.max(0, Math.floor((fo.cy - fo.maxHy + PADY - 4) * sc));
    const y1 = Math.min(ch - 1, Math.ceil((fo.cy + fo.maxHy + PADY + 4) * sc));
    const field = fo.field;
    const shapes = fo.shapes || [];
    const nShapes = shapes.length;

    // Neutral baseline (128,128) outside the bubble
    for (let i = 0; i < d.length; i += 4) {
      d[i] = 128; d[i + 1] = 128; d[i + 2] = 128; d[i + 3] = 255;
    }
    for (let py = y0; py <= y1; py++) {
      const y = (py + 0.5) / sc - PADY;
      for (let px = x0; px <= x1; px++) {
        const x = (px + 0.5) / sc - PADX;
        const val = field(x, y);
        // Extend rim normal slightly outside clip-path (val < 3) so bilinear feImage filtering never washes out the border bend
        if (val >= 3) continue;
        const inside = val < 0 ? -val : 0;
        const gx = field(x + 1.1, y) - field(x - 1.1, y);
        const gy = field(x, y + 1.1) - field(x, y - 1.1);
        const len = Math.hypot(gx, gy) || 1;
        const nx = gx / len, ny = gy / len;
        const sideW = nx * nx;
        const bevel = baseBevel + sideExtra * sideW;
        const u = clamp(inside / bevel, 0, 1);

        // Smooth convex meniscus bend (Snell's law) wrapping around the entire capsule & liquid bridge
        const mRim = val >= 0 ? 1 : Math.max(meniscusBend(u), u < 0.08 ? 0.98 * (1 - u * 0.25) : 0);
        const mSide = Math.max(mRim, Math.pow(1 - u, 1.45) * 0.78);
        const edge = mRim * (1 - sideW * 0.5) + mSide * (sideW * 0.5);
        const amp = edge * (0.86 + 0.14 * sideW);

        // Smooth interior convex lens magnification so straight borders, cards, images, orbs & text all bow naturally
        let magX = 0, magY = 0;
        if (inside > 0 && nShapes > 0 && magnify > 0) {
          const flat = u * u * (3 - 2 * u);
          if (nShapes === 1) {
            const s = shapes[0];
            magX = -clamp((x - s.cx) / Math.max(1, s.hx), -1, 1) * magnify * flat;
            magY = -clamp((y - s.cy) / Math.max(1, s.hy), -1, 1) * magnify * flat;
          } else {
            let wSum = 0, wx = 0, wy = 0;
            for (let k = 0; k < nShapes; k++) {
              const s = shapes[k];
              const sd = sdPill(x - s.cx, y - s.cy, s.hx, s.hy);
              const w = Math.exp(-Math.max(0, sd + 6) * 0.08);
              wx += clamp((x - s.cx) / Math.max(1, s.hx), -1, 1) * w;
              wy += clamp((y - s.cy) / Math.max(1, s.hy), -1, 1) * w;
              wSum += w;
            }
            if (wSum > 0) {
              magX = -(wx / wSum) * magnify * flat;
              magY = -(wy / wSum) * magnify * flat;
            }
          }
        }

        const vx = clamp(-nx * amp + magX, -1, 1);
        const vy = clamp(-ny * amp + magY, -1, 1);
        const idx = (py * cw + px) * 4;
        d[idx] = 128 + 127 * vx;
        d[idx + 1] = 128 + 127 * vy;
      }
    }
    mapCtx.putImageData(img, 0, 0);
    fNodes.map.setAttribute('href', mapCanvas.toDataURL());
    fNodes.map.setAttribute('width', String(boxW));
    fNodes.map.setAttribute('height', String(boxH));
    fNodes.disp.r.setAttribute('scale', (maxShift * 2 * DISP.r).toFixed(2));
    fNodes.disp.g.setAttribute('scale', (maxShift * 2 * DISP.g).toFixed(2));
    fNodes.disp.b.setAttribute('scale', (maxShift * 2 * DISP.b).toFixed(2));
  }

  function lensBackdrop() {
    if (!lens) return;
    const g = gset();
    const clear = clamp((g.transparency == null ? 100 : g.transparency) / 100, 0, 1);
    const solid = 1 - clear;
    const blur = g.frost == null ? 0 : g.frost;
    const sat = (1.48 + solid * 0.37).toFixed(2);
    const bri = (1.01 + solid * 0.05).toFixed(2);
    const bend = g.bend == null ? 1 : g.bend;
    const refAmt = clamp((g.refract / 100) * bend, 0, 1.35);
    lens.style.setProperty('--np-ref', refAmt.toFixed(3));
    const useRefract = canRefract && fNodes && refAmt > 0.02;
    const blurPart = blur > 0.1 ? `blur(${blur.toFixed(1)}px) ` : '';
    const v = useRefract
      ? `${blurPart}url(#npLensF) saturate(${sat}) brightness(${bri})`
      : `${blurPart}saturate(${sat}) brightness(${bri})`;
    lens.style.webkitBackdropFilter = v;
    lens.style.backdropFilter = v;
  }

  /* ------------------------------------------------------------------ DOM */
  function build() {
    lens = document.createElement('span');
    lens.className = 'nav-lens';
    lens.setAttribute('aria-hidden', 'true');
    lens.innerHTML =
      '<svg xmlns="' + NS + '" focusable="false">' +
      '<defs>' +
      '<clipPath id="npClip"><path data-p="clip"/></clipPath>' +
      '<linearGradient id="npFill" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="60">' +
      '<stop offset="0" style="stop-color:rgb(var(--lg-tint));stop-opacity:calc(var(--lg-tint-a) * .65)"/>' +
      '<stop offset="1" style="stop-color:rgb(var(--lg-tint));stop-opacity:calc(var(--lg-tint-a) * 1.05)"/></linearGradient>' +
      '<linearGradient id="npFrost" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="60">' +
      '<stop offset="0" style="stop-color:rgb(var(--lg-body));stop-opacity:calc(var(--lg-milk) * 1.2 + var(--lg-body-a) + .03)"/>' +
      '<stop offset=".55" style="stop-color:rgb(var(--lg-body));stop-opacity:calc(var(--lg-milk) * .72 + var(--lg-body-a))"/>' +
      '<stop offset="1" style="stop-color:rgb(var(--lg-body));stop-opacity:calc(var(--lg-milk) * .95 + var(--lg-body-a))"/></linearGradient>' +
      '<linearGradient id="npTop" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="60">' +
      '<stop offset="0" style="stop-color:#fff;stop-opacity:calc(.22 * var(--lg-rim, .8))"/>' +
      '<stop offset=".45" style="stop-color:#fff;stop-opacity:0"/></linearGradient>' +
      '<linearGradient id="npRim" x1="0%" y1="0%" x2="100%" y2="100%">' +
      '<stop offset="0%" style="stop-color:#fff;stop-opacity:calc(.95 * var(--lg-rim, .8))"/>' +
      '<stop offset="25%" style="stop-color:#fff;stop-opacity:calc(.24 * var(--lg-rim, .8))"/>' +
      '<stop offset="50%" style="stop-color:#fff;stop-opacity:calc(.08 * var(--lg-rim, .8))"/>' +
      '<stop offset="76%" style="stop-color:#fff;stop-opacity:calc(.22 * var(--lg-rim, .8))"/>' +
      '<stop offset="100%" style="stop-color:#fff;stop-opacity:calc(.75 * var(--lg-rim, .8))"/></linearGradient>' +
      '<radialGradient id="npGlow" gradientUnits="userSpaceOnUse" cx="50%" cy="50%" r="85">' +
      '<stop offset="0" style="stop-color:#fff;stop-opacity:calc(.26 * var(--lg-glow, 1))"/>' +
      '<stop offset="1" style="stop-color:#fff;stop-opacity:0"/></radialGradient>' +
      '<filter id="npB1" x="-10%" y="-80%" width="120%" height="260%"><feGaussianBlur stdDeviation="3.5"/></filter>' +
      '<filter id="npB2" x="-300%" y="-50%" width="700%" height="200%"><feGaussianBlur stdDeviation="1.15"/></filter>' +
      '</defs>' +
      '<g clip-path="url(#npClip)">' +
      '<path data-p="frost" fill="url(#npFrost)"/>' +
      '<path data-p="fill" fill="url(#npFill)"/>' +
      '<path data-p="glow" fill="url(#npGlow)"/>' +
      '<path data-p="sheen" fill="url(#npTop)"/>' +
      '<path data-p="deep" fill="none" stroke-width="10" filter="url(#npB1)" style="stroke:rgba(var(--lg-deep),calc(var(--lg-edge) * 1.4))"/>' +
      '<path data-p="sideL" fill="none" stroke-linecap="round" stroke-width="2.2" filter="url(#npB2)" style="stroke:rgba(170,242,255,calc(.18 * var(--lg-rim, .8) * var(--np-ref, 1)))"/>' +
      '<path data-p="sideR" fill="none" stroke-linecap="round" stroke-width="2.2" filter="url(#npB2)" style="stroke:rgba(192,216,255,calc(.15 * var(--lg-rim, .8) * var(--np-ref, 1)))"/>' +
      '<path data-p="sideRimL" fill="none" stroke-linecap="round" stroke-width="0.9" style="stroke:rgba(235,252,255,calc(.16 * var(--lg-rim, .8) * var(--np-ref, 1)))"/>' +
      '<path data-p="sideRimR" fill="none" stroke-linecap="round" stroke-width="0.9" style="stroke:rgba(215,235,255,calc(.12 * var(--lg-rim, .8) * var(--np-ref, 1)))"/>' +
      '<path data-p="rim" fill="none" stroke="url(#npRim)" stroke-width="2.6"/>' +
      '</g>' +
      '</svg>';
    svg = lens.firstChild;
    defs = svg.querySelector('defs');
    ensureFilter();
    P = {};
    svg.querySelectorAll('[data-p]').forEach((p) => { P[p.dataset.p] = p; });
    P.grads = ['#npFill', '#npFrost', '#npTop'].map((s) => svg.querySelector(s)).filter(Boolean);
    P.glowGrad = svg.querySelector('#npGlow');
    lensBackdrop();
    wrap.insertBefore(lens, wrap.firstChild);
  }

  /* ------------------------------------------------------------------ header pane cut-out */
  let hole = null;
  function readHole() {
    hole = null;
    const bar = wrap && wrap.closest('.nav-inner');
    if (!bar || col) return;
    const a = wrap.getBoundingClientRect(), b = bar.getBoundingClientRect();
    const w = bar.clientWidth, h = bar.clientHeight;
    if (!w || !h) return;
    const r = Math.min(parseFloat(getComputedStyle(bar).borderTopLeftRadius) || 0, w / 2, h / 2);
    const o = 'M' + r + ' 0H' + (w - r) + 'A' + r + ' ' + r + ' 0 0 1 ' + w + ' ' + r + 'V' + (h - r) + 'A' + r + ' ' + r + ' 0 0 1 ' + (w - r) + ' ' + h +
      'H' + r + 'A' + r + ' ' + r + ' 0 0 1 0 ' + (h - r) + 'V' + r + 'A' + r + ' ' + r + ' 0 0 1 ' + r + ' 0Z';
    hole = { bar, outer: o, dx: a.left - b.left - bar.clientLeft - PADX, dy: a.top - b.top - bar.clientTop - PADY };
  }
  function setHole(d) {
    if (!hole) return;
    if (!d) { hole.bar.style.removeProperty('--lq-hole'); return; }
    const sh = d.replace(/(-?\d+\.\d) (-?\d+\.\d)/g, (m, x, y) => (+x + hole.dx).toFixed(1) + ' ' + (+y + hole.dy).toFixed(1));
    hole.bar.style.setProperty('--lq-hole', "path(evenodd,'" + hole.outer + sh + "')");
  }

  /* ------------------------------------------------------------------ anchor / hover / scroll-spy */
  function findAnchor() {
    if (lockA && isLink(lockA)) return lockA;
    const a = wrap.querySelector('a.active, a[aria-current]');
    return isLink(a) ? a : null;
  }
  function setCurrent(a) {
    if (a === spyCur) return;
    spyCur = a;
    links.forEach((l) => { if (l !== a) l.removeAttribute('aria-current'); });
    if (a) a.setAttribute('aria-current', 'location');
  }
  function spyUpdate() {
    spyRaf = 0;
    if (!spy || lockA) return;
    const line = innerHeight * 0.4;
    let cur = null;
    for (const a of links) {
      const s = document.querySelector(a.getAttribute('href'));
      if (s && s.getBoundingClientRect().top <= line) cur = a;
    }
    if (cur && innerHeight + scrollY >= document.documentElement.scrollHeight - 6) cur = links[links.length - 1];
    setCurrent(cur);
  }
  function release() { clearTimeout(lockTO); lockA = null; spyUpdate(); measure(); }

  /* ------------------------------------------------------------------ geometry */
  function measure(snap) {
    if (!enabled || !wrap || !lens) return;
    const W = wrap.offsetWidth, Hh = wrap.offsetHeight;
    if (!W || !Hh) { lens.classList.remove('on'); return; }
    col = getComputedStyle(wrap).flexDirection === 'column';
    const bw = W + PADX * 2, bh = Hh + PADY * 2;
    if (bw !== boxW || bh !== boxH) {
      boxW = bw; boxH = bh;
      lens.style.left = -PADX + 'px'; lens.style.top = -PADY + 'px';
      lens.style.width = bw + 'px'; lens.style.height = bh + 'px';
      svg.setAttribute('viewBox', '0 0 ' + bw + ' ' + bh);
      const y2 = String(bh - PADY), y1 = String(PADY);
      P.grads.forEach((g) => { g.setAttribute('y1', y1); g.setAttribute('y2', y2); });
    }
    readHole();
    anchorA = findAnchor();
    const mainEl = anchorA || (hoverA && isLink(hoverA) ? hoverA : null);
    if (mainEl) {
      const padX = col ? 0 : 14, padY = col ? 0 : 4;
      MT.cx = cxOf(mainEl); MT.cy = cyOf(mainEl);
      MT.w = mainEl.offsetWidth + padX * 2; MT.h = mainEl.offsetHeight + padY * 2;
      MT.s = 1;
      if (snap || M.s < 0.04 || reduced()) { M.cx = MT.cx; M.cy = MT.cy; M.w = MT.w; M.h = MT.h; M.vx = M.vy = M.vw = M.vh = 0; }
      if (snap || reduced()) { M.s = 1; M.vs = 0; }
    } else MT.s = 0;
    if (hoverA && isLink(hoverA)) {
      BT.cx = cxOf(hoverA); BT.cy = cyOf(hoverA);
      BT.w = hoverA.offsetWidth + 26; BT.h = hoverA.offsetHeight + 4;
    }
    if (reduced()) { B.active = false; B.s = 0; }
    kick();
  }

  /* ------------------------------------------------------------------ physics (respects Jiggle setting) */
  function spring(o, key, vkey, t, k, c, dt) {
    const v = o[vkey] + (-k * (o[key] - t) - c * o[vkey]) * dt;
    o[vkey] = v; o[key] += v * dt;
  }
  function budWanted() {
    if (col || reduced() || !hoverA || !isLink(hoverA) || !anchorA || MT.s < 1) return null;
    if (hoverA !== anchorA) return hoverA;
    return Math.abs(M.cx - BT.cx) > 8 || Math.abs(M.cy - BT.cy) > 8 ? hoverA : null;
  }
  function step(dt) {
    const jig = clamp((gset().jiggle ?? 100) / 100, 0, 2);
    // Damping decreases as Jiggle increases (0% = critically damped, 100% = lively, 200% = extra bouncy)
    const dampM = 36 - jig * 9;
    const dampB = 26 - jig * 7;
    spring(M, 'cx', 'vx', MT.cx, 310, dampM, dt);
    spring(M, 'cy', 'vy', MT.cy, 310, dampM, dt);
    spring(M, 'w', 'vw', MT.w, 330, dampM + 2, dt);
    spring(M, 'h', 'vh', MT.h, 330, dampM + 2, dt);
    spring(M, 's', 'vs', MT.s, 270, dampM - 2, dt);
    spring(SW, 's', 'v', SW.t, 380, Math.max(12, 26 - jig * 5), dt);

    const want = budWanted();
    if (want) {
      if (!B.active) {
        B.active = true; B.cx = M.cx; B.cy = M.cy; B.w = BT.w * 0.8; B.h = BT.h * 0.8; B.s = 0.45;
        B.vx = B.vy = B.vw = B.vh = B.vs = 0; B.tether = 1;
      }
      const joined = want === anchorA;
      spring(B, 'cx', 'vx', BT.cx, 200, dampB * 0.72, dt);
      spring(B, 'cy', 'vy', BT.cy, 200, dampB * 0.72, dt);
      spring(B, 'w', 'vw', BT.w, 300, dampM, dt);
      spring(B, 'h', 'vh', BT.h, 300, dampM, dt);
      spring(B, 's', 'vs', 1, 240, dampB * 0.78, dt);
      if (joined) B.tether += (1 - B.tether) * (1 - Math.exp(-dt * 12));
      else B.tether *= Math.exp(-dt * 6.5);
      if (B.tether < 0.004) B.tether = 0;
    } else if (B.active) {
      const dist = Math.hypot(B.cx - M.cx, B.cy - M.cy);
      spring(B, 'cx', 'vx', M.cx, 220, dampB * 0.85, dt);
      spring(B, 'cy', 'vy', M.cy, 220, dampB * 0.85, dt);
      spring(B, 's', 'vs', sstep(dist / 34), 195, dampB, dt);
      B.tether += (1 - B.tether) * (1 - Math.exp(-dt * 14));
      if (dist < 10 && B.s < 0.06) { B.active = false; B.s = 0; B.vx = B.vy = B.vs = 0; }
    }
  }
  function settled() {
    const e = (a, b, t) => Math.abs(a - b) < t;
    if (!(e(M.cx, MT.cx, .05) && e(M.cy, MT.cy, .05) && e(M.w, MT.w, .05) && e(M.h, MT.h, .05) && e(M.s, MT.s, .002) &&
      Math.abs(M.vx) + Math.abs(M.vy) + Math.abs(M.vw) + Math.abs(M.vh) + Math.abs(M.vs) < 0.3)) return false;
    if (!(e(SW.s, SW.t, .001) && Math.abs(SW.v) < .01)) return false;
    if (B.active) {
      if (!budWanted()) return false;
      if (!(e(B.cx, BT.cx, .05) && e(B.cy, BT.cy, .05) && e(B.w, BT.w, .05) && e(B.h, BT.h, .05) && e(B.s, 1, .003) &&
        Math.abs(B.vx) + Math.abs(B.vy) + Math.abs(B.vw) + Math.abs(B.vh) + Math.abs(B.vs) < 0.3 && B.tether === 0 && budWanted() !== anchorA)) return false;
    }
    return true;
  }

  /* ------------------------------------------------------------------ paint */
  function sideArcs(shapes, field, ox, oy) {
    let l = '', r = '', lRim = '', rRim = '';
    const a = 1.12;
    const cosA = Math.cos(a), sinA = Math.sin(a);
    for (const s of shapes) {
      const rad = Math.min(s.hx, s.hy);
      if (s.hx < 4 || s.hy < 4 || rad < 4) continue;
      const ins = Math.min(2.6, rad * 0.28);
      const insR = Math.min(1.4, rad * 0.16);
      const ar = Math.max(2, rad - ins);
      const arR = Math.max(2, rad - insR);
      const lx = s.cx - (s.hx - rad), rx = s.cx + (s.hx - rad), cy = s.cy;
      if (!field || field(s.cx - s.hx - 1.5, cy) > -1.5) {
        const x0 = (lx + ox - ar * cosA).toFixed(1), y0 = (cy + oy - ar * sinA).toFixed(1);
        const y1 = (cy + oy + ar * sinA).toFixed(1);
        l += `M${x0} ${y0}A${ar.toFixed(1)} ${ar.toFixed(1)} 0 0 0 ${x0} ${y1}`;
        const rx0 = (lx + ox - arR * cosA).toFixed(1), ry0 = (cy + oy - arR * sinA).toFixed(1);
        const ry1 = (cy + oy + arR * sinA).toFixed(1);
        lRim += `M${rx0} ${ry0}A${arR.toFixed(1)} ${arR.toFixed(1)} 0 0 0 ${rx0} ${ry1}`;
      }
      if (!field || field(s.cx + s.hx + 1.5, cy) > -1.5) {
        const x0 = (rx + ox + ar * cosA).toFixed(1), y0 = (cy + oy - ar * sinA).toFixed(1);
        const y1 = (cy + oy + ar * sinA).toFixed(1);
        r += `M${x0} ${y0}A${ar.toFixed(1)} ${ar.toFixed(1)} 0 0 1 ${x0} ${y1}`;
        const rx0 = (rx + ox + arR * cosA).toFixed(1), ry0 = (cy + oy - arR * sinA).toFixed(1);
        const ry1 = (cy + oy + arR * sinA).toFixed(1);
        rRim += `M${rx0} ${ry0}A${arR.toFixed(1)} ${arR.toFixed(1)} 0 0 1 ${rx0} ${ry1}`;
      }
    }
    return { l, r, lRim, rRim };
  }
  function draw(forceMap) {
    const shapes = [];
    const sw = SW.s;
    const jig = clamp((gset().jiggle ?? 100) / 100, 0, 2);
    if (M.s > 0.03) {
      const ex = Math.min(Math.abs(M.vx) * 0.055 * jig, 18 * jig);
      const sq = Math.min(Math.abs(M.vx) * 0.008 * jig, 3.5 * jig);
      shapes.push({ cx: M.cx, cy: M.cy, hx: Math.max(1, (M.w / 2 + ex / 2) * M.s * sw), hy: Math.max(1, (M.h / 2 - sq) * M.s * sw) });
    }
    if (B.active && B.s > 0.03) {
      const ex = Math.min(Math.abs(B.vx) * 0.075 * jig, 26 * jig);
      const sq = Math.min(Math.abs(B.vx) * 0.012 * jig, 5 * jig);
      shapes.push({ cx: B.cx, cy: B.cy, hx: Math.max(1, (B.w / 2 + ex / 2) * B.s * sw), hy: Math.max(1, (B.h / 2 - sq) * B.s * sw) });
    }
    if (!shapes.length) { lens.classList.remove('on'); setHole(null); return; }
    const reach = shapes.length > 1 ? BRIDGE * B.tether * Math.min(1, B.s * 1.5) : 0;
    const fo = {};
    const d = outline(shapes, reach, PADX, PADY, fo);
    if (!d) { lens.classList.remove('on'); setHole(null); return; }
    const clip = "path('" + d + "')";
    lens.style.clipPath = clip; lens.style.webkitClipPath = clip;
    setHole(d);
    ['clip', 'frost', 'fill', 'glow', 'sheen', 'deep', 'rim'].forEach((n) => P[n] && P[n].setAttribute('d', d));
    const arcs = sideArcs(shapes, fo.field, PADX, PADY);
    [['sideL', arcs.l], ['sideR', arcs.r], ['sideRimL', arcs.lRim], ['sideRimR', arcs.rRim]].forEach(([k, val]) => {
      const node = P[k];
      if (!node) return;
      if (val) { node.setAttribute('d', val); node.style.display = ''; }
      else { node.style.display = 'none'; }
    });
    fo.shapes = shapes;
    updateBubbleMap(fo, !!forceMap);
    lens.classList.add('on');
  }
  function frame(now) {
    let dt = Math.min((now - last) / 1000 || 0.016, 0.034); last = now;
    const n = dt > 0.018 ? 2 : 1;
    for (let i = 0; i < n; i++) step(dt / n);
    if (settled()) {
      M.cx = MT.cx; M.cy = MT.cy; M.w = MT.w; M.h = MT.h; M.s = MT.s; M.vx = M.vy = M.vw = M.vh = M.vs = 0;
      SW.s = SW.t; SW.v = 0;
      if (B.active) { B.cx = BT.cx; B.cy = BT.cy; B.w = BT.w; B.h = BT.h; B.s = 1; B.vx = B.vy = B.vw = B.vh = B.vs = 0; }
      draw(true); raf = 0; return;
    }
    draw(false);
    raf = requestAnimationFrame(frame);
  }
  function kick() {
    if (reduced()) { step(1); M.cx = MT.cx; M.cy = MT.cy; M.w = MT.w; M.h = MT.h; M.s = MT.s; SW.s = 1; draw(true); return; }
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
  }

  /* ------------------------------------------------------------------ events */
  function linkOf(e) { const a = e.target.closest && e.target.closest('a'); return a && wrap.contains(a) ? a : null; }
  function setup() {
    wrap = document.querySelector('header.nav .nav-links');
    if (!wrap || lens) return;
    links = Array.from(wrap.querySelectorAll('a'));
    spy = links.length > 0 && links.every((a) => {
      const h = a.getAttribute('href') || '';
      return h.length > 1 && h[0] === '#' && !!document.querySelector(h);
    });
    build();
    H.over = (e) => { if (e.pointerType === 'touch') return; const a = linkOf(e); if (a && a !== hoverA) { hoverA = a; measure(); } };
    H.move = (e) => {
      if (e.pointerType === 'touch' || !P.glowGrad || !wrap) return;
      const r = wrap.getBoundingClientRect();
      P.glowGrad.setAttribute('cx', (e.clientX - r.left + PADX).toFixed(1));
      P.glowGrad.setAttribute('cy', (e.clientY - r.top + PADY).toFixed(1));
    };
    H.leave = () => { if (hoverA) { hoverA = null; measure(); } };
    H.down = (e) => {
      if (!linkOf(e)) return;
      const jig = clamp((gset().jiggle ?? 100) / 100, 0, 2);
      SW.t = 1 + 0.065 * jig;
      kick();
    };
    H.up = () => { if (SW.t !== 1) { SW.t = 1; kick(); } };
    H.click = (e) => {
      const a = linkOf(e);
      if (!a) return;
      if (spy) {
        lockA = a; setCurrent(a);
        clearTimeout(lockTO); lockTO = setTimeout(release, 1400);
        window.addEventListener('scrollend', H.scrollend, { once: true });
      }
      measure();
    };
    H.scrollend = () => { if (lockA) { clearTimeout(lockTO); lockTO = setTimeout(release, 120); } };
    H.userScroll = () => { if (lockA) release(); };
    H.scroll = () => { if (spy && !spyRaf) spyRaf = requestAnimationFrame(spyUpdate); };
    H.resize = () => { boxW = boxH = 0; measure(true); };
    wrap.addEventListener('pointerover', H.over);
    wrap.addEventListener('pointermove', H.move, { passive: true });
    wrap.addEventListener('pointerleave', H.leave);
    wrap.addEventListener('pointerdown', H.down);
    wrap.addEventListener('click', H.click);
    document.addEventListener('pointerup', H.up);
    document.addEventListener('pointercancel', H.up);
    window.addEventListener('wheel', H.userScroll, { passive: true });
    window.addEventListener('touchstart', H.userScroll, { passive: true });
    window.addEventListener('keydown', H.userScroll);
    window.addEventListener('scroll', H.scroll, { passive: true });
    H.glass = () => { lensBackdrop(); draw(true); measure(); };
    window.addEventListener('pgc:glass', H.glass);
    H.mo = new MutationObserver((m) => { if (m.some((r) => r.target !== lens && !lens.contains(r.target))) measure(); });
    H.mo.observe(wrap, { attributes: true, attributeFilter: ['class', 'aria-current', 'style', 'hidden'], subtree: true });
    H.ro = new ResizeObserver(H.resize);
    H.ro.observe(wrap);
    document.fonts && document.fonts.ready && document.fonts.ready.then(() => { if (enabled) H.resize(); });
    spyUpdate();
    measure(true);
  }
  function teardown() {
    if (!lens) return;
    cancelAnimationFrame(raf); raf = 0; cancelAnimationFrame(spyRaf); spyRaf = 0; clearTimeout(lockTO);
    wrap.removeEventListener('pointerover', H.over);
    wrap.removeEventListener('pointermove', H.move);
    wrap.removeEventListener('pointerleave', H.leave);
    wrap.removeEventListener('pointerdown', H.down);
    wrap.removeEventListener('click', H.click);
    document.removeEventListener('pointerup', H.up);
    document.removeEventListener('pointercancel', H.up);
    window.removeEventListener('wheel', H.userScroll);
    window.removeEventListener('touchstart', H.userScroll);
    window.removeEventListener('keydown', H.userScroll);
    window.removeEventListener('scroll', H.scroll);
    window.removeEventListener('pgc:glass', H.glass);
    window.removeEventListener('scrollend', H.scrollend);
    H.mo && H.mo.disconnect(); H.ro && H.ro.disconnect();
    setHole(null); hole = null; fNodes = null;
    if (filterSvg) { filterSvg.remove(); filterSvg = null; }
    lens.remove(); lens = null; svg = null; defs = null;
    if (spy) links.forEach((l) => l.removeAttribute('aria-current'));
    hoverA = anchorA = lockA = spyCur = null; B.active = false; B.s = 0; M.s = 0; MT.s = 0; boxW = boxH = 0; SW.s = SW.t = 1; SW.v = 0;
  }

  window.NavPill = {
    enable() { if (enabled) return; enabled = true; setup(); },
    disable() { if (!enabled) return; enabled = false; teardown(); },
    outline
  };
})();
