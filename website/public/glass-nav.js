// Floating "liquid glass" tab bar, modelled on the iOS 26 App Store tab bar.
//
//  * The bar and the selected-tab lens are thick glass slabs. On Chromium the page behind them is
//    really refracted (SVG displacement map used as a backdrop-filter). The bend at the rim follows
//    Snell's law for a rounded bevel (n = 1.5), and red / green / blue are displaced by slightly
//    different amounts (blue bends most), a slight dispersion.
//  * Tint: real glass absorbs light in proportion to thickness (Beer-Lambert), so the glass is
//    clear-ish in the middle and deeper teal where it is thick, at the rim.
//  * Safari / Firefox cannot refract the backdrop, so they get frosted + tinted glass with CSS
//    soft shadows instead (no highlight lines anywhere).
//  * The lens is a spring: it overshoots, stretches while it travels, swells when you press it
//    and can be dragged between tabs.

const NS = 'http://www.w3.org/2000/svg';
const IOR = 1.5;                               // refractive index of glass
const DISPERSION = { r: 0.95, g: 1.0, b: 1.05 };  // relative bend of red / green / blue

const canRefract = (() => {
  const ua = navigator.userAgent || '';
  return /Chrome\//.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
})();

// Refraction through a convex glass bevel (n = 1.5). u = 0 at the rim, 1 where the glass is flat.
//   surface height f(u) = (1 - (1-u)^4)^(1/4)  (rounded 'squircle' edge); its slope is the angle of incidence,
//   Snell's law turns the ray inside the glass, and the lateral shift is thickness x tan(deviation).
const HB = 1;                                    // glass thickness / bevel width
const PROF = [];
let PMAX = 0;
for (let i = 0; i <= 96; i++) {
  const u = i / 96, k = 1 - u;
  const q = Math.max(1 - k * k * k * k, 1e-9);
  const f = Math.pow(q, 0.25);
  const df = k * k * k * Math.pow(q, -0.75);
  const th = Math.atan(HB * df);
  const dl = th - Math.asin(Math.sin(th) / IOR);
  const sh = HB * f * Math.tan(dl);
  PROF.push(sh); if (sh > PMAX) PMAX = sh;
}
// Returns the shift normalised to 1 at its peak.
function bevelBend(u) {
  if (u <= 0 || u >= 1) return 0;
  const t = u * 96, i = Math.min(95, Math.floor(t));
  return (PROF[i] + (PROF[i + 1] - PROF[i]) * (t - i)) / PMAX;
}

// Builds the displacement map: R = x shift, G = y shift, 128 = no shift.
function buildMap(w, h, radius, bevel, magnify) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const hw = w / 2, hh = h / 2, r = Math.min(radius, hw, hh);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - hw, py = y + 0.5 - hh;
      const qx = Math.abs(px) - (hw - r), qy = Math.abs(py) - (hh - r);
      const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
      const sdf = outside + Math.min(Math.max(qx, qy), 0) - r;
      const inside = -sdf;
      let nx = 0, ny = 0;
      if (qx > 0 && qy > 0) { nx = Math.sign(px) * qx / outside; ny = Math.sign(py) * qy / outside; }
      else if (qx > qy) nx = Math.sign(px); else ny = Math.sign(py);
      const u = Math.min(Math.max(inside / bevel, 0), 1);
      const m = bevelBend(u);
      let vx = -nx * m, vy = -ny * m;            // sample from further inside
      const flat = u * u * (3 - 2 * u);
      vx -= (px / hw) * magnify * flat;           // gentle magnification across the flat part
      vy -= (py / hh) * magnify * flat;
      const i = (y * w + x) * 4;
      d[i] = 128 + 127 * Math.max(-1, Math.min(1, vx));
      d[i + 1] = 128 + 127 * Math.max(-1, Math.min(1, vy));
      d[i + 2] = 128;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

