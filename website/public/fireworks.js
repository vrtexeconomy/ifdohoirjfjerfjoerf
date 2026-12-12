// Subtle, real-physics New Year fireworks.
// Active strictly from January 1 00:00:00 through January 5 23:59:59.999 local time.
// Rendered gently in the sky layer behind foreground cards/text so it never interrupts reading or clicks.
(function () {
  'use strict';

  const root = document.documentElement;

  const isSeasonalOff = () => {
    try { return localStorage.getItem('pgc-seasonal') === 'off'; }
    catch (e) { return false; }
  };

  const isNewYearWindow = () => {
    const now = new Date();
    return now.getMonth() === 0 && now.getDate() >= 1 && now.getDate() <= 5;
  };

  const hasWeatherOverride = () => {
    try {
      if (localStorage.getItem('pgc-weather-override-adm') !== 'P4671') return false;
      const v = localStorage.getItem('pgc-weather-override');
      return v === 'rain' || v === 'haze' || v === 'snow';
    } catch (e) { return false; }
  };

  const shouldRun = () => isNewYearWindow() && !isSeasonalOff() && !hasWeatherOverride();

  const reduced = () =>
    root.dataset.motion === 'reduced' ||
    (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const isLightTheme = () => root.dataset.theme === 'light';

  let active = false;
  let rafId = 0;
  let canvas = null;
  let ctx = null;
  let vw = 0;
  let vh = 0;
  let dpr = 1;

  let rockets = [];
  let stars = [];
  let sparks = [];
  let flashes = [];
  let nextLaunchAt = 0;

  // Harmonized Pearl Gavel Club celebratory palettes (hot core -> primary -> cooling ember)
  const PALETTES_DARK = [
    { name: 'champagne', core: [255, 250, 232], mid: [252, 214, 130], ember: [198, 102, 42] },
    { name: 'pearl-ice', core: [248, 254, 255], mid: [138, 228, 255], ember: [56, 134, 186] },
    { name: 'mint-jade', core: [244, 255, 251], mid: [127, 235, 207], ember: [44, 152, 134] },
    { name: 'soft-coral', core: [255, 245, 240], mid: [255, 166, 145], ember: [196, 76, 68] },
    { name: 'silver-glint', core: [255, 255, 255], mid: [204, 228, 255], ember: [112, 148, 198] }
  ];

  // Richer, higher-contrast jewel tones for daylight light theme
  const PALETTES_LIGHT = [
    { name: 'amber-gold', core: [255, 242, 196], mid: [224, 138, 24], ember: [158, 68, 12] },
    { name: 'cobalt-pearl', core: [232, 246, 255], mid: [26, 134, 196], ember: [12, 74, 130] },
    { name: 'emerald-teal', core: [230, 252, 246], mid: [18, 156, 132], ember: [8, 96, 84] },
    { name: 'crimson-rose', core: [255, 236, 234], mid: [212, 72, 78], ember: [142, 34, 46] }
  ];

  const rand = (min, max) => min + Math.random() * (max - min);
  const lerp = (a, b, t) => a + (b - a) * t;

  function mixColor(c1, c2, t) {
    return [
      Math.round(lerp(c1[0], c2[0], t)),
      Math.round(lerp(c1[1], c2[1], t)),
      Math.round(lerp(c1[2], c2[2], t))
    ];
  }

  function rgba(rgb, alpha) {
    return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
  }

  function pickPalette() {
    const list = isLightTheme() ? PALETTES_LIGHT : PALETTES_DARK;
    return list[Math.floor(Math.random() * list.length)];
  }

  function syncSize() {
    if (!canvas) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    vw = window.innerWidth;
    vh = window.innerHeight;
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    canvas.style.width = vw + 'px';
    canvas.style.height = vh + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function spawnRocket(nowMs) {
    if (rockets.length >= 4 || stars.length > 480) return;

    // Favor outer sky margins on wide viewports so bursts gently frame content
    const wide = vw >= 860;
    let startX;
    if (wide && Math.random() < 0.72) {
      startX = Math.random() < 0.5 ? rand(vw * 0.06, vw * 0.28) : rand(vw * 0.72, vw * 0.94);
    } else {
      startX = rand(vw * 0.14, vw * 0.86);
    }

    const startY = vh + 14;
    const targetY = rand(vh * 0.14, vh * 0.44);
    const riseH = Math.max(140, startY - targetY);

    // Calibrated launch velocity for ballistic rise + quadratic drag + motor burn
    const gravity = 185;
    const vNeeded = Math.sqrt(2 * gravity * riseH) * 1.12;
    const tilt = rand(-0.22, 0.22); // slight launch tube angle (radians)
    const palette = pickPalette();

    const roll = Math.random();
    let kind = 'peony';
    if (roll > 0.78) kind = 'willow';
    else if (roll > 0.52) kind = 'chrysanthemum';
    else if (roll > 0.36) kind = 'ring';

    rockets.push({
      x: startX,
      y: startY,
      prevX: startX,
      prevY: startY,
      vx: Math.sin(tilt) * vNeeded * 0.48,
      vy: -Math.cos(tilt) * vNeeded * 0.86,
      gravity,
      drag: 0.00115, // quadratic aerodynamic drag coefficient
      burnTime: rand(0.18, 0.28),
      thrust: vNeeded * 0.72,
      age: 0,
      fuseMax: rand(1.15, 1.65),
      sparkAcc: 0,
      palette,
      kind,
      scale: rand(0.76, 1.04)
    });

    // Frequent subtle pacing with occasional twin salvo
    if (Math.random() < 0.35 && rockets.length < 3) {
      nextLaunchAt = nowMs + rand(220, 460);
    } else {
      nextLaunchAt = nowMs + rand(650, 1450);
    }
  }

  function detonateShell(r) {
    const light = isLightTheme();
    const baseOpacity = light ? 0.54 : 0.64;

    // Brief soft atmospheric flash at burst center
    flashes.push({
      x: r.x,
      y: r.y,
      radius: (r.kind === 'willow' ? 68 : 54) * r.scale,
      color: r.palette.core,
      life: 0,
      maxLife: 0.24,
      alpha: light ? 0.16 : 0.22
    });

    // Conserve fraction of residual ascending shell momentum
    const inheritVx = r.vx * 0.24;
    const inheritVy = r.vy * 0.24;

    if (r.kind === 'ring') {
      // Tilted 3D equatorial ring + delicate inner cluster
      const count = 36;
      const pitch = rand(-0.7, 0.7);
      const roll = rand(-0.5, 0.5);
      const cosP = Math.cos(pitch), sinP = Math.sin(pitch);
      const cosR = Math.cos(roll), sinR = Math.sin(roll);
      const ringSpeed = rand(155, 195) * r.scale;

      for (let i = 0; i < count; i++) {
        const theta = (i / count) * Math.PI * 2 + rand(-0.04, 0.04);
        let nx = Math.cos(theta);
        let ny = 0;
        let nz = Math.sin(theta);

        // Apply pitch around X, roll around Z
        const y1 = ny * cosP - nz * sinP;
        const z1 = ny * sinP + nz * cosP;
        const x2 = nx * cosR - y1 * sinR;
        const y2 = nx * sinR + y1 * cosR;

        const speed = ringSpeed * rand(0.94, 1.06);
        stars.push(createStar({
          x: r.x,
          y: r.y,
          vx: inheritVx + x2 * speed,
          vy: inheritVy + y2 * speed,
          vz: z1 * speed,
          palette: r.palette,
          drag: 1.55,
          gravity: 78,
          maxLife: rand(1.45, 1.95),
          trailLen: 6,
          size: rand(1.5, 2.15),
          baseAlpha: baseOpacity,
          crackle: false
        }));
      }

      // Soft inner core stars
      for (let i = 0; i < 14; i++) {
        const phi = Math.acos(1 - (2 * (i + 0.5)) / 14);
        const theta = Math.PI * (1 + Math.sqrt(5)) * i;
        const speed = rand(52, 84) * r.scale;
        stars.push(createStar({
          x: r.x,
          y: r.y,
          vx: inheritVx + Math.sin(phi) * Math.cos(theta) * speed,
          vy: inheritVy + Math.sin(phi) * Math.sin(theta) * speed,
          vz: Math.cos(phi) * speed,
          palette: pickPalette(),
          drag: 1.9,
          gravity: 68,
          maxLife: rand(1.0, 1.35),
          trailLen: 4,
          size: 1.4,
          baseAlpha: baseOpacity * 0.85,
          crackle: false
        }));
      }
      return;
    }

    const isWillow = r.kind === 'willow';
    const isChrys = r.kind === 'chrysanthemum';
    const count = isWillow ? 44 : isChrys ? 52 : 46;
    const baseBurst = (isWillow ? 142 : isChrys ? 195 : 172) * r.scale;
    const secondaryPalette = Math.random() < 0.25 ? pickPalette() : r.palette;

    // Uniform 3D spherical distribution via Fibonacci lattice + powder asymmetry jitter
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < count; i++) {
      const yUnit = 1 - (i / (count - 1)) * 2;
      const radiusAtY = Math.sqrt(Math.max(0, 1 - yUnit * yUnit));
      const theta = golden * i + rand(-0.18, 0.18);

      const nx = Math.cos(theta) * radiusAtY + rand(-0.08, 0.08);
      const ny = yUnit + rand(-0.08, 0.08);
      const nz = Math.sin(theta) * radiusAtY + rand(-0.08, 0.08);

      const shellLayer = i % 3 === 0 ? 0.72 : 1.0;
      const speed = baseBurst * shellLayer * rand(0.84, 1.12);

      stars.push(createStar({
        x: r.x,
        y: r.y,
        vx: inheritVx + nx * speed,
        vy: inheritVy + ny * speed,
        vz: nz * speed,
        palette: shellLayer < 0.8 ? secondaryPalette : r.palette,
        drag: isWillow ? 1.15 : isChrys ? 1.45 : 1.85,
        gravity: isWillow ? 105 : 74,
        maxLife: isWillow ? rand(2.1, 2.75) : isChrys ? rand(1.55, 2.05) : rand(1.25, 1.65),
        trailLen: isWillow ? 9 : isChrys ? 7 : 5,
        size: isWillow ? rand(1.35, 1.85) : rand(1.45, 2.15),
        baseAlpha: isWillow ? baseOpacity * 0.9 : baseOpacity,
        crackle: (isWillow || isChrys) && Math.random() < 0.16
      }));
    }
  }

  function createStar(cfg) {
    return {
      x: cfg.x,
      y: cfg.y,
      vx: cfg.vx,
      vy: cfg.vy,
      vz: cfg.vz,
      z: 0,
      palette: cfg.palette,
      drag: cfg.drag,
      gravity: cfg.gravity,
      life: 0,
      maxLife: cfg.maxLife,
      trailLen: cfg.trailLen,
      hist: [{ x: cfg.x, y: cfg.y }],
      size: cfg.size,
      baseAlpha: cfg.baseAlpha,
      crackle: cfg.crackle,
      crackled: false,
      twinklePhase: Math.random() * Math.PI * 2,
      twinkleFreq: rand(16, 28)
    };
  }

  function spawnExhaustSpark(x, y, vx, vy, palette, warm) {
    sparks.push({
      x,
      y,
      vx,
      vy,
      drag: warm ? 3.8 : 4.5,
      gravity: 135,
      life: 0,
      maxLife: rand(0.22, 0.44),
      size: rand(0.85, 1.5),
      color: warm ? [255, 206, 130] : palette.mid,
      alpha: isLightTheme() ? 0.5 : 0.62
    });
  }

  function stepAndRender(nowMs) {
    if (!active) return;
    if (!shouldRun()) {
      teardown();
      return;
    }

    if (reduced() || document.hidden) {
      ctx.clearRect(0, 0, vw, vh);
      stepAndRender._last = nowMs;
      rafId = requestAnimationFrame(stepAndRender);
      return;
    }

    const t = nowMs * 0.001;
    const dt = Math.min(0.045, Math.max(0.001, (nowMs - (stepAndRender._last || nowMs)) * 0.001));
    stepAndRender._last = nowMs;

    // Gentle high-altitude breeze
    const wind = Math.sin(t * 0.21) * 14 + Math.cos(t * 0.09) * 8;

    if (nowMs >= nextLaunchAt) {
      spawnRocket(nowMs);
    }

    ctx.clearRect(0, 0, vw, vh);
    const light = isLightTheme();
    const focal = 460;

    // 1. Atmospheric burst flashes
    for (let i = flashes.length - 1; i >= 0; i--) {
      const f = flashes[i];
      f.life += dt;
      if (f.life >= f.maxLife) {
        flashes.splice(i, 1);
        continue;
      }
      const p = f.life / f.maxLife;
      const alpha = f.alpha * (1 - p) * (1 - p);
      const rNow = f.radius * (0.45 + 0.55 * p);
      const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, rNow);
      grad.addColorStop(0, rgba(f.color, alpha));
      grad.addColorStop(1, rgba(f.color, 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(f.x, f.y, rNow, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Ascending ballistic rockets (thrust burn + gravity + quadratic drag)
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      r.age += dt;
      r.prevX = r.x;
      r.prevY = r.y;

      const speed = Math.hypot(r.vx, r.vy) || 1;
      const dragDecel = r.drag * speed;
      let ax = -dragDecel * r.vx + wind * 0.25;
      let ay = r.gravity - dragDecel * r.vy;

      if (r.age < r.burnTime) {
        // Active black-powder lift burn along velocity vector
        const ux = r.vx / speed;
        const uy = r.vy / speed;
        ax += ux * r.thrust;
        ay += uy * r.thrust;
      }

      r.vx += ax * dt;
      r.vy += ay * dt;
      r.x += r.vx * dt;
      r.y += r.vy * dt;

      // Exhaust spark trail
      r.sparkAcc += dt;
      const emitEvery = r.age < r.burnTime ? 0.014 : 0.028;
      while (r.sparkAcc >= emitEvery) {
        r.sparkAcc -= emitEvery;
        spawnExhaustSpark(
          r.x + rand(-1.5, 1.5),
          r.y + rand(-1.5, 1.5),
          r.vx * 0.25 + rand(-18, 18),
          r.vy * 0.2 + rand(18, 52),
          r.palette,
          true
        );
      }

      // Draw subtle rising shell streak
      ctx.strokeStyle = rgba(light ? [190, 128, 36] : [255, 224, 158], light ? 0.45 : 0.62);
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(r.prevX, r.prevY);
      ctx.lineTo(r.x, r.y);
      ctx.stroke();

      // Detonate right near apogee (vy crosses near zero) or safety fuse expiration
      if (r.vy >= -16 || r.age >= r.fuseMax) {
        detonateShell(r);
        rockets.splice(i, 1);
      }
    }

    // 3. Burst stars (exponential air drag + gravity + 3D projection + cooling curve)
    for (let i = stars.length - 1; i >= 0; i--) {
      const s = stars[i];
      s.life += dt;
      if (s.life >= s.maxLife) {
        stars.splice(i, 1);
        continue;
      }

      const progress = s.life / s.maxLife;
      const dragFactor = Math.exp(-s.drag * dt);
      s.vx = s.vx * dragFactor + wind * 0.14 * dt;
      s.vy = s.vy * dragFactor + s.gravity * dt;
      s.vz = s.vz * dragFactor;

      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;

      s.hist.push({ x: s.x, y: s.y });
      if (s.hist.length > s.trailLen) s.hist.shift();

      // Subtle micro-crackle late in flight
      if (s.crackle && !s.crackled && progress > 0.72) {
        s.crackled = true;
        if (sparks.length < 180) {
          for (let k = 0; k < 2; k++) {
            const ang = rand(0, Math.PI * 2);
            const sp = rand(24, 52);
            spawnExhaustSpark(s.x, s.y, s.vx * 0.3 + Math.cos(ang) * sp, s.vy * 0.3 + Math.sin(ang) * sp, s.palette, false);
          }
        }
      }

      // 3D perspective factor
      const persp = Math.max(0.45, Math.min(1.35, focal / (focal + s.z * 0.4)));

      // Blackbody-inspired thermal cooling from core flash -> primary -> ember
      let rgb;
      if (progress < 0.12) {
        rgb = mixColor(s.palette.core, s.palette.mid, progress / 0.12);
      } else if (progress < 0.6) {
        rgb = s.palette.mid;
      } else {
        rgb = mixColor(s.palette.mid, s.palette.ember, (progress - 0.6) / 0.4);
      }

      // Smooth fade + gentle organic ember shimmer after 62% life
      let alpha = s.baseAlpha * Math.pow(1 - progress, 1.35);
      if (progress > 0.62) {
        const flicker = 0.72 + 0.28 * Math.sin(s.twinklePhase + s.life * s.twinkleFreq);
        alpha *= flicker;
      }

      if (alpha < 0.01) continue;

      // Curved parabolic tracer tail
      if (s.hist.length >= 2) {
        ctx.lineCap = 'round';
        for (let h = 1; h < s.hist.length; h++) {
          const segFrac = h / (s.hist.length - 1);
          const p0 = s.hist[h - 1];
          const p1 = s.hist[h];
          ctx.strokeStyle = rgba(rgb, alpha * segFrac * 0.58);
          ctx.lineWidth = Math.max(0.55, s.size * persp * segFrac * 0.92);
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        }
      }

      // Soft star head glow
      const headR = s.size * persp;
      if (!light && progress < 0.7) {
        ctx.fillStyle = rgba(rgb, alpha * 0.22);
        ctx.beginPath();
        ctx.arc(s.x, s.y, headR * 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = rgba(progress < 0.25 ? s.palette.core : rgb, alpha);
      ctx.beginPath();
      ctx.arc(s.x, s.y, headR, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Exhaust & micro-crackle sparks
    for (let i = sparks.length - 1; i >= 0; i--) {
      const sp = sparks[i];
      sp.life += dt;
      if (sp.life >= sp.maxLife) {
        sparks.splice(i, 1);
        continue;
      }
      const dragFactor = Math.exp(-sp.drag * dt);
      sp.vx = sp.vx * dragFactor + wind * 0.08 * dt;
      sp.vy = sp.vy * dragFactor + sp.gravity * dt;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;

      const p = sp.life / sp.maxLife;
      const a = sp.alpha * (1 - p);
      ctx.fillStyle = rgba(sp.color, a);
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, sp.size * (1 - p * 0.35), 0, Math.PI * 2);
      ctx.fill();
    }

    rafId = requestAnimationFrame(stepAndRender);
  }

  function setup() {
    if (active || !shouldRun()) return;

    canvas = document.createElement('canvas');
    canvas.className = 'pgc-fireworks-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    // Sits above body/--bg and .bg, below header/main/footer (z-index:1) and nav/modals so it never interrupts UI
    canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:0;';

    const pageEl = document.querySelector('.page');
    const bgEl = pageEl ? pageEl.querySelector('.bg') : null;
    if (pageEl && bgEl && bgEl.parentNode === pageEl) {
      pageEl.insertBefore(canvas, bgEl.nextSibling);
    } else if (pageEl) {
      pageEl.insertBefore(canvas, pageEl.firstChild);
    } else {
      document.body.insertBefore(canvas, document.body.firstChild);
    }

    ctx = canvas.getContext('2d');
    rockets = [];
    stars = [];
    sparks = [];
    flashes = [];
    syncSize();
    window.addEventListener('resize', syncSize, { passive: true });

    active = true;
    const now = performance.now();
    nextLaunchAt = now + 80;
    stepAndRender._last = now;
    rafId = requestAnimationFrame(stepAndRender);
  }

  function teardown() {
    if (!active) return;
    active = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    window.removeEventListener('resize', syncSize);
    if (canvas && canvas.parentNode) canvas.parentNode.removeChild(canvas);
    canvas = null;
    ctx = null;
    rockets = [];
    stars = [];
    sparks = [];
    flashes = [];
  }

  function refresh() {
    if (shouldRun() && !active) setup();
    else if (!shouldRun() && active) teardown();
  }

  function init() {
    refresh();
    window.addEventListener('pgc:prefs', refresh);
    window.addEventListener('pgc:weather-override', refresh);
    window.addEventListener('storage', refresh);
    setInterval(refresh, 30000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
