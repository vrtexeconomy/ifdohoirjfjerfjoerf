// Header bubble for the "Liquid glass" theme.
//
//   * The MAIN pill is anchored behind the link of the page / section you are on (the `.active` link on the
//     dashboard, the section you are scrolled to on the home page). It never follows the cursor.
//   * Hover a different link and a smaller BUD splits off the main pill. The two are one liquid body: a viscous
//     bridge stretches between them (like mercury), thins out, snaps, and the bud settles on the hovered link.
//   * Move to another link and the bud slides over to it. Leave the link / the header and the bud slides back,
//     the bridge re-forms and the main pill re-absorbs it.
//   * Click a link and the main pill glides over to become the new anchor (the bud merges into it on arrival).
//
// How the liquid is made: both pills are rounded-box signed-distance fields. They are joined with a polynomial
// smooth-union (a metaball), but only across a real gap, so a pill never balloons while the bud is still inside
// it. Every frame the zero contour of that field is traced column by column, turned into a path, and used both
// as the clip-path of one glass element (backdrop blur + tint) and as the outline of the SVG rim light.
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const root = document.documentElement;
  const PADX = 44, PADY = 18;                       // room around the links for stretching / overshoot
  const reduced = () => root.dataset.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
  const sstep = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

  /*GEOM-START*/
  // signed distance to a pill (rounded box, radius = half height) centred on the origin
  function sdPill(px, py, hx, hy) {
    const r = Math.min(hx, hy);
    const qx = Math.abs(px) - (hx - r), qy = Math.abs(py) - (hy - r);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  }
  // Path of the union of 1-2 pills. reach = the gap (px) at which the liquid thread between them pinches off
  // (0 = plain union, no thread).
  function outline(shapes, reach, ox, oy, out) {
    const n = shapes.length;
    if (!n) return '';
    const s0 = shapes[0], s1 = shapes[1];
    const KF0 = 14;                                 // fillet radius where the thread flows into a body
    let KF = KF0, rod = false, xc = 0, half = 0, tnMax = 0, hyMin = 0;
    if (n > 1 && reach > 1) {
      const L = s0.cx <= s1.cx ? s0 : s1, R = L === s0 ? s1 : s0;
      const gL = L.cx + L.hx, gR = R.cx - R.hx, G = gR - gL;
      hyMin = Math.min(s0.hy, s1.hy);
      if (G > -6 && G < reach) {
        rod = true; xc = (gL + gR) / 2; half = Math.max(G, 0) / 2 + 6;
        tnMax = hyMin * 0.92 * sstep(1 - Math.max(G, 0) / reach);   // thread thins to nothing at the pinch-off distance
        KF = KF0 * sstep(tnMax / (hyMin * 0.3));                    // ...and its flared joins relax with it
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
        const tn = tnMax * (0.4 + 0.6 * u * u);                 // hourglass: thinnest in the middle
        const dr = Math.max(Math.abs(y - cy) - tn, Math.abs(x - xc) - half);
        const hh = Math.max(KF - Math.abs(m - dr), 0) / KF;
        m = Math.min(m, dr) - hh * hh * KF * 0.25;              // polynomial smooth-min: fillets
      }
      return m;
    };
    if (out) out.field = field;
    // sample columns: dense around the round ends, every 3px in between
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
      if (f0 < 0.15) {                             // on / inside the body (tips of round ends count, e = 0)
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

  /* ------------------------------------------------------------------ refraction (real optics)
     The bubble is a solid of glass (n = 1.5) with a flat underside and a convex, squircle-profiled top. For every
     pixel the surface slope gives the incidence angle, Snell's law gives the refracted angle, and the ray then
     travels through the local thickness of the glass, which is how far the picture behind is shifted there.
     The shift field is rendered from the live (metaball) outline into a displacement map every frame, and the
     three colour channels are bent by slightly different amounts (dispersion). Chromium only: elsewhere the
     bubble falls back to frosted glass. */
  const IOR = 1.5, DISP = { r: 0.94, g: 1, b: 1.06 }, HB = 1;         // HB = glass height / bevel width
  const ua = navigator.userAgent || '';
  const canRefract = /Chrome\//.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
  const PROF = [];
  let PMAX = 0;
  (function () {
    for (let i = 0; i <= 96; i++) {
      const u = i / 96, k = 1 - u;
      const q = Math.max(1 - k * k * k * k, 1e-9);
      const f = Math.pow(q, 0.25);                                     // height of the squircle surface
      const df = k * k * k * Math.pow(q, -0.75);                       // its slope
      const th = Math.atan(HB * df);                                   // angle of incidence
      const dl = th - Math.asin(Math.sin(th) / IOR);                   // Snell: deviation inside the glass
      const sh = HB * f * Math.tan(dl);                                // lateral shift after the thickness
      PROF.push(sh); if (sh > PMAX) PMAX = sh;
    }
  })();
  const shiftAt = (u) => { const t = clamp(u, 0, 1) * 96, i = Math.min(95, Math.floor(t)); return PROF[i] + (PROF[i + 1] - PROF[i]) * (t - i); };
  const MK = 0.5;                                                      // map resolution (smooth, so half is plenty)
  let cv = null, cctx = null, cimg = null, mapW = 0, mapH = 0, RF = null;

  function makeRefraction() {
    const svgR = document.createElementNS(NS, 'svg');
    svgR.setAttribute('aria-hidden', 'true'); svgR.setAttribute('width', '0'); svgR.setAttribute('height', '0');
    svgR.style.cssText = 'position:absolute;width:0;height:0;pointer-events:none';
    const mats = { r: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0', g: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0', b: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0' };
    let h = '<defs><filter id="npRf" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">' +
      '<feImage id="npMap" href="" x="0" y="0" width="10" height="10" preserveAspectRatio="none" result="map"/>';
    for (const c of ['r', 'g', 'b'])
      h += '<feDisplacementMap data-c="' + c + '" in="SourceGraphic" in2="map" scale="1" xChannelSelector="R" yChannelSelector="G" result="d' + c + '"/>' +
        '<feColorMatrix in="d' + c + '" type="matrix" values="' + mats[c] + '" result="c' + c + '"/>';
    h += '<feBlend in="cr" in2="cg" mode="screen" result="rg"/><feBlend in="rg" in2="cb" mode="screen"/></filter></defs>';
    svgR.innerHTML = h;
    document.body.appendChild(svgR);
    return { svg: svgR, map: svgR.querySelector('#npMap'), disp: { r: svgR.querySelector('[data-c=r]'), g: svgR.querySelector('[data-c=g]'), b: svgR.querySelector('[data-c=b]') } };
  }
  // the bubble's backdrop: bent by the displacement map, and scattered more as the glass gets frostier
  // The bubble is its OWN piece of glass: always clear, always bending the page. It deliberately ignores the
  // Transparency slider (that one is for the slabs and the header pane); only Refraction strength and Tint strength reach it.
  function lensBackdrop() {
    if (!lens || !RF) return;
    const v = 'blur(0.5px) url(#npRf) saturate(1.3) brightness(1.14) contrast(1.03)';
    lens.style.webkitBackdropFilter = v; lens.style.backdropFilter = v;
  }
  function refractOn() { return canRefract && !root.classList.contains('lq-lite') && !reduced(); }
  function refractMap(shapes, fo, bw, bh) {
    const w = Math.max(8, Math.ceil(bw * MK)), h = Math.max(8, Math.ceil(bh * MK));
    if (!cv || w !== mapW || h !== mapH) { cv = document.createElement('canvas'); cv.width = w; cv.height = h; cctx = cv.getContext('2d'); cimg = cctx.createImageData(w, h); mapW = w; mapH = h; }
    const d = cimg.data;
    for (let i = 0; i < d.length; i += 4) { d[i] = 128; d[i + 1] = 128; d[i + 2] = 128; d[i + 3] = 255; }
    let minHy = 1e9, x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const s of shapes) { minHy = Math.min(minHy, s.hy); x0 = Math.min(x0, s.cx - s.hx); x1 = Math.max(x1, s.cx + s.hx); y0 = Math.min(y0, s.cy - s.hy); y1 = Math.max(y1, s.cy + s.hy); }
    const bv = clamp(minHy * 0.98, 6, 26), f = fo.field, eps = 0.9;       // the whole height of the bubble is curved, like a bead of glass
    const pa = Math.max(0, Math.floor((x0 - 3 + PADX) * MK)), pb = Math.min(w - 1, Math.ceil((x1 + 3 + PADX) * MK));
    const qa = Math.max(0, Math.floor((y0 - 3 + PADY) * MK)), qb = Math.min(h - 1, Math.ceil((y1 + 3 + PADY) * MK));
    for (let py = qa; py <= qb; py++) {
      const Y = (py + 0.5) / MK - PADY;
      for (let px = pa; px <= pb; px++) {
        const X = (px + 0.5) / MK - PADX;
        const v = f(X, Y);
        if (v >= 0 || -v >= bv) continue;
        const gx = f(X + eps, Y) - f(X - eps, Y), gy = f(X, Y + eps) - f(X, Y - eps), gl = Math.hypot(gx, gy) || 1;
        const u = -v / bv;
        // Snell's-law bevel (sharp bend right at the rim) + the smooth falloff of a thick convex bead, so the picture
        // behind is visibly warped across the whole bubble and not just along a hairline at its edge
        const m = Math.min(1, 0.55 * shiftAt(u) / PMAX + 0.45 * Math.pow(1 - u, 2.2));   // 0..1 of the strongest shift
        const i = (py * w + px) * 4;
        d[i] = 128 + 127 * clamp(-gx / gl * m, -1, 1);                  // outward normal -> sample from inside
        d[i + 1] = 128 + 127 * clamp(-gy / gl * m, -1, 1);
      }
    }
    cctx.putImageData(cimg, 0, 0);
    RF.map.setAttribute('href', cv.toDataURL());
    RF.map.setAttribute('width', bw); RF.map.setAttribute('height', bh);
    const gg = window.Glass ? window.Glass.get() : null, ref = gg ? gg.refract / 100 : 1;   // NOT scaled by transparency
    const full = 2 * bv * 1.0 * ref;                                   // feDisplacementMap scale = 2 x max shift (px)
    for (const c of ['r', 'g', 'b']) RF.disp[c].setAttribute('scale', (full * DISP[c]).toFixed(2));
  }

  /* ------------------------------------------------------------------ state */
  let wrap = null, lens = null, svg = null, P = {}, enabled = false, col = false;
  let links = [], hoverA = null, anchorA = null, lockA = null, lockTO = 0, spy = false, spyCur = null, spyRaf = 0;
  let raf = 0, last = 0, boxW = 0, boxH = 0;
  const H = {};                                      // bound listeners (for teardown)

  // main pill: centre, size, presence (0 = gone, 1 = shown) + velocities
  const M = { cx: 0, cy: 0, w: 0, h: 0, s: 0, vx: 0, vy: 0, vw: 0, vh: 0, vs: 0 };
  const MT = { cx: 0, cy: 0, w: 0, h: 0, s: 0 };
  // bud: the small secondary bubble. tether = how strongly it is still joined to the main pill
  const B = { active: false, cx: 0, cy: 0, w: 0, h: 0, s: 0, vx: 0, vy: 0, vw: 0, vh: 0, vs: 0, tether: 1 };
  const BT = { cx: 0, cy: 0, w: 0, h: 0 };
  const SW = { s: 1, v: 0, t: 1 };                   // swell while a link is pressed
  const BRIDGE = 120;                                // how far the liquid thread can stretch before it snaps (px)

  const isLink = (a) => !!a && a.offsetWidth > 0;
  const cxOf = (a) => a.offsetLeft + a.offsetWidth / 2;
  const cyOf = (a) => a.offsetTop + a.offsetHeight / 2;

  /* ------------------------------------------------------------------ DOM */
  function build() {
    lens = document.createElement('span');
    lens.className = 'nav-lens';
    lens.setAttribute('aria-hidden', 'true');
    // No rim light, glints, caustic streaks or colour outlines: the bubble is shown purely by what it does to the
    // page behind it (refraction, see below) plus a soft inner shading where the glass is thick.
    lens.innerHTML =
      '<svg xmlns="' + NS + '" focusable="false">' +
      '<defs>' +
      // body colour: follows Tint strength only (0% = perfectly colourless glass), a little denser towards the bottom
      '<linearGradient id="npFill" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="60">' +
      '<stop offset="0" style="stop-color:rgb(var(--lg-tint));stop-opacity:calc(var(--lg-tint-a) * .45)"/>' +
      '<stop offset="1" style="stop-color:rgb(var(--lg-tint));stop-opacity:calc(var(--lg-tint-a) * .8)"/></linearGradient>' +
      // light from above: the bubble catches a soft sheen on its upper half
      '<linearGradient id="npSheen" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="60">' +
      '<stop offset="0" stop-color="#fff" stop-opacity=".2"/><stop offset=".5" stop-color="#fff" stop-opacity=".02"/>' +
      '<stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>' +
      // Fresnel: glass reflects most at grazing angles, i.e. at its rim. Bright on the lit (top) side, fainter on the bottom
      '<linearGradient id="npRimG" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="60">' +
      '<stop offset="0" stop-color="#fff" stop-opacity=".6"/><stop offset=".32" stop-color="#fff" stop-opacity=".06"/>' +
      '<stop offset=".68" stop-color="#fff" stop-opacity=".05"/><stop offset="1" stop-color="#fff" stop-opacity=".34"/></linearGradient>' +
      '<filter id="npB1" x="-10%" y="-80%" width="120%" height="260%"><feGaussianBlur stdDeviation="4"/></filter>' +
      '<filter id="npB2" x="-10%" y="-80%" width="120%" height="260%"><feGaussianBlur stdDeviation="1.8"/></filter>' +
      '</defs>' +
      // thick glass swallows light toward its edge: soft inner darkening (fixed strength, colour follows Tint strength)
      '<path data-p="deep" fill="none" stroke-width="16" filter="url(#npB1)" style="stroke:rgba(var(--lg-deep),.5)"/>' +
      '<path data-p="fill" fill="url(#npFill)"/>' +
      '<path data-p="sheen" fill="url(#npSheen)"/>' +
      '<path data-p="rim" fill="none" stroke="url(#npRimG)" stroke-width="7" filter="url(#npB2)"/>' +
      '</svg>';
    svg = lens.firstChild;
    P = {};
    svg.querySelectorAll('[data-p]').forEach((p) => { P[p.dataset.p] = p; });
    P.grads = ['#npFill', '#npSheen', '#npRimG'].map((s) => svg.querySelector(s));
    if (refractOn()) { RF = makeRefraction(); lensBackdrop(); }
    wrap.insertBefore(lens, wrap.firstChild);
  }

  /* ------------------------------------------------------------------ header pane cut-out
     The header's frosted pane is painted right underneath the bubble, so without this the bubble would be refracting
     the pane (and change with its blur / body opacity whenever Transparency moves). The shape of the bubble is cut out of
     the pane with an even-odd clip-path, so the bubble looks straight through to the real page. */
  let hole = null;                                    // geometry of the header box in its own coordinates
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
    if (cur && innerHeight + scrollY >= document.documentElement.scrollHeight - 6) cur = links[links.length - 1];   // bottom of the page = last section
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
      BT.w = hoverA.offsetWidth + 26; BT.h = hoverA.offsetHeight + 3;
    }
    if (reduced()) { B.active = false; B.s = 0; }
    kick();
  }

  /* ------------------------------------------------------------------ physics */
  function spring(o, key, vkey, t, k, c, dt) {
    const v = o[vkey] + (-k * (o[key] - t) - c * o[vkey]) * dt;
    o[vkey] = v; o[key] += v * dt;
  }
  function budWanted() {
    if (col || reduced() || !hoverA || !isLink(hoverA) || !anchorA || MT.s < 1) return null;
    if (hoverA !== anchorA) return hoverA;
    return Math.abs(M.cx - BT.cx) > 8 || Math.abs(M.cy - BT.cy) > 8 ? hoverA : null;   // just clicked: bud waits for the main pill
  }
  function step(dt) {
    // main pill: glides, with a little overshoot
    spring(M, 'cx', 'vx', MT.cx, 300, 24, dt);
    spring(M, 'cy', 'vy', MT.cy, 300, 24, dt);
    spring(M, 'w', 'vw', MT.w, 320, 26, dt);
    spring(M, 'h', 'vh', MT.h, 320, 26, dt);
    spring(M, 's', 'vs', MT.s, 260, 22, dt);
    spring(SW, 's', 'v', SW.t, 380, 20, dt);

    const want = budWanted();
    if (want) {
      if (!B.active) {                               // bud forms inside the main pill and pushes out of it
        B.active = true; B.cx = M.cx; B.cy = M.cy; B.w = BT.w * 0.8; B.h = BT.h * 0.8; B.s = 0.45;
        B.vx = B.vy = B.vw = B.vh = B.vs = 0; B.tether = 1;
      }
      const joined = want === anchorA;               // hovered link just became the anchor: keep the bridge
      spring(B, 'cx', 'vx', BT.cx, 190, 14, dt);
      spring(B, 'cy', 'vy', BT.cy, 190, 14, dt);
      spring(B, 'w', 'vw', BT.w, 300, 24, dt);
      spring(B, 'h', 'vh', BT.h, 300, 24, dt);
      spring(B, 's', 'vs', 1, 230, 15, dt);
      if (joined) B.tether += (1 - B.tether) * (1 - Math.exp(-dt * 12));
      else B.tether *= Math.exp(-dt * 6.5);          // the neck thins, then snaps
      if (B.tether < 0.004) B.tether = 0;
    } else if (B.active) {                           // slide back and re-absorb
      const dist = Math.hypot(B.cx - M.cx, B.cy - M.cy);
      spring(B, 'cx', 'vx', M.cx, 210, 17, dt);
      spring(B, 'cy', 'vy', M.cy, 210, 17, dt);
      spring(B, 's', 'vs', sstep(dist / 34), 190, 20, dt);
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
  function draw() {
    const shapes = [];
    const sw = SW.s;
    if (M.s > 0.03) {
      const ex = Math.min(Math.abs(M.vx) * 0.05, 16), sq = Math.min(Math.abs(M.vx) * 0.008, 3);
      shapes.push({ cx: M.cx, cy: M.cy, hx: Math.max(1, (M.w / 2 + ex / 2) * M.s * sw), hy: Math.max(1, (M.h / 2 - sq) * M.s * sw) });
    }
    if (B.active && B.s > 0.03) {
      const ex = Math.min(Math.abs(B.vx) * 0.07, 26), sq = Math.min(Math.abs(B.vx) * 0.012, 5);
      shapes.push({ cx: B.cx, cy: B.cy, hx: Math.max(1, (B.w / 2 + ex / 2) * B.s * sw), hy: Math.max(1, (B.h / 2 - sq) * B.s * sw) });
    }
    if (!shapes.length) { lens.classList.remove('on'); setHole(null); return; }
    // keep the bud's reach in step with how much of it is still "poured" from the main pill
    const reach = shapes.length > 1 ? BRIDGE * B.tether * Math.min(1, B.s * 1.5) : 0;
    const fo = {};
    const d = outline(shapes, reach, PADX, PADY, fo);
    if (!d) { lens.classList.remove('on'); setHole(null); return; }
    const clip = "path('" + d + "')";
    lens.style.clipPath = clip; lens.style.webkitClipPath = clip;
    setHole(d);
    if (RF && fo.field) refractMap(shapes, fo, boxW, boxH);
    ['deep', 'fill', 'sheen', 'rim'].forEach((n) => P[n].setAttribute('d', d));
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
      draw(); raf = 0; return;
    }
    draw();
    raf = requestAnimationFrame(frame);
  }
  function kick() {
    if (reduced()) { step(1); M.cx = MT.cx; M.cy = MT.cy; M.w = MT.w; M.h = MT.h; M.s = MT.s; SW.s = 1; draw(); return; }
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
    H.leave = () => { if (hoverA) { hoverA = null; measure(); } };
    H.down = (e) => { if (!linkOf(e)) return; SW.t = 1.07; kick(); };
    H.up = () => { if (SW.t !== 1) { SW.t = 1; kick(); } };
    H.click = (e) => {
      const a = linkOf(e);
      if (!a) return;
      if (spy) {                                      // home page: lock onto the clicked link while the page scrolls there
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
    wrap.addEventListener('pointerleave', H.leave);
    wrap.addEventListener('pointerdown', H.down);
    wrap.addEventListener('click', H.click);
    document.addEventListener('pointerup', H.up);
    document.addEventListener('pointercancel', H.up);
    window.addEventListener('wheel', H.userScroll, { passive: true });
    window.addEventListener('touchstart', H.userScroll, { passive: true });
    window.addEventListener('keydown', H.userScroll);
    window.addEventListener('scroll', H.scroll, { passive: true });
    H.glass = () => { lensBackdrop(); measure(); };
    window.addEventListener('pgc:glass', H.glass);
    H.mo = new MutationObserver((m) => { if (m.some((r) => r.target !== lens && !lens.contains(r.target))) measure(); });   // 'active' moved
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
    setHole(null); hole = null;
    lens.remove(); lens = null; svg = null; if (RF) { RF.svg.remove(); RF = null; }
    if (spy) links.forEach((l) => l.removeAttribute('aria-current'));
    hoverA = anchorA = lockA = spyCur = null; B.active = false; B.s = 0; M.s = 0; MT.s = 0; boxW = boxH = 0; SW.s = SW.t = 1; SW.v = 0;
  }

  window.NavPill = {
    enable() { if (enabled) return; enabled = true; setup(); },
    disable() { if (!enabled) return; enabled = false; teardown(); },
    outline
  };
})();