function makeFilter(id) {
  const el = (tag, attrs = {}) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };
  const f = el('filter', { id, x: '0', y: '0', width: '1', height: '1', 'color-interpolation-filters': 'sRGB' });
  const map = el('feImage', { href: '', x: '0', y: '0', width: '10', height: '10', preserveAspectRatio: 'none', result: 'map' });
  // liquid: a noise displacement ahead of the rim map. Scale 0 = still glass; it is driven by the lens speed
  const noise = el('feTurbulence', { type: 'fractalNoise', baseFrequency: '0.010 0.016', numOctaves: '2', seed: '7', result: 'noise' });
  const blur = el('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: '0.7', result: 'soft0' });
  const wob = el('feDisplacementMap', { in: 'soft0', in2: 'noise', scale: '0', xChannelSelector: 'R', yChannelSelector: 'G', result: 'soft' });
  f.append(map, noise, blur, wob);
  const channels = {
    r: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
    g: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
    b: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0'
  };
  const disp = {};
  for (const ch of ['r', 'g', 'b']) {
    disp[ch] = el('feDisplacementMap', { in: 'soft', in2: 'map', scale: '1', xChannelSelector: 'R', yChannelSelector: 'G', result: `d${ch}` });
    f.append(disp[ch], el('feColorMatrix', { in: `d${ch}`, type: 'matrix', values: channels[ch], result: `c${ch}` }));
  }
  f.append(
    el('feBlend', { in: 'cr', in2: 'cg', mode: 'screen', result: 'rg' }),
    el('feBlend', { in: 'rg', in2: 'cb', mode: 'screen' })
  );
  return { filter: f, map, disp, noise, wob };
}

const clamp = (v, a, b) => Math.min(Math.max(v, a), b);

export function createGlassNav({ tabs, parent, initial, onSelect }) {
  const bar = document.createElement('nav');
  bar.className = 'yt-bar lg' + (canRefract ? ' lg-refract' : '');
  bar.setAttribute('aria-label', 'Media sections');

  const glass = document.createElement('div');
  glass.className = 'lg-glass';
  const lens = document.createElement('div');
  lens.className = 'lg-lens';
  const row = document.createElement('div');
  row.className = 'lg-tabs';

  const buttons = tabs.map((t) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.tab = t.key;
    b.innerHTML = t.icon;
    const label = document.createElement('span');
    label.textContent = t.label;
    b.append(label);
    row.append(b);
    return b;
  });
  bar.append(glass, lens, row);

  // SVG filters (Chromium only)
  let barF = null, lensF = null;
  if (canRefract) {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'lg-defs');
    svg.setAttribute('aria-hidden', 'true');
    const defs = document.createElementNS(NS, 'defs');
    barF = makeFilter('lg-bar-filter');
    lensF = makeFilter('lg-lens-filter');
    defs.append(barF.filter, lensF.filter);
    svg.append(defs);
    bar.append(svg);
  }
  parent.appendChild(bar);

  // ---------- geometry ----------
  const PAD = 6;
  let W = 0, H = 0, tabW = 0, lensH = 0, builtKey = '';
  function applyFilter(f, el, w, h, radius, bevel, magnify, maxShift, extra, pre = '') {
    f.map.setAttribute('href', buildMap(Math.round(w), Math.round(h), radius, bevel, magnify));
    f.map.setAttribute('width', Math.round(w));
    f.map.setAttribute('height', Math.round(h));
    f.disp.r.setAttribute('scale', String(maxShift * 2 * DISPERSION.r));
    f.disp.g.setAttribute('scale', String(maxShift * 2 * DISPERSION.g));
    f.disp.b.setAttribute('scale', String(maxShift * 2 * DISPERSION.b));
    el.style.backdropFilter = `${pre} url(#${f.filter.id}) ${extra}`;   // scatter (blur) first, then bend
  }
  // customiser (Settings -> Liquid glass): only active in the glass theme, defaults reproduce the original look
  function tune() {
    const on = document.documentElement.dataset.theme === 'glass' && window.Glass;
    const g = on ? window.Glass.get() : { transparency: 100, refract: 100, frost: 0, bend: 1, jiggle: 100 };
    const t = clamp((g.transparency == null ? 100 : g.transparency) / 100, 0, 1);
    const solid = 1 - t;
    return {
      ref: (g.refract / 100) * (g.bend == null ? 1 : g.bend),
      blur: on ? Math.round(g.frost * 10) / 10 : 0,
      jig: clamp((g.jiggle == null ? 100 : g.jiggle) / 100, 0, 2),
      sat: on ? (1.48 + solid * 0.37).toFixed(2) : '1.5',
      bri: on ? (1.01 + solid * 0.05).toFixed(2) : '0.96'
    };
  }
  function layout() {
    W = bar.offsetWidth; H = bar.offsetHeight;
    if (!W || !H) return false;
    tabW = (W - PAD * 2) / tabs.length;
    lensH = H - PAD * 2;
    lens.style.width = `${tabW}px`;
    lens.style.height = `${lensH}px`;
    const T = tune();
    const key = `${Math.round(W)}x${Math.round(H)}x${T.ref.toFixed(3)}x${T.blur}x${T.sat}`;
    if (canRefract && key !== builtKey) {
      builtKey = key;
      const bl = T.blur > 0.1 ? `blur(${T.blur}px) ` : '';
      if (T.ref > 0.015) {
        applyFilter(barF, glass, W, H, H / 2, 24, 0.06 * Math.min(T.ref, 1.5), PMAX * 26 * T.ref, `saturate(${T.sat}) brightness(${T.bri})`, bl);
        applyFilter(lensF, lens, tabW, lensH, lensH / 2, 22, 0.16 * Math.min(T.ref, 1.2), PMAX * 14 * T.ref, `saturate(${T.sat}) brightness(${T.bri})`, bl);
      } else {
        glass.style.backdropFilter = `${bl}saturate(${T.sat}) brightness(${T.bri})`;
        lens.style.backdropFilter = `${bl}saturate(${T.sat}) brightness(${T.bri})`;
      }
    }
    return true;
  }

  // ---------- spring physics ----------
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pos = { x: 0, vx: 0, s: 1, vs: 0 };
  const target = { x: 0, s: 1 };
  let raf = 0, last = 0, pressed = false, value = initial || tabs[0].key;
  const indexOf = (key) => Math.max(0, tabs.findIndex((t) => t.key === key));
  const xFor = (i) => PAD + i * tabW;

  function step(dt, k, c, p, v, t) {
    const a = -k * (p - t) - c * v;
    v += a * dt;
    return [p + v * dt, v];
  }
  const MUTED = [156, 195, 215], ACCENT = [142, 240, 216];
  let lastWob = 0, lastFreq = 0;
  function liquid(speed) {
    if (!canRefract || !lensF) return;
    const glass = document.documentElement.dataset.theme === 'glass' ? 1.5 : 1;
    const T = tune();
    const w = (Math.min(speed / 60, 12) * glass + (pressed ? 2.5 * glass : 0)) * Math.min(T.ref, 1.5);
    if (Math.abs(w - lastWob) > 0.12) {
      lastWob = w;
      lensF.wob.setAttribute('scale', w.toFixed(2));
      barF.wob.setAttribute('scale', (w * 0.45).toFixed(2));
    }
    if (speed > 4 || w > 0.2) {
      const fx = 0.010 + Math.abs(pos.x) * 0.00003;
      if (Math.abs(fx - lastFreq) > 0.00008) {
        lastFreq = fx;
        const v = `${fx.toFixed(5)} ${(0.016 - Math.abs(pos.x) * 0.00001).toFixed(5)}`;
        lensF.noise.setAttribute('baseFrequency', v);
        barF.noise.setAttribute('baseFrequency', v);
      }
    }
  }
  function paint() {
    const speed = Math.abs(pos.vx);
    const jig = tune().jig;
    liquid(speed);
    const stretch = 1 + Math.min(speed / 2600, 0.22) * jig;
    const squash = 1 - Math.min(speed / 7000, 0.07) * jig;
    lens.style.transform = `translate3d(${pos.x}px,${PAD}px,0) scale(${(pos.s * stretch).toFixed(4)},${(pos.s * squash).toFixed(4)})`;
    const cx = pos.x + tabW / 2;
    buttons.forEach((b, i) => {
      const on = clamp(1 - Math.abs(cx - (xFor(i) + tabW / 2)) / tabW, 0, 1);
      b.style.color = `rgb(${MUTED.map((m, j) => Math.round(m + (ACCENT[j] - m) * on)).join(',')})`;
      b.style.setProperty('--on', on.toFixed(3));
    });
  }
  function frame(now) {
    const dt = Math.min((now - last) / 1000 || 0.016, 0.032);
    last = now;
    const jig = tune().jig;
    const damp = dragging ? 52 : Math.max(16, 36 - jig * 11);
    const dampS = Math.max(12, 28 - jig * 8);
    [pos.x, pos.vx] = step(dt, dragging ? 900 : 420, damp, pos.x, pos.vx, target.x);
    [pos.s, pos.vs] = step(dt, 360, dampS, pos.s, pos.vs, target.s);
    paint();
    const settled = Math.abs(pos.x - target.x) < 0.05 && Math.abs(pos.vx) < 0.5 && Math.abs(pos.s - target.s) < 0.001 && Math.abs(pos.vs) < 0.01;
    if (settled) { pos.x = target.x; pos.s = target.s; pos.vx = pos.vs = 0; paint(); raf = 0; return; }
    raf = requestAnimationFrame(frame);
  }
  function kick() {
    if (reduce) { pos.x = target.x; pos.s = target.s; pos.vx = pos.vs = 0; paint(); return; }
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
  }

  function setValue(key, instant) {
    value = key;
    const i = indexOf(key);
    buttons.forEach((b, j) => {
      b.classList.toggle('active', j === i);
      b.setAttribute('aria-current', j === i ? 'page' : 'false');
    });
    if (!layout()) return;
    target.x = xFor(i);
    if (instant) { pos.x = target.x; pos.vx = 0; paint(); } else kick();
  }

  // ---------- pointer: tap, press-and-hold, drag ----------
  let dragging = false, grab = 0, startX = 0, moved = false, pid = null;
  const localX = (e) => e.clientX - bar.getBoundingClientRect().left;
  const nearest = () => clamp(Math.round((pos.x - PAD) / tabW), 0, tabs.length - 1);

  bar.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button > 0) return;
    const x = localX(e);
    dragging = true; moved = false; startX = x; pid = e.pointerId;
    bar.setPointerCapture?.(e.pointerId);
    const lensCx = pos.x + tabW / 2;
    grab = Math.abs(x - lensCx) < tabW / 2 ? x - lensCx : 0;     // grab the lens where you touched it
    if (!grab && Math.abs(x - lensCx) >= tabW / 2) {                // touched another tab: lens flies there
      target.x = clamp(x - tabW / 2, PAD, W - PAD - tabW);
      target.x = xFor(clamp(Math.floor((x - PAD) / tabW), 0, tabs.length - 1));
    }
    pressed = true; target.s = 1 + 0.17 * Math.min(tune().jig, 1.5);
    bar.classList.add('lg-press');
    kick();
  });
  bar.addEventListener('pointermove', (e) => {
    if (!dragging || e.pointerId !== pid) return;
    const x = localX(e);
    if (Math.abs(x - startX) > 4) moved = true;
    if (moved) target.x = clamp(x - grab - tabW / 2, PAD - 6, W - PAD - tabW + 6);
    kick();
  });
  function release(e, cancelled) {
    if (!dragging || (e && e.pointerId !== pid)) return;
    dragging = false; pressed = false;
    bar.classList.remove('lg-press');
    try { bar.releasePointerCapture?.(pid); } catch { /* already released */ }
    let i;
    if (cancelled) i = indexOf(value);
    else if (moved) i = nearest();
    else i = clamp(Math.floor((localX(e) - PAD) / tabW), 0, tabs.length - 1);
    target.s = 1; target.x = xFor(i);
    kick();
    if (tabs[i].key !== value || (!moved && !cancelled)) {
      const key = tabs[i].key;
      const changed = key !== value;
      setValue(key);
      if (changed || !moved) onSelect?.(key, changed);
    }
  }
  bar.addEventListener('pointerup', (e) => release(e, false));
  bar.addEventListener('pointercancel', (e) => release(e, true));
  bar.addEventListener('lostpointercapture', (e) => { if (dragging) release(e, true); });

  // keyboard (Enter / Space fire click with detail 0)
  row.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || e.detail !== 0) return;
    setValue(b.dataset.tab);
    onSelect?.(b.dataset.tab, true);
  });

  const retune = () => { builtKey = ''; layout(); };
  window.addEventListener('pgc:glass', retune);
  window.addEventListener('pgc:theme', retune);
  const ro = new ResizeObserver(() => { builtKey = ''; setValue(value, true); });
  ro.observe(bar);
  setValue(value, true);
  document.fonts?.ready?.then(() => setValue(value, true));

  return {
    el: bar,
    setValue,
    destroy() { cancelAnimationFrame(raf); ro.disconnect(); window.removeEventListener('pgc:glass', retune); window.removeEventListener('pgc:theme', retune); bar.remove(); }
  };
}
