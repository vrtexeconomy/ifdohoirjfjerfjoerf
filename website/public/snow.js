// December snowfall & real-physics snow pile on the footer.
// Active strictly during December (Dec 1 00:00:00 through Dec 31 23:59:59.999 local time).
// The snow pile starts empty on every page load / refresh.
(function () {
  'use strict';

  const root = document.documentElement;
  const CELL_W = 3;
  const MAX_PILE_H = 54;          // soft ceiling for passive ambient snowfall only
  const BASE_PILE_CANVAS_H = 74;  // starting pile canvas height; grows dynamically for big snowball mounds
  const MAX_SLOPE = 2.05;         // angle-of-repose relaxation threshold per cell (~34 deg)
  const SNOW_GRAVITY = 1150;      // px/s² downward acceleration for snowballs & clumps
  const AIR_DENSITY = 0.0012;     // calibrated aerodynamic density
  const SNOW_DRAG_COEFF = 0.47;   // sphere drag coefficient Cd
  const MAX_CLUMPS = 140;
  const MAX_IMPACT_RINGS = 16;
  const MAX_BALL_FEATURES = 84;
  const HOLD_HISTORY_MS = 120;

  const reduced = () =>
    root.dataset.motion === 'reduced' ||
    (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const isSeasonalOff = () => {
    try { return localStorage.getItem('pgc-seasonal') === 'off'; }
    catch (e) { return false; }
  };

  const isWeatherOff = () => {
    try { return localStorage.getItem('pgc-weather') === 'off'; }
    catch (e) { return false; }
  };

  const getManualOverride = () => {
    try {
      if (localStorage.getItem('pgc-weather-override-adm') !== 'P4671') return '';
      const v = localStorage.getItem('pgc-weather-override');
      return v === 'rain' || v === 'haze' || v === 'snow' ? v : '';
    } catch (e) { return ''; }
  };

  const isDecember = () => new Date().getMonth() === 11;
  const isNewYearWindow = () => {
    const now = new Date();
    return now.getMonth() === 0 && now.getDate() >= 1 && now.getDate() <= 5;
  };
  let weatherSnowRequested = false;
  const isHolidayMode = () => {
    const ov = getManualOverride();
    if (ov === 'rain' || ov === 'haze') return false;
    return isDecember() && !isSeasonalOff();
  };
  const isWeatherSnowMode = () => {
    const ov = getManualOverride();
    if (ov === 'snow') return true;
    if (ov === 'rain' || ov === 'haze') return false;
    return !isDecember() && !isNewYearWindow() && !isWeatherOff() && weatherSnowRequested;
  };
  const shouldRun = () => isHolidayMode() || isWeatherSnowMode();
  const isLightTheme = () => root.dataset.theme === 'light';

  let active = false;
  let rafId = 0;
  let snowCanvas = null;
  let snowCtx = null;
  let pileCanvas = null;
  let pileCtx = null;
  let footerEl = null;
  let grabStyleEl = null;

  let vw = 0;
  let vh = 0;
  let dpr = 1;
  let pileW = 0;
  let pileCanvasH = BASE_PILE_CANVAS_H;
  let cols = 0;
  let heights = new Float32Array(0);
  let sparkles = [];
  let flakes = [];
  let puffs = [];
  let flyingFlakes = [];
  let snowballs = [];
  let clumps = [];
  let impactRings = [];
  let heldBall = null;
  let activeTouchId = null;
  let holdHistory = [];
  let rollTrailCooldown = 0;
  let hoverFlakeCooldown = 0;
  let lastCursorMode = '';
  let calmShrinkTimer = 0;

  // Pointer air wake & snow-kick state
  const pointer = { x: -9999, y: -9999, vx: 0, vy: 0, lastX: -9999, lastY: -9999, active: false, inside: false, time: 0 };

  // Pre-rendered flake sprite cache (crisp & buttery 60-120fps)
  let spritesDark = null;
  let spritesLight = null;

  function makeSpriteSet(light) {
    const sets = [];
    // 0: soft powdery ice sphere
    {
      const s = 32;
      const c = document.createElement('canvas');
      c.width = s; c.height = s;
      const ctx = c.getContext('2d');
      const g = ctx.createRadialGradient(s / 2, s / 2, 0.5, s / 2, s / 2, s / 2);
      if (light) {
        g.addColorStop(0, 'rgba(255,255,255,0.98)');
        g.addColorStop(0.42, 'rgba(218,238,255,0.88)');
        g.addColorStop(0.76, 'rgba(135,192,238,0.34)');
        g.addColorStop(1, 'rgba(135,192,238,0)');
      } else {
        g.addColorStop(0, 'rgba(255,255,255,0.98)');
        g.addColorStop(0.45, 'rgba(232,247,255,0.84)');
        g.addColorStop(0.8, 'rgba(180,230,255,0.22)');
        g.addColorStop(1, 'rgba(180,230,255,0)');
      }
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(s / 2, s / 2, s / 2, 0, Math.PI * 2);
      ctx.fill();
      sets.push(c);
    }

    // 1: 6-branch dendritic crystal
    {
      const s = 48;
      const c = document.createElement('canvas');
      c.width = s; c.height = s;
      const ctx = c.getContext('2d');
      ctx.translate(s / 2, s / 2);
      ctx.strokeStyle = light ? 'rgba(255,255,255,0.96)' : 'rgba(244,251,255,0.95)';
      ctx.shadowColor = light ? 'rgba(80,150,210,0.45)' : 'rgba(170,230,255,0.45)';
      ctx.shadowBlur = 3;
      ctx.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        ctx.save();
        ctx.rotate((i * Math.PI) / 3);
        ctx.lineWidth = 1.65;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -18);
        ctx.stroke();

        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(0, -8); ctx.lineTo(-4.5, -12.5);
        ctx.moveTo(0, -8); ctx.lineTo(4.5, -12.5);
        ctx.moveTo(0, -13); ctx.lineTo(-3.2, -16.2);
        ctx.moveTo(0, -13); ctx.lineTo(3.2, -16.2);
        ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, 2.1, 0, Math.PI * 2);
      ctx.fill();
      sets.push(c);
    }

    // 2: crisp faceted hexagonal plate crystal
    {
      const s = 36;
      const c = document.createElement('canvas');
      c.width = s; c.height = s;
      const ctx = c.getContext('2d');
      ctx.translate(s / 2, s / 2);
      ctx.fillStyle = light ? 'rgba(255,255,255,0.92)' : 'rgba(236,249,255,0.88)';
      ctx.strokeStyle = light ? 'rgba(120,182,226,0.55)' : 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const px = Math.cos(a) * 12;
        const py = Math.sin(a) * 12;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      sets.push(c);
    }
    return sets;
  }

  function ensureSprites() {
    if (!spritesDark) spritesDark = makeSpriteSet(false);
    if (!spritesLight) spritesLight = makeSpriteSet(true);
  }

  function createFlake(randomY) {
    const z = 0.25 + Math.random() * 0.75;
    const r = 1.15 + Math.pow(Math.random(), 1.35) * 3.55 * (0.55 + z * 0.5);
    const kind = r > 3.15 && Math.random() < 0.42 ? 1 : (r > 2.25 && Math.random() < 0.28 ? 2 : 0);
    // Terminal settling speed scales realistically with flake size & depth
    const vt = 22 + Math.pow(r, 1.12) * 12.5 + z * 18;
    return {
      x: Math.random() * Math.max(vw, 320),
      y: randomY ? Math.random() * Math.max(vh, 480) : -14 - Math.random() * 40,
      z,
      r,
      kind,
      vt,
      vx: (Math.random() - 0.5) * 14,
      vy: vt * (0.75 + Math.random() * 0.3),
      alpha: 0.34 + z * 0.56,
      flutterPhase: Math.random() * Math.PI * 2,
      flutterFreq: 1.1 + Math.random() * 1.9,
      flutterAmp: 12 + Math.random() * 22 * (1.25 - r * 0.12),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 1.4,
      tiltPhase: Math.random() * Math.PI * 2,
      tiltFreq: 1.5 + Math.random() * 2.1,
      dragTau: 0.22 + r * 0.11 // larger flakes carry more inertia against sudden gusts
    };
  }

  function syncCanvasSizes() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    vw = window.innerWidth || document.documentElement.clientWidth || 1200;
    vh = window.innerHeight || document.documentElement.clientHeight || 800;

    if (snowCanvas) {
      snowCanvas.width = Math.round(vw * dpr);
      snowCanvas.height = Math.round(vh * dpr);
      snowCanvas.style.width = vw + 'px';
      snowCanvas.style.height = vh + 'px';
      snowCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    if (footerEl && pileCanvas) {
      const nextW = Math.max(1, footerEl.clientWidth || vw);
      const nextCols = Math.max(16, Math.ceil(nextW / CELL_W) + 1);

      if (nextCols !== cols && heights.length > 0) {
        // Resample in-memory session snowbank smoothly across window resizes (never persisted across refresh)
        const nextHeights = new Float32Array(nextCols);
        const oldMax = heights.length - 1;
        const newMax = nextCols - 1;
        for (let i = 0; i < nextCols; i++) {
          const pos = (i / Math.max(1, newMax)) * oldMax;
          const lo = Math.floor(pos);
          const hi = Math.min(oldMax, lo + 1);
          const frac = pos - lo;
          nextHeights[i] = heights[lo] * (1 - frac) + heights[hi] * frac;
        }
        heights = nextHeights;
      } else if (heights.length === 0) {
        heights = new Float32Array(nextCols);
      }

      pileW = nextW;
      cols = nextCols;
      pileCanvas.width = Math.round(pileW * dpr);
      pileCanvas.height = Math.round(pileCanvasH * dpr);
      pileCanvas.style.width = pileW + 'px';
      pileCanvas.style.height = pileCanvasH + 'px';
      pileCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    // Scale target flake density cleanly to viewport area without overloading mobile GPUs
    const targetCount = Math.max(55, Math.min(175, Math.round((vw * vh) / 9500)));
    while (flakes.length < targetCount) flakes.push(createFlake(true));
    if (flakes.length > targetCount) flakes.length = targetCount;
  }

  function resizePileCanvasHeight(nextH) {
    if (!pileCanvas || !pileCtx) return;
    const clamped = Math.max(BASE_PILE_CANVAS_H, Math.min(Math.max(260, Math.round(vh * 0.72)), Math.ceil(nextH)));
    if (clamped === pileCanvasH) return;
    pileCanvasH = clamped;
    pileCanvas.height = Math.round(pileCanvasH * dpr);
    pileCanvas.style.height = pileCanvasH + 'px';
    pileCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function maxSnowCeiling() {
    return Math.max(220, Math.round(vh * 0.68));
  }

  function sampleHeight(fx) {
    if (cols < 2) return 0;
    const c = Math.max(0, Math.min(cols - 1.001, fx / CELL_W));
    const i = Math.floor(c);
    const f = c - i;
    return heights[i] * (1 - f) + heights[i + 1] * f;
  }

  function sampleSlopeNormal(fx) {
    const hL = sampleHeight(fx - CELL_W * 2);
    const hR = sampleHeight(fx + CELL_W * 2);
    // Surface rises as h increases (screen Y goes down), so tangent is (4*CELL_W, hL - hR)
    const tx = 4 * CELL_W;
    const ty = hL - hR;
    const len = Math.hypot(tx, ty) || 1;
    // Outward upward normal in screen coordinates (negative Y is up)
    return { nx: ty / len, ny: -tx / len, tx: tx / len, ty: ty / len };
  }

  function depositSnow(fx, radius, amount, softCap) {
    if (cols < 2 || amount <= 0) return;
    const center = Math.round(fx / CELL_W);
    const span = Math.max(2, Math.round((radius * 2.2) / CELL_W));
    const limit = softCap === false ? maxSnowCeiling() : MAX_PILE_H;
    let weightSum = 0;
    for (let d = -span; d <= span; d++) {
      const idx = center + d;
      if (idx < 0 || idx >= cols) continue;
      weightSum += Math.exp(-(d * d) / (span * 0.85));
    }
    if (weightSum <= 0) return;

    for (let d = -span; d <= span; d++) {
      const idx = center + d;
      if (idx < 0 || idx >= cols) continue;
      const w = Math.exp(-(d * d) / (span * 0.85)) / weightSum;
      if (softCap === false) {
        heights[idx] = Math.min(limit, heights[idx] + amount * w);
      } else {
        // Soft self-limiting compaction for ambient snowfall so drifts round organically
        const room = Math.max(0.08, 1 - heights[idx] / (MAX_PILE_H * 1.15));
        heights[idx] = Math.min(MAX_PILE_H, heights[idx] + amount * w * room);
      }
    }
  }

  // Exact area-conserving deposition for snowball impacts / clump landings (amount is in px²)
  function depositSnowArea(fx, spreadPx, areaPx2, skew) {
    if (cols < 2 || areaPx2 <= 0) return;
    const clampedFx = Math.max(CELL_W * 2, Math.min(pileW - CELL_W * 2, fx));
    const sigma = Math.max(CELL_W * 2.2, spreadPx);
    const halfSpan = Math.max(3, Math.ceil((sigma * 2.6) / CELL_W));
    const center = Math.round(clampedFx / CELL_W);
    const skewVal = Math.max(-0.85, Math.min(0.85, skew || 0));
    const ceiling = maxSnowCeiling();

    let weightSum = 0;
    const weights = [];
    for (let d = -halfSpan; d <= halfSpan; d++) {
      const idx = center + d;
      if (idx < 0 || idx >= cols) continue;
      const u = (d * CELL_W) / sigma;
      // Asymmetric Gaussian lobe biased along throw direction / downhill slope
      const effSigma = (u >= 0 ? (1 + skewVal * 0.65) : (1 - skewVal * 0.65));
      const nu = u / Math.max(0.35, effSigma);
      const w = Math.exp(-nu * nu * 1.18);
      weights.push([idx, w]);
      weightSum += w;
    }
    if (weightSum <= 0) return;

    let maxAfter = 0;
    for (let k = 0; k < weights.length; k++) {
      const idx = weights[k][0];
      const dh = (areaPx2 * (weights[k][1] / weightSum)) / CELL_W;
      heights[idx] = Math.min(ceiling, heights[idx] + dh);
      if (heights[idx] > maxAfter) maxAfter = heights[idx];
    }
    if (maxAfter + 26 > pileCanvasH) {
      resizePileCanvasHeight(maxAfter + 34);
    }
  }

  function spawnImpactPuffs(screenX, screenY, count, vyBias, vxBias) {
    for (let i = 0; i < count; i++) {
      if (puffs.length > 140) break;
      puffs.push({
        x: screenX + (Math.random() - 0.5) * 8,
        y: screenY - 1,
        vx: vxBias + (Math.random() - 0.5) * 65,
        vy: vyBias - 18 - Math.random() * 52,
        r: 0.9 + Math.random() * 1.6,
        life: 0,
        maxLife: 0.45 + Math.random() * 0.55
      });
    }
  }

  function spawnStepFlakes(screenX, screenY, count, vxBias, upwardMin, upwardMax) {
    for (let i = 0; i < count; i++) {
      if (flyingFlakes.length > 160) break;
      const side = Math.random() < 0.5 ? -1 : 1;
      const roll = Math.random();
      const kind = roll < 0.52 ? 1 : (roll < 0.82 ? 2 : 0);
      flyingFlakes.push({
        x: screenX + (Math.random() - 0.5) * 28,
        y: screenY - 2 - Math.random() * 5,
        vx: side * (26 + Math.random() * 92) + vxBias,
        vy: -(upwardMin + Math.random() * (upwardMax - upwardMin)),
        r: 1.5 + Math.random() * 2.35,
        kind,
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 9.5,
        alpha: 0.75 + Math.random() * 0.25,
        life: 0,
        maxLife: 0.55 + Math.random() * 0.55
      });
    }
  }

  function getScrollX() {
    return window.scrollX || window.pageXOffset || 0;
  }

  function getScrollY() {
    return window.scrollY || window.pageYOffset || 0;
  }

  function toWorldRect(rect) {
    if (!rect) return null;
    const sx = getScrollX();
    const sy = getScrollY();
    return {
      left: rect.left + sx,
      right: rect.right + sx,
      top: rect.top + sy,
      bottom: rect.bottom + sy,
      width: rect.width,
      height: rect.height
    };
  }

  function spawnWorldPuffs(wx, wy, count, vyBias, vxBias) {
    const x = wx - getScrollX();
    const y = wy - getScrollY();
    if (x < -140 || x > vw + 140 || y < -140 || y > vh + 140) return;
    spawnImpactPuffs(x, y, count, vyBias, vxBias);
  }

  function spawnWorldFlakes(wx, wy, count, vxBias, upwardMin, upwardMax) {
    const x = wx - getScrollX();
    const y = wy - getScrollY();
    if (x < -140 || x > vw + 140 || y < -140 || y > vh + 140) return;
    spawnStepFlakes(x, y, count, vxBias, upwardMin, upwardMax);
  }

  function stepPilePhysics(dt, wind) {
    if (cols < 3) return;

    // 1. Angle-of-repose granular slumping (more passes when big mounds need to settle naturally)
    let peakH = 0;
    for (let i = 0; i < cols; i++) {
      if (heights[i] > peakH) peakH = heights[i];
    }
    const passes = peakH > MAX_PILE_H ? 5 : 3;
    const maxAllowedSlope = peakH > MAX_PILE_H * 1.2 ? MAX_SLOPE * 0.92 : MAX_SLOPE;
    for (let pass = 0; pass < passes; pass++) {
      for (let i = 0; i < cols - 1; i++) {
        const diff = heights[i] - heights[i + 1];
        if (diff > maxAllowedSlope) {
          const flow = (diff - maxAllowedSlope) * 0.34;
          heights[i] -= flow;
          heights[i + 1] += flow;
        } else if (diff < -maxAllowedSlope) {
          const flow = (-diff - maxAllowedSlope) * 0.34;
          heights[i] += flow;
          heights[i + 1] -= flow;
        }
      }
    }

    // 2. Wind saltation (surface crystals hop downwind off exposed ridges)
    const ceiling = maxSnowCeiling();
    if (Math.abs(wind) > 14) {
      const dir = wind > 0 ? 1 : -1;
      const strength = Math.min(0.22, (Math.abs(wind) - 14) * 0.0038 * dt * 60);
      const start = dir > 0 ? cols - 2 : 1;
      const end = dir > 0 ? 0 : cols - 1;
      for (let i = start; i !== end; i -= dir) {
        const next = i + dir;
        if (heights[i] > heights[next] + 0.35 && heights[i] > 1.5) {
          const drift = Math.min(heights[i] * 0.08, (heights[i] - heights[next]) * strength);
          heights[i] -= drift;
          heights[next] = Math.min(ceiling, heights[next] + drift);
        }
      }
    }

    // 3. Gentle surface cohesion + very slight settling on tall drifts + edge taper
    let prev = heights[0];
    let afterPeak = 0;
    for (let i = 1; i < cols - 1; i++) {
      const cur = heights[i];
      const next = heights[i + 1];
      let h = cur + ((prev + next) * 0.5 - cur) * 0.04;
      prev = cur;
      h = Math.max(0, h);
      heights[i] = h;
      if (h > afterPeak) afterPeak = h;
    }
    heights[0] *= Math.max(0, 1 - 0.5 * dt);
    heights[cols - 1] *= Math.max(0, 1 - 0.5 * dt);

    // Dynamically expand or gently shrink pile canvas height to fit snowball mounds
    if (afterPeak + 24 > pileCanvasH) {
      calmShrinkTimer = 0;
      resizePileCanvasHeight(afterPeak + 34);
    } else if (pileCanvasH > BASE_PILE_CANVAS_H && afterPeak + 40 < pileCanvasH) {
      calmShrinkTimer += dt;
      if (calmShrinkTimer > 1.5) {
        resizePileCanvasHeight(Math.max(BASE_PILE_CANVAS_H, afterPeak + 28));
        calmShrinkTimer = 0;
      }
    } else {
      calmShrinkTimer = 0;
    }

    // 4. Keep subtle glints on thick sunlit drifts
    if (sparkles.length < 22 && Math.random() < dt * 9) {
      const idx = Math.floor(Math.random() * cols);
      if (heights[idx] > 4) {
        sparkles.push({
          x: idx * CELL_W,
          yOff: Math.min(heights[idx] * 0.35, 2 + Math.random() * 6),
          life: 0,
          maxLife: 0.7 + Math.random() * 1.1,
          size: 1.2 + Math.random() * 1.5
        });
      }
    }
  }

  function renderPile(dt) {
    if (!pileCtx || !pileCanvas || cols < 2) return;
    pileCtx.clearRect(0, 0, pileW, pileCanvasH);

    // Quick exit while empty right after page refresh
    let maxH = 0;
    for (let i = 0; i < cols; i++) {
      if (heights[i] > maxH) maxH = heights[i];
    }
    if (maxH < 0.2 && puffs.length === 0) return;

    const baseY = pileCanvasH - 1;
    const light = isLightTheme();

    // Build smooth spline snow silhouette
    pileCtx.save();
    pileCtx.beginPath();
    pileCtx.moveTo(0, baseY);
    pileCtx.lineTo(0, baseY - heights[0]);

    for (let i = 0; i < cols - 1; i++) {
      const x0 = i * CELL_W;
      const y0 = baseY - heights[i];
      const x1 = (i + 1) * CELL_W;
      const y1 = baseY - heights[i + 1];
      const mx = (x0 + x1) * 0.5;
      const my = (y0 + y1) * 0.5;
      pileCtx.quadraticCurveTo(x0, y0, mx, my);
    }
    pileCtx.lineTo(pileW, baseY - heights[cols - 1]);
    pileCtx.lineTo(pileW, baseY);
    pileCtx.closePath();

    // Subsurface snow volume shading
    const topY = Math.max(4, baseY - maxH);
    const bodyGrad = pileCtx.createLinearGradient(0, topY, 0, baseY);
    if (light) {
      bodyGrad.addColorStop(0, 'rgba(255, 255, 255, 0.99)');
      bodyGrad.addColorStop(0.55, 'rgba(235, 246, 255, 0.97)');
      bodyGrad.addColorStop(1, 'rgba(186, 214, 240, 0.95)');
    } else {
      bodyGrad.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
      bodyGrad.addColorStop(0.52, 'rgba(222, 242, 255, 0.92)');
      bodyGrad.addColorStop(1, 'rgba(164, 210, 236, 0.88)');
    }
    pileCtx.fillStyle = bodyGrad;
    pileCtx.fill();

    // Crisp crest highlight along the snow ridge
    pileCtx.beginPath();
    pileCtx.moveTo(0, baseY - heights[0]);
    for (let i = 0; i < cols - 1; i++) {
      const x0 = i * CELL_W;
      const y0 = baseY - heights[i];
      const x1 = (i + 1) * CELL_W;
      const y1 = baseY - heights[i + 1];
      pileCtx.quadraticCurveTo(x0, y0, (x0 + x1) * 0.5, (y0 + y1) * 0.5);
    }
    pileCtx.lineWidth = light ? 1.5 : 1.3;
    pileCtx.strokeStyle = light ? 'rgba(130, 178, 220, 0.55)' : 'rgba(255, 255, 255, 0.9)';
    pileCtx.stroke();

    // Subtle ambient contact shadow where the snowbank rests on the footer border
    const seamGrad = pileCtx.createLinearGradient(0, baseY - 5, 0, baseY);
    seamGrad.addColorStop(0, 'rgba(0,0,0,0)');
    seamGrad.addColorStop(1, light ? 'rgba(40, 95, 145, 0.22)' : 'rgba(0, 16, 36, 0.34)');
    pileCtx.fillStyle = seamGrad;
    pileCtx.fillRect(0, baseY - 5, pileW, 5);

    // Subtle ice crystal glints on thicker drifts
    for (let i = sparkles.length - 1; i >= 0; i--) {
      const sp = sparkles[i];
      sp.life += dt;
      if (sp.life >= sp.maxLife) {
        sparkles.splice(i, 1);
        continue;
      }
      const hHere = sampleHeight(sp.x);
      if (hHere < 3) continue;
      const p = sp.life / sp.maxLife;
      const a = Math.sin(p * Math.PI) * 0.75;
      const sy = baseY - hHere + sp.yOff;
      pileCtx.fillStyle = light ? `rgba(140,205,255,${a})` : `rgba(255,255,255,${a})`;
      pileCtx.beginPath();
      pileCtx.arc(sp.x, sy, sp.size, 0, Math.PI * 2);
      pileCtx.fill();
    }

    pileCtx.restore();
  }

  // ============================================================
  // INTERACTIVE SNOWBALL PHYSICS (unbounded growth, aero drag,
  // wind, Magnus lift, collisions, physics-driven shatter piles)
  // ============================================================
  function ensureGrabStyles() {
    if (grabStyleEl) return;
    grabStyleEl = document.createElement('style');
    grabStyleEl.id = 'pgc-snowball-styles';
    grabStyleEl.textContent = `
      html.pgc-snow-can-grab, html.pgc-snow-can-grab body { cursor: grab !important; }
      html.pgc-snowball-grabbing, html.pgc-snowball-grabbing * {
        cursor: grabbing !important;
        user-select: none !important;
        -webkit-user-select: none !important;
      }
    `;
    document.head.appendChild(grabStyleEl);
  }

  function setCursorMode(mode) {
    if (mode === lastCursorMode) return;
    lastCursorMode = mode;
    root.classList.toggle('pgc-snow-can-grab', mode === 'grab');
    root.classList.toggle('pgc-snowball-grabbing', mode === 'grabbing');
  }

  function makeBallFeature(rFrac) {
    return {
      ang: Math.random() * Math.PI * 2,
      dist: rFrac != null ? rFrac : (0.15 + Math.sqrt(Math.random()) * 0.72),
      size: 0.055 + Math.random() * 0.095,
      shade: Math.random() < 0.58 ? 'dimple' : (Math.random() < 0.65 ? 'bright' : 'glint'),
      alpha: 0.22 + Math.random() * 0.34,
      stretch: 0.7 + Math.random() * 0.6,
      rot: Math.random() * Math.PI
    };
  }

  function createSnowball(x, y, massArea, packing) {
    const safeArea = Math.max(18, massArea);
    const r = Math.sqrt(safeArea / Math.PI);
    const lobes = [];
    for (let i = 0; i < 6; i++) {
      lobes.push({
        freq: i + 2,
        amp: (Math.random() * 0.022 + 0.008) / (1 + i * 0.35),
        phase: Math.random() * Math.PI * 2
      });
    }
    const features = [];
    const initCount = 18;
    for (let i = 0; i < initCount; i++) features.push(makeBallFeature());
    return {
      x,
      y,
      prevX: x,
      prevY: y,
      vx: 0,
      vy: 0,
      ax: 0,
      ay: 0,
      angle: Math.random() * Math.PI * 2,
      omega: 0,
      massArea: safeArea,
      r,
      packing: packing || (0.94 + Math.random() * 0.14),
      squashX: 1,
      squashY: 1,
      squashAng: 0,
      held: false,
      grounded: false,
      dragDist: 0,
      shedAccum: 0,
      // Snowman stacking physics state (unlimited tree depth)
      stackedOn: null,
      stackAngle: -Math.PI * 0.5,
      restAngle: -Math.PI * 0.5,
      stackAngVel: 0,
      embedFrac: 0.15,
      stackDepth: 0,
      stackRoot: null,
      stackSize: 1,
      isStackTop: false,
      stackIndex: 0,
      fromTop: 0,
      stackChild: null,
      tiltAngle: 0,
      faceScale: 0,
      faceVel: 0,
      faceDir: Math.random() < 0.5 ? 1 : -1,
      deco: {},
      lobes,
      features
    };
  }

  function syncBallMass(ball) {
    // True unbounded radius from area (no upper cap!)
    ball.massArea = Math.max(40, ball.massArea);
    ball.r = Math.sqrt(ball.massArea / Math.PI);
    // Keep visual detail rich as the ball grows without exploding array size
    const desiredFeatures = Math.min(MAX_BALL_FEATURES, Math.max(16, Math.round(14 + Math.sqrt(ball.r) * 5.2)));
    while (ball.features.length < desiredFeatures) {
      ball.features.push(makeBallFeature(0.25 + Math.random() * 0.67));
    }
  }

  function ballAeroMass(ball) {
    // 3D volumetric mass scales with r³ for real terminal velocity & wind resistance scaling
    return (4 / 3) * Math.PI * Math.pow(ball.r, 3) * ball.packing * 0.001;
  }

  function normalizeAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  function isInteractiveTarget(el) {
    if (!el || !el.closest) return false;
    return Boolean(el.closest('a, button, input, select, textarea, label, [role="button"], .modal.open, .yt-bar'));
  }

  function findSnowballAt(x, y, pad) {
    const extraPad = pad || 12;
    let best = null;
    let bestScore = Infinity;
    for (let i = snowballs.length - 1; i >= 0; i--) {
      const b = snowballs[i];
      const hitR = b.r + extraPad;
      const dx = x - b.x;
      const dy = y - b.y;
      const dist2 = dx * dx + dy * dy;
      if (dist2 <= hitR * hitR) {
        const dist = Math.sqrt(dist2);
        // Prefer balls where the pointer is strictly inside relative to radius (makes grabbing small heads off big bases effortless)
        const normDist = dist / Math.max(1, b.r);
        const depthBias = b.stackDepth * 0.06;
        const score = normDist - depthBias;
        if (score < bestScore) {
          bestScore = score;
          best = b;
        }
      }
    }
    return best;
  }

  function isOverSnowPile(x, y, footerRect, extraTop) {
    if (!footerRect || cols < 2) return false;
    const fx = x - footerRect.left;
    if (fx < 0 || fx > footerRect.width) return false;
    const clampedFx = Math.max(0, Math.min(footerRect.width, fx));
    const center = Math.round(clampedFx / CELL_W);
    let localMaxH = 0;
    const probeSpan = 2;
    for (let d = -probeSpan; d <= probeSpan; d++) {
      const idx = center + d;
      if (idx >= 0 && idx < cols && heights[idx] > localMaxH) localMaxH = heights[idx];
    }
    if (localMaxH < 1.5) return false;
    const crestY = footerRect.top - localMaxH;
    return y >= crestY - (extraTop || 14) && y <= footerRect.top + 16;
  }

  function recordHoldPoint(x, y, nowMs) {
    holdHistory.push({ x, y, t: nowMs });
    while (holdHistory.length > 16 || (holdHistory.length > 2 && nowMs - holdHistory[0].t > HOLD_HISTORY_MS)) {
      holdHistory.shift();
    }
  }

  function computeReleaseVelocity(nowMs) {
    const recent = holdHistory.filter((p) => nowMs - p.t <= HOLD_HISTORY_MS);
    if (recent.length < 2) return { vx: 0, vy: 0 };
    const first = recent[0];
    const last = recent[recent.length - 1];
    const spanSec = (last.t - first.t) * 0.001;
    if (spanSec < 0.008) return { vx: 0, vy: 0 };
    // Weighted average favoring the final moments before release for crisp tosses
    let wx = 0, wy = 0, wSum = 0;
    for (let i = 1; i < recent.length; i++) {
      const dt = (recent[i].t - recent[i - 1].t) * 0.001;
      if (dt < 0.002) continue;
      const age = (nowMs - recent[i].t) / HOLD_HISTORY_MS;
      const w = Math.max(0.15, 1 - age * 0.72);
      const svx = (recent[i].x - recent[i - 1].x) / dt;
      const svy = (recent[i].y - recent[i - 1].y) / dt;
      wx += svx * w;
      wy += svy * w;
      wSum += w;
    }
    if (wSum <= 0) return { vx: 0, vy: 0 };
    const vx = Math.max(-3600, Math.min(3600, wx / wSum));
    const vy = Math.max(-3600, Math.min(3600, wy / wSum));
    return { vx, vy };
  }

  function isDescendantOf(ball, ancestor) {
    let cur = ball;
    let guard = 0;
    while (cur && guard++ < 512) {
      if (cur === ancestor) return true;
      cur = cur.stackedOn;
    }
    return false;
  }

  function stackContactDist(parent, child, embedFrac) {
    const ef = embedFrac != null ? embedFrac : (child.embedFrac || 0.15);
    const embedPx = Math.min(parent.r, child.r) * ef;
    return Math.max(4, parent.r + child.r - embedPx);
  }

  function detachBall(ball, extraVx, extraVy, extraOmega, puffCount) {
    if (!ball) return;
    const parent = ball.stackedOn;
    if (!parent) return;
    const dist = stackContactDist(parent, ball, ball.embedFrac);
    const seamX = parent.x + Math.cos(ball.stackAngle) * Math.max(2, parent.r * 0.9);
    const seamY = parent.y + Math.sin(ball.stackAngle) * Math.max(2, parent.r * 0.9);
    const tangVx = -Math.sin(ball.stackAngle) * ball.stackAngVel * dist;
    const tangVy = Math.cos(ball.stackAngle) * ball.stackAngVel * dist;

    ball.stackedOn = null;
    ball.stackAngVel = 0;
    ball.grounded = false;
    ball.vx = (parent.vx || 0) + tangVx + (extraVx || 0);
    ball.vy = (parent.vy || 0) + tangVy + (extraVy || 0);
    ball.omega = ball.omega * 0.4 + (extraOmega || 0) + (tangVx / Math.max(8, ball.r)) * 0.4;
    if (puffCount !== 0) {
      spawnWorldPuffs(seamX, seamY, puffCount || 4, -22, (extraVx || 0) * 0.15);
      spawnWorldFlakes(seamX, seamY, Math.max(2, Math.floor((puffCount || 4) * 0.7)), (extraVx || 0) * 0.12, 24, 72);
    }
  }

  function hasStackedChild(parent, ignoreBall) {
    if (!parent) return false;
    for (let i = 0; i < snowballs.length; i++) {
      const b = snowballs[i];
      if (!b._destroyed && b !== ignoreBall && b.stackedOn === parent) return true;
    }
    return false;
  }

  function findStackCandidate(ball, maxGap, maxOffRad) {
    const gapLim = maxGap != null ? maxGap : 18;
    const offLim = maxOffRad != null ? maxOffRad : 0.98;
    let best = null;
    let bestScore = Infinity;

    for (let i = 0; i < snowballs.length; i++) {
      const p = snowballs[i];
      if (p === ball || p._destroyed || p.held) continue;
      if (isDescendantOf(p, ball)) continue;
      // Only stack onto grounded or already-stacked snowballs (prevents mid-air floating stacks)
      if (!p.grounded && !p.stackedOn) continue;
      // Strict single-column rule: two snowballs can never sit on the same supporting snowball
      if (hasStackedChild(p, ball)) continue;

      const dx = ball.x - p.x;
      const dy = ball.y - p.y;
      if (dy > p.r * 0.12) continue; // must be above the lower ball's equator

      const ang = Math.atan2(dy, dx);
      const off = Math.abs(normalizeAngle(ang + Math.PI * 0.5));
      if (off > offLim) continue;

      const dist = Math.hypot(dx, dy);
      const ideal = p.r + ball.r;
      const gap = dist - ideal;
      if (gap > gapLim || gap < -Math.min(p.r, ball.r) * 0.82) continue;

      const score = Math.abs(gap) + off * 14;
      if (score < bestScore) {
        bestScore = score;
        best = p;
      }
    }
    return best;
  }

  function tryStackBallOn(child, parent, impactVn, relVx) {
    if (!child || !parent || child === parent || isDescendantOf(parent, child)) return false;
    // Strict single-column rule: disallow stacking a second ball onto a ball that already supports one
    if (hasStackedChild(parent, child)) return false;
    const dx = child.x - parent.x;
    const dy = child.y - parent.y;
    let ang = Math.atan2(dy, dx);
    // Clamp slightly inside the upper hemisphere so natural placement seats smoothly
    const off = normalizeAngle(ang + Math.PI * 0.5);
    const clampedOff = Math.max(-1.02, Math.min(1.02, off));
    ang = -Math.PI * 0.5 + clampedOff;

    const vn = Math.max(0, impactVn || 0);
    const embedFrac = Math.min(0.24, Math.max(0.13, 0.14 + (vn / 360) * 0.08));
    child.stackedOn = parent;
    child.grounded = false;
    child.held = false;
    child.embedFrac = embedFrac;
    child.stackAngle = ang;
    child.restAngle = ang;

    // Convert incoming horizontal momentum into a cute real damped wobble!
    const dist = stackContactDist(parent, child, embedFrac);
    const tangV = (relVx || 0) * (-Math.sin(ang));
    child.stackAngVel = Math.max(-4.5, Math.min(4.5, tangV / Math.max(12, dist) * 0.65));
    child.vx = parent.vx || 0;
    child.vy = parent.vy || 0;
    child.omega = 0;

    // Facing direction follows slight horizontal drift on placement (like the video's cute profile)
    if (Math.abs(relVx || 0) > 12) {
      child.faceDir = relVx >= 0 ? 1 : -1;
    } else if (Math.abs(dx) > 4) {
      child.faceDir = dx >= 0 ? 1 : -1;
    }

    child.x = parent.x + Math.cos(ang) * dist;
    child.y = parent.y + Math.sin(ang) * dist;
    child.prevX = child.x;
    child.prevY = child.y;

    // Squash feedback & soft snow seam puff
    const squish = Math.min(0.14, 0.03 + vn / 2200);
    child.squashX = 1 + squish;
    child.squashY = 1 - squish * 0.85;
    child.squashAng = 0;
    parent.squashX = 1 + squish * 0.45;
    parent.squashY = 1 - squish * 0.38;
    parent.squashAng = 0;

    const seamX = parent.x + Math.cos(ang) * Math.max(2, parent.r - Math.min(parent.r, child.r) * embedFrac * 0.5);
    const seamY = parent.y + Math.sin(ang) * Math.max(2, parent.r - Math.min(parent.r, child.r) * embedFrac * 0.5);
    spawnWorldPuffs(seamX, seamY, Math.min(8, 3 + Math.round(vn / 75)), -20, (relVx || 0) * 0.1);
    return true;
  }

  function tryGrabAt(x, y, target) {
    if (!active || reduced() || heldBall) return false;
    if (isInteractiveTarget(target)) return false;

    const nowMs = performance.now();
    const wx = x + getScrollX();
    const wy = y + getScrollY();

    // 1. Check if grabbing an existing snowball (in page/world coords — free, grounded, or part of a snowman!)
    const caught = findSnowballAt(wx, wy, 16);
    if (caught) {
      // If pulling a ball off a supporting ball below it, cleanly detach it (carrying any balls stacked ON TOP of it!)
      if (caught.stackedOn) {
        detachBall(caught, 0, -25, 0, 4);
      }
      heldBall = caught;
      caught.held = true;
      caught.grounded = false;
      caught.vx = 0;
      caught.vy = 0;
      caught.ax = 0;
      caught.ay = 0;
      holdHistory = [];
      recordHoldPoint(wx, wy, nowMs);
      setCursorMode('grabbing');
      return true;
    }

    // 2. Check if grabbing snow off the footer snowbank
    const footerWorldRect = toWorldRect(footerEl ? footerEl.getBoundingClientRect() : null);
    if (!isOverSnowPile(wx, wy, footerWorldRect, 14)) return false;

    const fx = Math.max(0, Math.min(footerWorldRect.width, wx - footerWorldRect.left));
    const center = Math.round(fx / CELL_W);
    let localMaxH = 0;
    for (let d = -2; d <= 2; d++) {
      const idx = center + d;
      if (idx >= 0 && idx < cols && heights[idx] > localMaxH) localMaxH = heights[idx];
    }
    if (localMaxH < 1.5) return false;

    const scoopCols = Math.max(5, Math.min(18, Math.round(5 + localMaxH * 0.24)));
    const plannedCarves = [];
    let scoopedArea = 0;
    for (let d = -scoopCols; d <= scoopCols; d++) {
      const idx = center + d;
      if (idx < 0 || idx >= cols || heights[idx] < 0.4) continue;
      const falloff = Math.exp(-(d * d) / (scoopCols * 2.4));
      const carve = Math.min(heights[idx], heights[idx] * 0.85 * falloff);
      plannedCarves.push([idx, carve]);
      scoopedArea += carve * CELL_W;
    }
    if (scoopedArea < 18) return false;
    for (let i = 0; i < plannedCarves.length; i++) {
      heights[plannedCarves[i][0]] -= plannedCarves[i][1];
    }

    // Initial snowball size comes strictly from the actual scooped snow layer
    const startArea = scoopedArea;
    const startR = Math.sqrt(startArea / Math.PI);
    const surfaceY = footerWorldRect.top - sampleHeight(fx);
    const ballY = Math.min(footerWorldRect.top - startR * 0.55, Math.max(surfaceY - startR * 0.15, wy));
    const ball = createSnowball(wx, ballY, startArea);
    ball.held = true;
    snowballs.push(ball);
    heldBall = ball;
    holdHistory = [];
    recordHoldPoint(wx, wy, nowMs);
    spawnWorldPuffs(wx, surfaceY, 5, -28, 0);
    spawnWorldFlakes(wx, surfaceY, 4, 0, 35, 85);
    setCursorMode('grabbing');
    return true;
  }

  function releaseHeldBall() {
    if (!heldBall) return;
    const nowMs = performance.now();
    const rel = computeReleaseVelocity(nowMs);
    const ball = heldBall;
    ball.held = false;
    ball.grounded = false;
    ball.ax = 0;
    ball.ay = 0;
    ball.vx = rel.vx;
    ball.vy = rel.vy;

    const relSpeed = Math.hypot(rel.vx, rel.vy);

    // 1. Gently released on top of another snowball? Stack it seamlessly!
    if (relSpeed < 220) {
      const cand = findStackCandidate(ball, 18, 0.98);
      if (cand) {
        tryStackBallOn(ball, cand, Math.max(18, relSpeed * 0.55), rel.vx);
        heldBall = null;
        holdHistory = [];
        activeTouchId = null;
        setCursorMode('');
        return;
      }
    }

    const footerWorldRect = toWorldRect(footerEl ? footerEl.getBoundingClientRect() : null);
    const fx = footerWorldRect ? Math.max(0, Math.min(footerWorldRect.width, ball.x - footerWorldRect.left)) : 0;
    const surfaceY = footerWorldRect ? footerWorldRect.top - sampleHeight(fx) : Infinity;
    const nearGround = footerWorldRect && (ball.y + ball.r >= surfaceY - 18);

    // 2. If gently placed on the ground without throwing, let it stay still peacefully
    if (nearGround && relSpeed < 90) {
      ball.vx = rel.vx * 0.25;
      ball.vy = Math.max(0, rel.vy * 0.2);
      ball.omega = ball.vx / Math.max(8, ball.r);
      ball.grounded = true;
    } else {
      // Slight angular momentum impulse from release motion + existing roll spin
      ball.omega = ball.omega * 0.8 + (rel.vx / Math.max(10, ball.r)) * 0.38 + (Math.random() - 0.5) * 0.9;
      // Tiny organic slip only for mid-air drops so identical static drops behave subtly differently
      if (relSpeed < 25) {
        ball.vx += (Math.random() - 0.5) * 14;
        ball.omega += (Math.random() - 0.5) * 1.1;
      }
    }
    heldBall = null;
    holdHistory = [];
    activeTouchId = null;
    setCursorMode('');
  }

  // Circle vs heightfield granular scoop while rolling/dragging over snow piles
  function collectSnowWhileRolling(ball, footerRect, dt) {
    if (!footerRect || cols < 2) return;
    const fx = ball.x - footerRect.left;
    const stepDx = ball.x - ball.prevX;
    const stepDy = ball.y - ball.prevY;
    const stepDist = Math.hypot(stepDx, stepDy);
    ball.dragDist += stepDist;

    // Spin visually whenever moving horizontally over or near the pile
    const r = ball.r;
    if (fx + r < 0 || fx - r > footerRect.width) return;

    const minCol = Math.max(0, Math.floor((fx - r) / CELL_W));
    const maxCol = Math.min(cols - 1, Math.ceil((fx + r) / CELL_W));

    // Rolling pickup rate scales naturally with horizontal sweep and downward press
    const moveFactor = Math.min(0.95, 1 - Math.exp(-(Math.abs(stepDx) + Math.max(0, stepDy) * 0.7) / 11));
    const contactGrip = Math.max(moveFactor, 0.08 * (1 - Math.exp(-dt * 12)));
    let collectedArea = 0;
    let contactSumX = 0;
    let contactCount = 0;
    let contactMinY = footerRect.top;

    for (let i = minCol; i <= maxCol; i++) {
      const colX = i * CELL_W;
      const dx = colX - fx;
      if (Math.abs(dx) >= r) continue;
      const chordH = Math.sqrt(r * r - dx * dx);
      const circleBottomY = ball.y + chordH;
      const surfaceY = footerRect.top - heights[i];
      if (circleBottomY <= surfaceY || heights[i] <= 0.15) continue;

      const penetration = Math.min(heights[i], circleBottomY - surfaceY);
      const centerWeight = 0.55 + 0.45 * (chordH / Math.max(1, r));
      const carve = Math.min(heights[i], penetration * contactGrip * centerWeight);
      if (carve <= 0.01) continue;

      heights[i] -= carve;
      collectedArea += carve * CELL_W;
      contactSumX += footerRect.left + colX;
      contactCount++;
      if (surfaceY < contactMinY) contactMinY = surfaceY;
    }

    if (contactCount > 0 && collectedArea > 0) {
      // Unbounded growth: snow area scooped directly increases ball cross-sectional area
      ball.massArea += collectedArea;
      // Gently compact the snowball slightly the further it's rolled
      ball.packing = Math.min(1.24, ball.packing + collectedArea * 0.000018);
      syncBallMass(ball);

      // Rolling torque coupled to real surface motion
      const rollSpin = stepDx / Math.max(6, ball.r);
      ball.angle += rollSpin;
      ball.omega = ball.omega * 0.65 + (rollSpin / Math.max(0.008, dt)) * 0.35;

      // Subtle organic shape mutation from newly adhered uneven snow
      if (collectedArea > 4 && Math.random() < 0.38) {
        const lobe = ball.lobes[Math.floor(Math.random() * ball.lobes.length)];
        lobe.amp = Math.max(0.006, Math.min(0.042, lobe.amp + (Math.random() - 0.5) * 0.008));
        lobe.phase += (Math.random() - 0.5) * 0.35;
      }

      // Snow-spray trail behind rolling ball
      rollTrailCooldown -= dt;
      if (rollTrailCooldown <= 0 && stepDist > 0.8) {
        const contactX = contactSumX / contactCount;
        const speedBias = Math.max(-120, Math.min(120, -stepDx * 6));
        const puffN = Math.max(1, Math.min(5, Math.round(collectedArea * 0.045)));
        spawnWorldPuffs(contactX, contactMinY, puffN, -18, speedBias);
        if (stepDist > 2.2) {
          spawnWorldFlakes(contactX, contactMinY, Math.min(4, puffN), speedBias * 0.8, 30, 88);
        }
        rollTrailCooldown = 0.032;
      }
    }
  }

  function spawnClump(x, y, vx, vy, areaPx2, packing) {
    if (clumps.length >= MAX_CLUMPS) return null;
    const r = Math.max(1.8, Math.sqrt(Math.max(8, areaPx2) / Math.PI));
    const clump = {
      x,
      y,
      vx,
      vy,
      r,
      area: areaPx2,
      packing: packing || 1,
      angle: Math.random() * Math.PI * 2,
      omega: (Math.random() - 0.5) * 16,
      sides: 5 + Math.floor(Math.random() * 3),
      verts: [],
      alpha: 0.92 + Math.random() * 0.08,
      life: 0,
      maxLife: 4.5
    };
    for (let s = 0; s < clump.sides; s++) {
      clump.verts.push(0.72 + Math.random() * 0.42);
    }
    clumps.push(clump);
    return clump;
  }

  // Shatter snowball on impact into a physically unique, mass-conserving pile + flying clumps + powder
  function shatterSnowball(ball, footerRect, fx, impactY, normal, vn, vt) {
    const speed = Math.hypot(ball.vx, ball.vy);
    const totalArea = ball.massArea;
    const r = ball.r;

    // Normalized energy ratio governs how violently the snowball spreads vs mounds up
    // Gentle drop (vn ~ 180) -> tight tall mound; hard slam (vn ~ 1100+) -> wide crater & wild scatter
    const energy = Math.min(1.6, Math.max(0.06, (vn * vn + vt * vt * 0.45) / (680 * 680)));
    const looseness = Math.max(0.4, Math.min(1.3, 1.48 - ball.packing * 0.48));
    const shearDir = vt >= 0 ? 1 : -1;
    const slopeBias = Math.max(-0.6, Math.min(0.6, normal.nx * 1.8));
    const velocityBias = Math.max(-0.7, Math.min(0.7, (vt / 560)));
    const combinedSkew = Math.max(-0.85, Math.min(0.85, velocityBias + slopeBias));

    // Variable micro-jitter reflecting random crystalline fracture planes inside the snowball
    const fractureRand = 0.86 + Math.random() * 0.28;

    // 1. Mass conservation split: core mound + directional splash lobe + flying physical clumps + powder dust
    const chunkFrac = Math.min(0.48, Math.max(0.14, (0.15 + energy * 0.22) * looseness * fractureRand));
    const powderFrac = Math.min(0.18, Math.max(0.04, (0.04 + energy * 0.08) * looseness));
    const lobeFrac = Math.min(0.36, Math.max(0.12, (Math.abs(vt) / 680) * 0.28 + Math.abs(normal.nx) * 0.22 + energy * 0.08));
    const coreFrac = Math.max(0.22, 1 - chunkFrac - powderFrac - lobeFrac);
    const normSum = coreFrac + lobeFrac + chunkFrac + powderFrac;

    const coreArea = totalArea * (coreFrac / normSum);
    const lobeArea = totalArea * (lobeFrac / normSum);
    const chunkBudgetArea = totalArea * (chunkFrac / normSum);
    const powderArea = totalArea * (powderFrac / normSum);

    // 2. Deposit main core pile right below impact (tall & narrow for soft drop, wide & flatter for high slam)
    const coreSpread = Math.max(CELL_W * 3, r * (0.95 + energy * 1.05 * looseness) * (0.9 + Math.random() * 0.22));
    depositSnowArea(fx, coreSpread, coreArea, combinedSkew * 0.55);

    // 3. Deposit asymmetric splash lobe displaced along throw velocity and downhill slope
    const lobeOffset = (vt * 0.055 + normal.nx * r * 1.4 + (Math.random() - 0.5) * r * 0.9) * (0.75 + energy * 0.5);
    const lobeSpread = Math.max(CELL_W * 4, r * (1.15 + energy * 1.3) * (0.85 + Math.random() * 0.35));
    depositSnowArea(fx + lobeOffset, lobeSpread, lobeArea, combinedSkew);

    // Small splash rim peaks on opposite side for high-velocity impacts (real cratering!)
    if (energy > 0.38) {
      const oppOffset = -shearDir * r * (0.85 + energy * 0.65);
      const backRim = Math.min(coreArea * 0.16, lobeArea * 0.35);
      depositSnowArea(fx + oppOffset, r * 0.85, backRim, -combinedSkew * 0.3);
      // Slight carve at exact center of fast slam so rim looks sculpted
      const cIdx = Math.round(fx / CELL_W);
      const craterW = Math.max(2, Math.round(r * 0.55 / CELL_W));
      for (let d = -craterW; d <= craterW; d++) {
        const idx = cIdx + d;
        if (idx < 0 || idx >= cols) continue;
        const falloff = Math.exp(-(d * d) / Math.max(1, craterW * craterW * 0.5));
        const scoop = Math.min(heights[idx] * 0.28, (backRim * 0.7 / (craterW * 2 * CELL_W)) * falloff);
        heights[idx] -= scoop;
      }
    }

    // 4. Spawn physical ballistic snow clumps carrying real mass (they land and grow the pile where they fall!)
    const clumpCount = Math.min(34, Math.max(6, Math.round(5 + Math.sqrt(r) * 2.1 + energy * 12)));
    let remainingChunkArea = chunkBudgetArea;
    for (let i = 0; i < clumpCount; i++) {
      const share = i === clumpCount - 1
        ? remainingChunkArea
        : remainingChunkArea * (0.35 + Math.random() * 0.65) / (clumpCount - i);
      remainingChunkArea = Math.max(0, remainingChunkArea - share);
      if (share <= 1) continue;

      // Eject around surface normal hemisphere, biased by incoming tangential momentum & spin
      const spreadAngle = (Math.random() - 0.5) * Math.PI * (0.88 + Math.min(0.25, energy * 0.18));
      const baseAngle = Math.atan2(normal.ny, normal.nx);
      const ang = baseAngle + spreadAngle;
      const ejectSpeed = (75 + energy * 240 + Math.sqrt(r) * 14) * (0.45 + Math.random() * 0.95);
      const spinThrow = ball.omega * r * (0.14 + Math.random() * 0.2);

      const cvx = Math.cos(ang) * ejectSpeed + vt * (0.38 + Math.random() * 0.42) + spinThrow;
      const cvy = Math.sin(ang) * ejectSpeed - Math.min(260, vn * (0.18 + Math.random() * 0.28));
      const spawnOff = (Math.random() - 0.5) * r * 1.1;
      spawnClump(
        ball.x + spawnOff,
        impactY - 3 - Math.random() * Math.min(18, r * 0.5),
        cvx,
        cvy,
        share,
        ball.packing * (0.85 + Math.random() * 0.25)
      );
    }

    // 5. Fine powder spray puffs & tumbling crystals (carry remaining powder area back down)
    const puffN = Math.min(36, Math.max(8, Math.round(7 + Math.sqrt(r) * 2.5 + energy * 14)));
    spawnWorldPuffs(ball.x, impactY, puffN, -Math.min(160, vn * 0.22 + 30), vt * 0.35);
    const flakeN = Math.min(32, Math.max(6, Math.round(5 + Math.sqrt(r) * 2.0 + energy * 12)));
    spawnWorldFlakes(ball.x, impactY, flakeN, vt * 0.32, 65, 165 + energy * 180);
    // Deposit tiny share of fine powder that instantly settles around the impact zone
    depositSnowArea(fx + (Math.random() - 0.5) * r * 0.6, r * (1.8 + energy * 1.4), powderArea * 0.65, combinedSkew * 0.7);

    // 6. Subtle brief expanding frost-mist ring scaled to impact energy
    if (impactRings.length < MAX_IMPACT_RINGS && speed > 60) {
      impactRings.push({
        x: ball.x,
        y: impactY,
        rx: Math.max(6, r * 0.55),
        maxRx: Math.max(20, r * (1.8 + energy * 1.6)),
        life: 0,
        maxLife: 0.28 + Math.min(0.28, energy * 0.16)
      });
    }
  }

  function stepDecoSpring(b, key, active, dt) {
    if (!b.deco) b.deco = {};
    let s = b.deco[key];
    if (!s) {
      if (!active) return 0;
      s = { v: 0, dv: 0 };
      b.deco[key] = s;
    }
    const target = active ? 1 : 0;
    if (dt > 0) {
      const k = active ? 165 : 235;
      const c = active ? 14 : 22;
      s.dv += ((target - s.v) * k - s.dv * c) * dt;
      s.v = Math.max(0, Math.min(1.25, s.v + s.dv * dt));
      if (!active && s.v < 0.01 && Math.abs(s.dv) < 0.04) {
        s.v = 0;
        s.dv = 0;
      }
    }
    return s.v;
  }

  function recomputeStackTopology(dt) {
    const n = snowballs.length;
    const childrenMap = new Map();
    const roots = [];

    for (let i = 0; i < n; i++) {
      const b = snowballs[i];
      if (b._destroyed) continue;
      if (b.stackedOn && (b.stackedOn._destroyed || isDescendantOf(b.stackedOn, b))) {
        b.stackedOn = null;
      }
      if (b.stackedOn) {
        let arr = childrenMap.get(b.stackedOn);
        if (!arr) { arr = []; childrenMap.set(b.stackedOn, arr); }
        arr.push(b);
      } else {
        roots.push(b);
      }
      b.isStackTop = false;
      b.stackDepth = 0;
      b.stackIndex = 0;
      b.fromTop = 0;
      b.stackChild = null;
      b.stackSize = 1;
      b.stackRoot = b;
    }

    // Strict invariant: if two balls ever ended up on the same parent, keep the more centered one
    childrenMap.forEach((arr, parent) => {
      if (arr.length <= 1) return;
      arr.sort((u, v) => {
        const du = Math.abs(normalizeAngle(u.stackAngle + Math.PI * 0.5));
        const dv = Math.abs(normalizeAngle(v.stackAngle + Math.PI * 0.5));
        return du - dv;
      });
      const keeper = arr[0];
      for (let k = 1; k < arr.length; k++) {
        const extra = arr[k];
        detachBall(extra, (extra.x >= parent.x ? 1 : -1) * 55, -25, 0, 3);
        roots.push(extra);
      }
      childrenMap.set(parent, [keeper]);
    });

    const order = [];
    for (let ri = 0; ri < roots.length; ri++) {
      const rootBall = roots[ri];
      const members = [];
      let cur = rootBall;
      let guard = 0;
      while (cur && guard++ < 1024) {
        cur.stackRoot = rootBall;
        cur.stackDepth = members.length;
        cur.stackIndex = members.length;
        members.push(cur);
        order.push(cur);
        const kids = childrenMap.get(cur);
        if (kids && kids.length > 0) {
          cur.stackChild = kids[0];
          cur = kids[0];
        } else {
          cur.stackChild = null;
          cur = null;
        }
      }
      const size = members.length;
      for (let mi = 0; mi < size; mi++) {
        members[mi].stackSize = size;
        members[mi].fromTop = size - 1 - mi;
      }
      if (size >= 2) {
        members[size - 1].isStackTop = true;
      }
    }

    // Smooth spring animations for all progressive snowman layer decorations
    for (let i = 0; i < n; i++) {
      const b = snowballs[i];
      if (b._destroyed) continue;
      const sz = b.stackSize;
      const isHead = b.isStackTop && sz >= 2;
      const target = isHead ? 1 : 0;
      if (dt > 0) {
        const k = target > 0 ? 155 : 220;
        const c = target > 0 ? 15 : 22;
        b.faceVel += ((target - b.faceScale) * k - b.faceVel * c) * dt;
        b.faceScale = Math.max(0, Math.min(1.22, b.faceScale + b.faceVel * dt));
        if (target === 0 && b.faceScale < 0.01 && Math.abs(b.faceVel) < 0.05) {
          b.faceScale = 0;
          b.faceVel = 0;
        }
      }

      // Layer 3: Cozy knit scarf around the neck seam between head & torso
      stepDecoSpring(b, 'scarf', isHead && sz >= 3 && Boolean(b.stackedOn), dt);
      // Layer 4: Twig stick arms on upper torso (fromTop === 1) & coal buttons on belly (fromTop === 2)
      stepDecoSpring(b, 'arms', sz >= 4 && b.fromTop === 1, dt);
      stepDecoSpring(b, 'buttons', sz >= 4 && b.fromTop === 2, dt);
      // Layer 5: Classic top hat on head
      stepDecoSpring(b, 'hat', isHead && sz >= 5, dt);
      // Layer 6: Cheerful pebble smile + rosy cheeks on head
      stepDecoSpring(b, 'smile', isHead && sz >= 6, dt);
      // Layer 7: Cozy knitted mittens on the twig arms
      stepDecoSpring(b, 'mittens', sz >= 7 && b.fromTop === 1, dt);
      // Layer 8: Gold hat buckle & holly sprig tucked into the hat band
      stepDecoSpring(b, 'holly', isHead && sz >= 8, dt);
      // Layer 9: Festive candy cane held in a mittened twig hand
      stepDecoSpring(b, 'cane', sz >= 9 && b.fromTop === 1, dt);
      // Layer 10: Glowing string of mini fairy lights draped across the snowman body
      stepDecoSpring(b, 'lights', sz >= 10 && b.fromTop >= 1 && b.fromTop <= sz - 2, dt);
      // Layer 11: Shining golden star topper above the top hat
      stepDecoSpring(b, 'star', isHead && sz >= 11, dt);
      // Layer 12+: Each additional ball unlocks one brand-new festive charm on the next lower body layer!
      stepDecoSpring(b, 'charm', sz >= 12 && b.fromTop >= 3 && b.fromTop <= sz - 9, dt);
    }

    return { childrenMap, order, roots };
  }

  function stepStackedPhysics(dt, wind, footerRect, topo) {
    const { childrenMap, order } = topo;
    if (order.length === 0) return;

    // 1. Compute subtree real 3D volumetric mass, center of mass, and wind torque bottom-up
    const subMass = new Map();
    const subComX = new Map();
    const subComY = new Map();
    const subWindX = new Map();

    for (let i = order.length - 1; i >= 0; i--) {
      const b = order[i];
      const mSelf = ballAeroMass(b);
      let m = mSelf;
      let mx = mSelf * b.x;
      let my = mSelf * b.y;
      let wx = wind * Math.abs(wind) * 0.0022 * b.r * (0.6 + b.stackDepth * 0.08);
      const kids = childrenMap.get(b);
      if (kids) {
        for (let k = 0; k < kids.length; k++) {
          const ch = kids[k];
          const cm = subMass.get(ch) || 0;
          m += cm;
          mx += cm * (subComX.get(ch) || ch.x);
          my += cm * (subComY.get(ch) || ch.y);
          wx += subWindX.get(ch) || 0;
        }
      }
      subMass.set(b, m);
      subComX.set(b, mx / Math.max(0.0001, m));
      subComY.set(b, my / Math.max(0.0001, m));
      subWindX.set(b, wx);
    }

    // 2. Integrate every stacked joint top-down using real gravitational, inertial, and wind torques
    for (let i = 0; i < order.length; i++) {
      const b = order[i];
      const p = b.stackedOn;
      if (!p || p._destroyed || b._destroyed) {
        // Check if a grounded root ball's entire snowman center-of-mass leans far past its footprint
        if (b.grounded && !b.held && b.stackSize >= 2) {
          const kids = childrenMap.get(b);
          if (kids && kids.length > 0) {
            const totalM = subMass.get(b) || ballAeroMass(b);
            const selfM = ballAeroMass(b);
            const aboveM = Math.max(0.0001, totalM - selfM);
            const aboveComX = ((subComX.get(b) || b.x) * totalM - b.x * selfM) / aboveM;
            const leanOffset = aboveComX - b.x;
            const baseLimit = b.r * 0.88;
            if (Math.abs(leanOffset) > baseLimit) {
              // Whole tower tips sideways! Roll the base in the direction of lean
              const dir = leanOffset >= 0 ? 1 : -1;
              const push = Math.min(240, (Math.abs(leanOffset) - baseLimit) * 8);
              b.vx += dir * push * dt * 6;
              b.grounded = false;
            }
          }
        }
        // Smoothly damp tilt back toward upright for free/grounded balls
        if (!b.stackedOn) {
          b.tiltAngle *= Math.exp(-8 * dt);
        }
        continue;
      }

      const dist = stackContactDist(p, b, b.embedFrac);
      const pivotX = p.x + Math.cos(b.stackAngle) * Math.max(2, p.r - Math.min(p.r, b.r) * b.embedFrac * 0.5);
      const pivotY = p.y + Math.sin(b.stackAngle) * Math.max(2, p.r - Math.min(p.r, b.r) * b.embedFrac * 0.5);

      const mSub = subMass.get(b) || ballAeroMass(b);
      const comX = subComX.get(b) || b.x;
      const comY = subComY.get(b) || b.y;
      const dxCom = comX - pivotX;
      const dyCom = comY - pivotY;
      const lever2 = Math.max(25, dxCom * dxCom + dyCom * dyCom);
      const Isub = Math.max(10, mSub * (lever2 + 0.4 * b.r * b.r));

      // Real torques about the contact seam (+angle = clockwise/right in screen coords)
      const tauGrav = mSub * SNOW_GRAVITY * dxCom;
      const windForce = subWindX.get(b) || 0;
      const tauWind = windForce * Math.max(8, -dyCom);

      // d'Alembert inertial torque from moving/shaking the supporting ball underneath
      const parentAx = Math.max(-4200, Math.min(4200, p.ax || 0));
      const parentAy = Math.max(-4200, Math.min(4200, p.ay || 0));
      const tauInert = mSub * (-parentAx * Math.max(8, -dyCom) - parentAy * dxCom);

      // Packed-snow seam contact footprint & yield torque (normal friction + sintered wet-snow cohesion)
      const pack = Math.min(p.packing, b.packing);
      const contactR = Math.min(p.r, b.r) * (0.48 + b.embedFrac * 1.1);
      const tauYield = mSub * SNOW_GRAVITY * contactR * 0.85 + 165 * Math.pow(contactR, 3) * pack;

      const totalExternalTau = tauGrav + tauWind + tauInert;
      const absExt = Math.abs(totalExternalTau);
      const leanAngle = Math.abs(normalizeAngle(b.stackAngle + Math.PI * 0.5));

      // Joint snaps if gravitational/inertial/wind torque overwhelms the snow bond OR leaned past 58 deg!
      if (absExt > tauYield || leanAngle > 1.04) {
        const snapDir = totalExternalTau >= 0 ? 1 : -1;
        const excessRatio = Math.min(2.5, Math.max(0.15, (absExt - tauYield * 0.8) / Math.max(1, tauYield)));
        const whipVx = snapDir * (45 + excessRatio * 140) + (p.vx || 0) * 0.25;
        const whipVy = -Math.min(110, excessRatio * 55);
        detachBall(b, whipVx, whipVy, snapDir * (1.2 + excessRatio * 2.2), 5);
        continue;
      }

      // Viscoelastic packed-snow spring restores gently toward the seated restAngle
      const springK = (mSub * SNOW_GRAVITY * contactR * 0.95 + 190 * Math.pow(contactR, 3) * pack) * 1.25;
      const dampingC = 2 * Math.sqrt(Math.max(1, springK * Isub)) * 0.58;
      const angErr = normalizeAngle(b.restAngle - b.stackAngle);
      const tauSpring = springK * angErr;
      const tauDamp = -dampingC * b.stackAngVel;

      // Combine real rotational dynamics
      const angAcc = (totalExternalTau + tauSpring + tauDamp) / Isub;
      b.stackAngVel += angAcc * dt;
      b.stackAngVel = Math.max(-9, Math.min(9, b.stackAngVel));
      b.stackAngle += b.stackAngVel * dt;

      // Propagate acceleration downward-to-upward so shaking a base whips the top ball realistically
      b.prevX = b.x;
      b.prevY = b.y;
      b.x = p.x + Math.cos(b.stackAngle) * dist;
      b.y = p.y + Math.sin(b.stackAngle) * dist;

      const rawVx = (b.x - b.prevX) / Math.max(0.008, dt);
      const rawVy = (b.y - b.prevY) / Math.max(0.008, dt);
      const dvx = rawVx - (b.vx || 0);
      const dvy = rawVy - (b.vy || 0);
      const instAx = Math.abs(dvx) < 12 ? 0 : Math.max(-4200, Math.min(4200, dvx / Math.max(0.008, dt)));
      const instAy = Math.abs(dvy) < 12 ? 0 : Math.max(-4200, Math.min(4200, dvy / Math.max(0.008, dt)));
      b.ax = (b.ax || 0) * 0.5 + instAx * 0.5;
      b.ay = (b.ay || 0) * 0.5 + instAy * 0.5;
      b.vx = rawVx;
      b.vy = rawVy;

      // Gently propagate parent's lateral motion torque into the next tier up
      if (Math.abs(p.ax || 0) > 160) {
        b.ax = b.ax * 0.45 + p.ax * 0.55;
      }

      // Tilt angle of the ball's face & silhouette tracks the stack joint lean
      b.tiltAngle = normalizeAngle(b.stackAngle + Math.PI * 0.5);

      // Gentle squash recovery
      b.squashX += (1 - b.squashX) * Math.min(1, 14 * dt);
      b.squashY += (1 - b.squashY) * Math.min(1, 14 * dt);

      // If a leaning snowman swings an upper ball right down into the snowbank, detach it!
      if (footerRect) {
        const fx = Math.max(0, Math.min(footerRect.width, b.x - footerRect.left));
        const surfaceY = footerRect.top - sampleHeight(fx);
        if (b.y + b.r * 0.84 >= surfaceY && p !== heldBall) {
          detachBall(b, b.vx * 0.2, 0, 0, 4);
        }
      }
    }
  }

  function stepSnowballs(dt, t, wind, footerRect) {
    if (snowballs.length === 0) return;

    // 1. Update held snowball position, acceleration (for inertial shake-to-break!) & rolling pickup
    if (heldBall) {
      const oldX = heldBall.x;
      const oldY = heldBall.y;
      const oldVx = heldBall.vx || 0;
      const oldVy = heldBall.vy || 0;
      heldBall.prevX = oldX;
      heldBall.prevY = oldY;

      const sx = getScrollX();
      const sy = getScrollY();
      let targetX = pointer.x + sx;
      let targetY = pointer.y + sy;

      // Gently prevent dragging the ball way below the footer top edge so rolling feels crisp & solid
      if (footerRect) {
        const maxCenterY = footerRect.top - Math.max(0, heldBall.r - Math.min(heldBall.r * 0.48, 28));
        if (targetY > maxCenterY) targetY = maxCenterY;
      }

      // Smooth damped tracking so huge heavy balls have subtle physical heft without feeling laggy
      const heft = Math.max(0.42, 1 - Math.log10(Math.max(10, heldBall.r)) * 0.18);
      const follow = 1 - Math.exp(-32 * heft * dt);
      heldBall.x += (targetX - heldBall.x) * follow;
      heldBall.y += (targetY - heldBall.y) * follow;

      // Keep horizontally within viewport/page width (allowing half of a huge ball to graze edge)
      const edgePad = Math.min(heldBall.r * 0.6, vw * 0.3);
      heldBall.x = Math.max(sx - edgePad, Math.min(sx + vw + edgePad, heldBall.x));

      const instVx = (heldBall.x - oldX) / Math.max(0.008, dt);
      const instVy = (heldBall.y - oldY) / Math.max(0.008, dt);
      heldBall.vx = instVx;
      heldBall.vy = instVy;
      const rawAx = (instVx - oldVx) / Math.max(0.008, dt);
      const rawAy = (instVy - oldVy) / Math.max(0.008, dt);
      heldBall.ax = (heldBall.ax || 0) * 0.35 + Math.max(-5200, Math.min(5200, rawAx)) * 0.65;
      heldBall.ay = (heldBall.ay || 0) * 0.35 + Math.max(-5200, Math.min(5200, rawAy)) * 0.65;

      collectSnowWhileRolling(heldBall, footerRect, dt);

      // Gentle squash when pressed firmly against the pile
      heldBall.squashX += (1 - heldBall.squashX) * Math.min(1, 14 * dt);
      heldBall.squashY += (1 - heldBall.squashY) * Math.min(1, 14 * dt);
    }

    // 2. Step free-falling & grounded root snowballs with substeps (stacked balls are solved via tree physics)
    const activeRoots = [];
    for (let i = 0; i < snowballs.length; i++) {
      const b = snowballs[i];
      if (!b.held && !b.stackedOn) activeRoots.push(b);
    }

    const subSteps = 2;
    const sdt = dt / subSteps;

    for (let s = 0; s < subSteps; s++) {
      // Ball-to-ball collisions (handles stacking, elastic bounce, knocking over snowmen, and shattering!)
      for (let i = 0; i < snowballs.length; i++) {
        const a = snowballs[i];
        if (a._destroyed || a.held) continue;
        for (let j = i + 1; j < snowballs.length; j++) {
          const b = snowballs[j];
          if (b._destroyed || b.held) continue;

          // Skip collisions between balls already attached in the same stack tree
          if (a.stackedOn === b || b.stackedOn === a) continue;
          if (a.stackRoot && b.stackRoot && a.stackRoot === b.stackRoot && (a.stackedOn || b.stackedOn)) continue;

          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const minD = a.r + b.r;
          const dist2 = dx * dx + dy * dy;
          if (dist2 >= minD * minD || dist2 < 0.0001) continue;

          const dist = Math.sqrt(dist2);
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = minD - dist;

          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          const vn = -(rvx * nx + rvy * ny); // positive when approaching
          const tx = -ny, ty = nx;
          const vt = rvx * tx + rvy * ty;

          // Check soft landing stack opportunity when one free ball lands on top of a grounded/stacked ball
          const aStatic = a.grounded || Boolean(a.stackedOn);
          const bStatic = b.grounded || Boolean(b.stackedOn);
          if (aStatic !== bStatic) {
            const mover = aStatic ? b : a;
            const base = aStatic ? a : b;
            // Vector pointing from base -> mover
            const toMoverX = (mover.x - base.x) / dist;
            const toMoverY = (mover.y - base.y) / dist;
            const ang = Math.atan2(toMoverY, toMoverX);
            const offVert = Math.abs(normalizeAngle(ang + Math.PI * 0.5));
            const stackThreshold = 345 + (Math.min(mover.packing, base.packing) - 0.9) * 180;
            const shatterHitThreshold = 460 + (Math.min(mover.packing, base.packing) - 0.9) * 180;

            if (!hasStackedChild(base, mover) && offVert <= 1.02 && vn >= 0 && vn < stackThreshold) {
              tryStackBallOn(mover, base, vn, mover.vx - base.vx);
              continue;
            }

            // Hard fast slam into a snowman: shatter the projectile and knock loose/wobble the struck stack!
            if (vn >= shatterHitThreshold) {
              const hitX = base.x + toMoverX * base.r;
              const hitY = base.y + toMoverY * base.r;
              const hitNormal = { nx: toMoverX, ny: toMoverY, tx: -toMoverY, ty: toMoverX };
              shatterSnowball(mover, footerRect, footerRect ? Math.max(0, Math.min(footerRect.width, hitX - footerRect.left)) : hitX, hitY, hitNormal, vn, vt);
              mover._destroyed = true;
              // Transfer real knockback impulse to the struck ball & topple it if hit hard!
              const ma = ballAeroMass(mover);
              const mb = ballAeroMass(base);
              const knockRatio = Math.min(2.2, ma / Math.max(1, mb));
              if (base.stackedOn) {
                base.stackAngVel += (toMoverX >= 0 ? -1 : 1) * Math.min(8, vn * 0.008 * knockRatio);
                if (vn * knockRatio > 420) {
                  detachBall(base, -toMoverX * vn * 0.45 * knockRatio, -90, (Math.random() - 0.5) * 4, 6);
                }
              } else {
                base.vx -= toMoverX * Math.min(480, vn * 0.35 * knockRatio);
                base.grounded = false;
              }
              continue;
            }
          }

          // Standard inelastic collision between free balls (or glancing side hit on a snowman)
          const ma = aStatic ? ballAeroMass(a) * 1.35 : ballAeroMass(a);
          const mb = bStatic ? ballAeroMass(b) * 1.35 : ballAeroMass(b);
          const invSum = 1 / (ma + mb);

          if (!a.stackedOn) {
            a.x -= nx * overlap * (mb * invSum);
            a.y -= ny * overlap * (mb * invSum);
          }
          if (!b.stackedOn) {
            b.x += nx * overlap * (ma * invSum);
            b.y += ny * overlap * (ma * invSum);
          }

          if (vn <= 0) continue;

          const restitution = 0.22; // packed snow is inelastic
          const impulse = (1 + restitution) * vn / (1 / ma + 1 / mb);
          if (!a.stackedOn) {
            a.vx -= (impulse / ma) * nx;
            a.vy -= (impulse / ma) * ny;
            a.omega += (vt * 0.025) / Math.max(8, a.r);
            if (a.grounded && Math.abs(impulse / ma) > 65) a.grounded = false;
          } else {
            a.stackAngVel += (-impulse / Math.max(10, ma * a.r)) * (ny < 0.5 ? 1.4 : 0.6) * (nx >= 0 ? -1 : 1);
          }
          if (!b.stackedOn) {
            b.vx += (impulse / mb) * nx;
            b.vy += (impulse / mb) * ny;
            b.omega -= (vt * 0.025) / Math.max(8, b.r);
            if (b.grounded && Math.abs(impulse / mb) > 65) b.grounded = false;
          } else {
            b.stackAngVel += (impulse / Math.max(10, mb * b.r)) * (ny < 0.5 ? 1.4 : 0.6) * (nx >= 0 ? 1 : -1);
          }

          if (vn > 140) {
            spawnWorldPuffs(a.x + nx * a.r, a.y + ny * a.r, 5, -25, 0);
            spawnWorldFlakes(a.x + nx * a.r, a.y + ny * a.r, 4, 0, 30, 90);
          }
        }
      }

      // Forces, integration & boundary/footer collisions for free & grounded root snowballs
      for (let i = activeRoots.length - 1; i >= 0; i--) {
        const b = activeRoots[i];
        if (b._destroyed || b.stackedOn) continue;
        b.prevX = b.x;
        b.prevY = b.y;
        const prevVx = b.vx;
        const prevVy = b.vy;

        const m = Math.max(0.0001, ballAeroMass(b));
        const crossArea = Math.PI * b.r * b.r;
        const I = Math.max(0.0001, 0.4 * m * b.r * b.r);

        // Local air velocity matches global wind + curl turbulence
        const airVx = wind * 1.15 + Math.sin(b.y * 0.006 + b.x * 0.0025 + t * 0.85) * 18;
        const airVy = Math.cos(b.x * 0.005 - t * 0.6) * 8;
        const relVx = b.vx - airVx;
        const relVy = b.vy - airVy;
        const relSpeed = Math.hypot(relVx, relVy);

        // 1. Quadratic aerodynamic drag (scales with A / m ~ 1 / r!)
        const dragMag = 0.5 * AIR_DENSITY * SNOW_DRAG_COEFF * crossArea * relSpeed * relSpeed * 0.14;
        let ax = 0;
        let ay = SNOW_GRAVITY;
        if (relSpeed > 0.01) {
          ax -= (dragMag * (relVx / relSpeed)) / m;
          ay -= (dragMag * (relVy / relSpeed)) / m;
        }

        // 2. Magnus lift perpendicular to relative velocity (spin curves the flight path!)
        const magnusK = 0.00018 * AIR_DENSITY * Math.pow(b.r, 3);
        const fmx = -magnusK * b.omega * relVy * 16;
        const fmy = magnusK * b.omega * relVx * 16;
        ax += fmx / m;
        ay += fmy / m;

        // 3. Angular drag slows spin smoothly
        const angDragTorque = -b.omega * 0.000012 * Math.pow(b.r, 4) * (1 + Math.abs(b.omega) * 0.35);
        b.omega += (angDragTorque / I) * sdt;
        b.omega *= Math.exp(-0.35 * sdt);

        b.vx += ax * sdt;
        b.vy += ay * sdt;
        b.x += b.vx * sdt;
        b.y += b.vy * sdt;
        b.angle += b.omega * sdt;

        // Subtle aerodynamic wake shedding during fast throws or high spin
        const speed = Math.hypot(b.vx, b.vy);
        if (s === 0 && (speed > 420 || Math.abs(b.omega) > 9) && b.massArea > 120) {
          b.shedAccum += dt * (speed * 0.004 + Math.abs(b.omega) * 0.08);
          if (b.shedAccum >= 1) {
            const drop = Math.floor(b.shedAccum);
            b.shedAccum -= drop;
            spawnWorldPuffs(b.x - (b.vx / Math.max(1, speed)) * b.r * 0.8, b.y - (b.vy / Math.max(1, speed)) * b.r * 0.8, 1, -12, -b.vx * 0.1);
            b.massArea = Math.max(85, b.massArea - drop * 1.4);
            syncBallMass(b);
          }
        }

        // Subtle velocity squash-and-stretch visual feedback
        const stretch = Math.min(0.14, speed / 9500);
        b.squashX += ((1 + stretch) - b.squashX) * Math.min(1, 16 * sdt);
        b.squashY += ((1 - stretch * 0.72) - b.squashY) * Math.min(1, 16 * sdt);
        b.squashAng = Math.atan2(b.vy, b.vx);

        // Side page/viewport walls: inelastic snow bounce with spin transfer & powder puff
        const worldMinX = footerRect ? footerRect.left : 0;
        const worldMaxX = footerRect ? footerRect.right : vw;
        if (b.x - b.r < worldMinX) {
          b.x = worldMinX + b.r;
          const impactVx = Math.abs(b.vx);
          const rest = Math.max(0.18, 0.36 - (b.packing - 0.9) * 0.2);
          b.vx = impactVx * rest;
          b.omega += (b.vy / Math.max(10, b.r)) * 0.35;
          b.vy *= 0.88;
          if (impactVx > 110) {
            spawnWorldPuffs(worldMinX + 2, b.y, Math.min(8, 2 + Math.round(b.r * 0.12)), -18, 45);
          }
        } else if (b.x + b.r > worldMaxX) {
          b.x = worldMaxX - b.r;
          const impactVx = Math.abs(b.vx);
          const rest = Math.max(0.18, 0.36 - (b.packing - 0.9) * 0.2);
          b.vx = -impactVx * rest;
          b.omega -= (b.vy / Math.max(10, b.r)) * 0.35;
          b.vy *= 0.88;
          if (impactVx > 110) {
            spawnWorldPuffs(worldMaxX - 2, b.y, Math.min(8, 2 + Math.round(b.r * 0.12)), -18, -45);
          }
        }

        // Contact with the footer / snowbank surface: only shatter when thrown or fallen with enough force!
        if (footerRect) {
          const fx = Math.max(0, Math.min(footerRect.width, b.x - footerRect.left));
          const surfaceY = footerRect.top - sampleHeight(fx);
          const restY = surfaceY - b.r * 0.86;
          if (b.y >= restY) {
            const normal = sampleSlopeNormal(fx);
            const vnRaw = -(b.vx * normal.nx + b.vy * normal.ny);
            const vt = b.vx * normal.tx + b.vy * normal.ty;
            // Force threshold: gentle placement or low drop (~<25px) stays intact; fall or throw shatters!
            const shatterThreshold = 230 + (b.packing - 0.9) * 140;
            const impactSpeed = Math.hypot(Math.max(0, vnRaw), Math.max(0, Math.abs(vt) - 180) * 0.65);

            if (!b.grounded && (vnRaw >= shatterThreshold || impactSpeed >= shatterThreshold * 1.15)) {
              // Detach any balls riding on this shattering base so they tumble realistically!
              for (let ci = 0; ci < snowballs.length; ci++) {
                if (snowballs[ci].stackedOn === b) {
                  detachBall(snowballs[ci], (Math.random() - 0.5) * 90, -60, (Math.random() - 0.5) * 3, 4);
                }
              }
              shatterSnowball(b, footerRect, fx, Math.min(footerRect.top, surfaceY), normal, Math.max(95, vnRaw), vt);
              b._destroyed = true;
              continue;
            }

            // Settle / rest / roll gently along the snowbank without shattering
            b.y = restY;
            if (vnRaw > 75) {
              // Tiny soft thud puff + dampened inelastic bounce
              if (s === 0) spawnWorldPuffs(b.x, surfaceY, 3, -18, vt * 0.12);
              const rest = Math.max(0.08, 0.18 - (b.packing - 0.9) * 0.1);
              b.vy = Math.min(0, -vnRaw * rest);
              b.vx *= 0.86;
              b.grounded = false;
            } else {
              b.grounded = true;
              // Gently roll downhill on steep slopes, damp cleanly to a stop on flat snow
              const slopeAcc = SNOW_GRAVITY * normal.ty * (b.stackSize >= 2 ? 0.18 : 0.55);
              const vTang = vt + slopeAcc * sdt;
              const friction = Math.exp(-(b.stackSize >= 2 ? 6.5 : 3.4) * sdt);
              let nextVt = Math.abs(vTang) < (b.stackSize >= 2 ? 8 : 4) && Math.abs(slopeAcc) < 40 ? 0 : vTang * friction;
              b.vx = nextVt * normal.tx;
              b.vy = nextVt * normal.ty;
              if (Math.abs(b.vy) < 4) b.vy = 0;
              b.omega = nextVt / Math.max(6, b.r);
              if (s === 0 && Math.abs(nextVt) > 14 && b.stackSize === 1) {
                collectSnowWhileRolling(b, footerRect, dt);
              }
            }
          } else {
            b.grounded = false;
          }
        } else if (b.y - b.r > Math.max(document.documentElement.scrollHeight || vh, vh) + 260) {
          b._destroyed = true;
        }

        // Track smoothed acceleration on roots so sudden stops/bounces wobble stacked upper balls!
        b.ax = (b.ax || 0) * 0.45 + Math.max(-4200, Math.min(4200, (b.vx - prevVx) / Math.max(0.008, sdt))) * 0.55;
        b.ay = (b.ay || 0) * 0.45 + Math.max(-4200, Math.min(4200, (b.vy - prevVy) / Math.max(0.008, sdt))) * 0.55;
      }
    }

    // 3. Recompute stack tree topology & step real-physics stacked joints (unlimited height!)
    const topo = recomputeStackTopology(dt);
    stepStackedPhysics(dt, wind, footerRect, topo);

    // Re-sync face ownership cleanly if any joints broke during this frame
    recomputeStackTopology(0);

    // Remove destroyed snowballs
    for (let i = snowballs.length - 1; i >= 0; i--) {
      if (snowballs[i]._destroyed) {
        const dead = snowballs[i];
        // Safety: detach any remaining children pointing at dead ball
        for (let j = 0; j < snowballs.length; j++) {
          if (snowballs[j].stackedOn === dead) detachBall(snowballs[j], 0, -40, 0, 2);
        }
        if (heldBall === dead) heldBall = null;
        snowballs.splice(i, 1);
      }
    }
  }

  function stepClumps(dt, wind, footerRect) {
    for (let i = clumps.length - 1; i >= 0; i--) {
      const c = clumps[i];
      c.life += dt;
      if (c.life >= c.maxLife) {
        clumps.splice(i, 1);
        continue;
      }
      // Clumps experience gravity + lighter wind drag proportional to size
      const drag = Math.max(0.45, 2.2 - c.r * 0.12);
      c.vx += (wind * 0.85 - c.vx) * Math.min(1, drag * 0.35 * dt);
      c.vy += SNOW_GRAVITY * 0.88 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.angle += c.omega * dt;

      const clumpMinX = footerRect ? footerRect.left : 0;
      const clumpMaxX = footerRect ? footerRect.right : vw;
      if (c.x < clumpMinX + c.r) {
        c.x = clumpMinX + c.r;
        c.vx = Math.abs(c.vx) * 0.28;
      } else if (c.x > clumpMaxX - c.r) {
        c.x = clumpMaxX - c.r;
        c.vx = -Math.abs(c.vx) * 0.28;
      }

      if (footerRect && c.vy > 0) {
        const fx = c.x - footerRect.left;
        if (fx >= -c.r && fx <= footerRect.width + c.r) {
          const clampedFx = Math.max(0, Math.min(footerRect.width, fx));
          const surfaceY = footerRect.top - sampleHeight(clampedFx);
          if (c.y + c.r * 0.65 >= surfaceY) {
            depositSnowArea(clampedFx, Math.max(CELL_W * 2.2, c.r * 2.1), c.area, c.vx / 480);
            if (c.r > 3.2) {
              spawnWorldPuffs(c.x, surfaceY, 2, -16, c.vx * 0.15);
            }
            clumps.splice(i, 1);
            continue;
          }
        }
      } else if (c.y > Math.max(document.documentElement.scrollHeight || vh, vh) + 180) {
        clumps.splice(i, 1);
      }
    }
  }

  function getDecoScale(b, key) {
    return (b && b.deco && b.deco[key]) ? b.deco[key].v : 0;
  }

  function renderSnowmanBackDeco(ctx, b, light) {
    const armsSc = getDecoScale(b, 'arms');
    if (armsSc <= 0.02) return;
    const r = b.r;
    const mittensSc = getDecoScale(b, 'mittens');
    const caneSc = getDecoScale(b, 'cane');
    const dir = (b.stackChild && b.stackChild.faceDir) || b.faceDir || 1;
    const sides = [-1, 1];

    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.tiltAngle || 0);

    for (let si = 0; si < sides.length; si++) {
      const s = sides[si];
      const armLen = Math.max(12, r * 1.48) * armsSc;
      const startX = s * r * 0.72;
      const startY = -r * 0.06;
      const elbowX = s * (r * 0.72 + armLen * 0.56);
      const elbowY = -r * 0.14 - armLen * 0.22;
      const tipX = s * (r * 0.72 + armLen);
      const tipY = -r * 0.24 - armLen * 0.42;

      // Dark wood twig arm with subtle organic bark highlight
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = light ? '#573923' : '#6c462b';
      ctx.lineWidth = Math.max(1.8, r * 0.13);
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.quadraticCurveTo(elbowX, elbowY + r * 0.08, tipX, tipY);
      ctx.stroke();

      // Forked twig fingers
      ctx.lineWidth = Math.max(1.1, r * 0.075);
      const forkBaseX = tipX - s * armLen * 0.16;
      const forkBaseY = tipY + armLen * 0.08;
      ctx.beginPath();
      ctx.moveTo(forkBaseX, forkBaseY);
      ctx.lineTo(tipX + s * r * 0.14, tipY - r * 0.34 * armsSc);
      ctx.moveTo(forkBaseX, forkBaseY);
      ctx.lineTo(tipX + s * r * 0.24 * armsSc, tipY + r * 0.16 * armsSc);
      ctx.stroke();

      // Subtle bark highlight
      ctx.strokeStyle = 'rgba(205, 165, 128, 0.28)';
      ctx.lineWidth = Math.max(0.6, r * 0.032);
      ctx.beginPath();
      ctx.moveTo(startX, startY - 0.8);
      ctx.quadraticCurveTo(elbowX, elbowY + r * 0.05, tipX - s * 1, tipY - 0.8);
      ctx.stroke();

      // Layer 9: Candy cane held playfully in the facing mittened hand
      if (caneSc > 0.02 && s === dir) {
        ctx.save();
        ctx.translate(tipX, tipY);
        ctx.rotate(s * 0.16);
        ctx.scale(caneSc, caneSc);
        const ch = Math.max(13, r * 0.92);
        const cw = Math.max(2.6, r * 0.15);
        const hookR = Math.max(3, r * 0.2);

        // White cane body
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = cw;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0, ch * 0.38);
        ctx.lineTo(0, -ch * 0.45);
        ctx.arc(s * hookR, -ch * 0.45, hookR, Math.PI, 0, s < 0);
        ctx.stroke();

        // Red candy stripes
        ctx.strokeStyle = '#e02f3f';
        ctx.lineWidth = cw * 0.92;
        ctx.setLineDash([cw * 1.15, cw * 1.2]);
        ctx.beginPath();
        ctx.moveTo(0, ch * 0.38);
        ctx.lineTo(0, -ch * 0.45);
        ctx.arc(s * hookR, -ch * 0.45, hookR, Math.PI, 0, s < 0);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // Layer 7: Cozy knitted red mittens with fluffy white cuff
      if (mittensSc > 0.02) {
        ctx.save();
        ctx.translate(tipX, tipY);
        ctx.rotate(s * -0.45);
        ctx.scale(mittensSc, mittensSc);
        const mr = Math.max(3.6, r * 0.24);
        ctx.fillStyle = '#cf2635';
        ctx.beginPath();
        ctx.ellipse(s * mr * 0.25, -mr * 0.15, mr * 0.85, mr * 1.05, 0, 0, Math.PI * 2);
        ctx.fill();
        // Thumb
        ctx.beginPath();
        ctx.ellipse(-s * mr * 0.55, mr * 0.05, mr * 0.45, mr * 0.34, s * -0.55, 0, Math.PI * 2);
        ctx.fill();
        // Subtle knit highlight
        ctx.fillStyle = 'rgba(255, 195, 198, 0.35)';
        ctx.beginPath();
        ctx.ellipse(s * mr * 0.05, -mr * 0.52, mr * 0.32, mr * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
        // Fluffy white cuff
        ctx.fillStyle = '#f8fbff';
        ctx.strokeStyle = light ? 'rgba(130, 172, 210, 0.4)' : 'rgba(255, 255, 255, 0.5)';
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.roundRect(-mr * 0.78, mr * 0.48, mr * 1.56, mr * 0.62, mr * 0.3);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
    }

    ctx.restore();
  }

  function renderSnowmanScarf(ctx, head, light, t, wind) {
    const sc = getDecoScale(head, 'scarf');
    const torso = head.stackedOn;
    if (sc <= 0.02 || !torso) return;

    const minR = Math.min(head.r, torso.r);
    const seamAng = head.stackAngle;
    const seamX = torso.x + Math.cos(seamAng) * Math.max(2, torso.r - minR * head.embedFrac * 0.45);
    const seamY = torso.y + Math.sin(seamAng) * Math.max(2, torso.r - minR * head.embedFrac * 0.45);
    const dir = head.faceDir || 1;
    const neckW = minR * 1.82;
    const bandH = Math.max(4.5, minR * 0.44);
    const flutter = Math.sin(t * 2.6 + head.x * 0.02) * 0.08 + Math.max(-0.28, Math.min(0.28, wind * 0.0055));

    ctx.save();
    ctx.translate(seamX, seamY);
    ctx.rotate(head.tiltAngle || 0);
    ctx.scale(sc, sc);

    // Draped dangling scarf tail (sways gently in the December wind!)
    ctx.save();
    const knotX = -dir * neckW * 0.24;
    const knotY = bandH * 0.2;
    ctx.translate(knotX, knotY);
    ctx.rotate((-dir * 0.14) + flutter);

    const tailW = Math.max(4, minR * 0.36);
    const tailLen = Math.max(11, minR * 1.18);

    // Soft cast shadow behind scarf tail
    ctx.fillStyle = light ? 'rgba(30, 62, 95, 0.2)' : 'rgba(6, 22, 42, 0.32)';
    ctx.beginPath();
    ctx.roundRect(-tailW * 0.5 + 1, 1.5, tailW, tailLen, tailW * 0.26);
    ctx.fill();

    // Main tail body
    const tailGrad = ctx.createLinearGradient(-tailW * 0.5, 0, tailW * 0.5, tailLen);
    tailGrad.addColorStop(0, '#dc2b3a');
    tailGrad.addColorStop(0.55, '#c01d2c');
    tailGrad.addColorStop(1, '#9b1320');
    ctx.fillStyle = tailGrad;
    ctx.beginPath();
    ctx.roundRect(-tailW * 0.5, 0, tailW, tailLen, tailW * 0.26);
    ctx.fill();

    // Cream knit stripes near the bottom of the tail
    ctx.fillStyle = 'rgba(255, 245, 234, 0.9)';
    ctx.fillRect(-tailW * 0.48, tailLen * 0.56, tailW * 0.96, Math.max(1.5, tailLen * 0.12));
    ctx.fillRect(-tailW * 0.48, tailLen * 0.78, tailW * 0.96, Math.max(1.2, tailLen * 0.08));

    // Fringe tassels
    ctx.strokeStyle = '#f8ebe0';
    ctx.lineWidth = Math.max(0.8, tailW * 0.14);
    ctx.lineCap = 'round';
    for (let fi = -1; fi <= 1; fi++) {
      ctx.beginPath();
      ctx.moveTo(fi * tailW * 0.28, tailLen - 0.5);
      ctx.lineTo(fi * tailW * 0.32, tailLen + Math.max(2.2, minR * 0.18));
      ctx.stroke();
    }
    ctx.restore();

    // Subtle neck collar shadow
    ctx.fillStyle = light ? 'rgba(30, 62, 95, 0.22)' : 'rgba(6, 22, 42, 0.34)';
    ctx.beginPath();
    ctx.roundRect(-neckW * 0.5, -bandH * 0.36 + 2, neckW, bandH, bandH * 0.48);
    ctx.fill();

    // Main wrapped neck band
    const bandGrad = ctx.createLinearGradient(0, -bandH * 0.5, 0, bandH * 0.5);
    bandGrad.addColorStop(0, '#f03e4c');
    bandGrad.addColorStop(0.5, '#c91f2e');
    bandGrad.addColorStop(1, '#98121f');
    ctx.fillStyle = bandGrad;
    ctx.beginPath();
    ctx.roundRect(-neckW * 0.5, -bandH * 0.5, neckW, bandH, bandH * 0.48);
    ctx.fill();

    // Festive diagonal cream stripes clipped inside the band
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(-neckW * 0.5, -bandH * 0.5, neckW, bandH, bandH * 0.48);
    ctx.clip();
    ctx.fillStyle = 'rgba(255, 245, 234, 0.72)';
    const stripeStep = Math.max(5, bandH * 1.15);
    for (let sx = -neckW * 0.55; sx < neckW * 0.55; sx += stripeStep) {
      ctx.beginPath();
      ctx.moveTo(sx, -bandH * 0.6);
      ctx.lineTo(sx + stripeStep * 0.34, -bandH * 0.6);
      ctx.lineTo(sx + stripeStep * 0.1, bandH * 0.6);
      ctx.lineTo(sx - stripeStep * 0.24, bandH * 0.6);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Soft side knot loop
    ctx.fillStyle = '#e02f3f';
    ctx.beginPath();
    ctx.ellipse(knotX, 0, bandH * 0.58, bandH * 0.56, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 210, 214, 0.32)';
    ctx.beginPath();
    ctx.ellipse(knotX - bandH * 0.12, -bandH * 0.15, bandH * 0.22, bandH * 0.18, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function renderSnowmanButtons(ctx, b, light) {
    const sc = getDecoScale(b, 'buttons');
    if (sc <= 0.02) return;
    const r = b.r;
    const dir = (b.stackRoot && b.stackRoot.faceDir) || b.faceDir || 1;
    const cx = dir * r * 0.08;
    const btnR = Math.max(1.6, r * 0.105);
    const ys = [-r * 0.34, 0, r * 0.34];

    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.tiltAngle || 0);
    ctx.scale(sc, sc);
    for (let i = 0; i < ys.length; i++) {
      const bx = cx + (i === 1 ? dir * r * 0.03 : 0);
      const by = ys[i];
      ctx.fillStyle = light ? '#222830' : '#181e25';
      ctx.beginPath();
      ctx.arc(bx, by, btnR, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
      ctx.beginPath();
      ctx.arc(bx - btnR * 0.26, by - btnR * 0.26, Math.max(0.45, btnR * 0.28), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function renderSnowmanHat(ctx, b, light, t) {
    const hatSc = getDecoScale(b, 'hat');
    if (hatSc <= 0.02) return;
    const hollySc = getDecoScale(b, 'holly');
    const starSc = getDecoScale(b, 'star');
    const r = b.r;
    const dir = b.faceDir || 1;

    ctx.save();
    ctx.rotate(b.tiltAngle || 0);
    ctx.translate(dir * r * 0.03, -r * 0.84);
    ctx.rotate(dir * 0.06);
    ctx.scale(hatSc, hatSc);

    const brimW = r * 2.15;
    const brimH = Math.max(3.5, r * 0.28);
    const crownW = r * 1.32;
    const crownH = Math.max(10, r * 1.12);
    const bandH = Math.max(3.2, crownH * 0.24);

    // Subtle soft shadow cast by hat brim onto forehead
    ctx.fillStyle = light ? 'rgba(28, 56, 86, 0.22)' : 'rgba(6, 20, 40, 0.36)';
    ctx.beginPath();
    ctx.ellipse(0, brimH * 0.35, brimW * 0.45, brimH * 0.48, 0, 0, Math.PI * 2);
    ctx.fill();

    // Felt crown (slight subtle taper for classic storybook top hat)
    const crownGrad = ctx.createLinearGradient(-crownW * 0.5, -crownH, crownW * 0.5, 0);
    crownGrad.addColorStop(0, '#3a424c');
    crownGrad.addColorStop(0.38, '#232830');
    crownGrad.addColorStop(1, '#14171c');
    ctx.fillStyle = crownGrad;
    ctx.beginPath();
    ctx.moveTo(-crownW * 0.47, 0);
    ctx.lineTo(-crownW * 0.54, -crownH);
    ctx.quadraticCurveTo(0, -crownH - r * 0.08, crownW * 0.54, -crownH);
    ctx.lineTo(crownW * 0.47, 0);
    ctx.closePath();
    ctx.fill();

    // Soft top highlight rim on crown
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = Math.max(0.7, r * 0.03);
    ctx.beginPath();
    ctx.moveTo(-crownW * 0.5, -crownH + 1);
    ctx.quadraticCurveTo(0, -crownH - r * 0.05, crownW * 0.5, -crownH + 1);
    ctx.stroke();

    // Festive red ribbon band
    const ribGrad = ctx.createLinearGradient(0, -bandH, 0, 0);
    ribGrad.addColorStop(0, '#ef3c49');
    ribGrad.addColorStop(1, '#a91623');
    ctx.fillStyle = ribGrad;
    ctx.beginPath();
    ctx.rect(-crownW * 0.485, -bandH - 1, crownW * 0.97, bandH);
    ctx.fill();

    // Curved brim
    ctx.fillStyle = '#1b1f26';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.ellipse(0, 0, brimW * 0.5, brimH * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Layer 8: Gold hat buckle + festive holly leaves & red berries
    if (hollySc > 0.02) {
      ctx.save();
      ctx.scale(hollySc, hollySc);
      // Gold rectangular buckle centered on ribbon
      const bw = Math.max(3.8, crownW * 0.22);
      const bh = Math.max(3.2, bandH * 0.92);
      ctx.strokeStyle = '#ffd15c';
      ctx.lineWidth = Math.max(1.1, r * 0.06);
      ctx.beginPath();
      ctx.roundRect(-bw * 0.5, -bandH * 0.5 - bh * 0.5 - 1, bw, bh, 1.2);
      ctx.stroke();

      // Holly sprig tucked to the right/facing side
      ctx.save();
      ctx.translate(dir * crownW * 0.34, -bandH * 0.85);
      const leafL = Math.max(4, r * 0.32);
      const leafAngles = [-0.65, 0.45];
      ctx.fillStyle = '#1d7d3f';
      for (let li = 0; li < 2; li++) {
        ctx.save();
        ctx.rotate(dir * leafAngles[li]);
        ctx.beginPath();
        ctx.ellipse(dir * leafL * 0.45, 0, leafL * 0.56, leafL * 0.26, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = '#e62e3e';
      const br = Math.max(1.2, r * 0.08);
      ctx.beginPath();
      ctx.arc(0, 0, br, 0, Math.PI * 2);
      ctx.arc(dir * br * 1.15, -br * 0.55, br * 0.9, 0, Math.PI * 2);
      ctx.arc(dir * br * 0.65, br * 0.95, br * 0.85, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.restore();
    }

    // Layer 11: Shining golden star topper hovering right above the hat!
    if (starSc > 0.02) {
      const pulse = 0.9 + Math.sin(t * 3.8 + b.x * 0.03) * 0.12;
      const starY = -crownH - r * 0.42;
      const outerR = Math.max(5.5, r * 0.42) * pulse;
      const innerR = outerR * 0.44;
      const extraGlow = Math.min(0.45, Math.max(0, (b.stackSize - 11) * 0.05));

      ctx.save();
      ctx.translate(0, starY);
      ctx.scale(starSc, starSc);

      // Soft radial golden halo (brightens softly with extra layers past 11!)
      const halo = ctx.createRadialGradient(0, 0, innerR * 0.2, 0, 0, outerR * (2.1 + extraGlow));
      halo.addColorStop(0, `rgba(255, 232, 128, ${(0.72 + extraGlow * 0.5).toFixed(3)})`);
      halo.addColorStop(0.45, `rgba(255, 198, 66, ${(0.28 + extraGlow * 0.35).toFixed(3)})`);
      halo.addColorStop(1, 'rgba(255, 198, 66, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, outerR * (2.1 + extraGlow), 0, Math.PI * 2);
      ctx.fill();

      // 5-pointed star body
      ctx.fillStyle = '#ffe066';
      ctx.strokeStyle = '#d48d0f';
      ctx.lineWidth = Math.max(0.7, r * 0.03);
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI * 0.5 + (i * Math.PI) / 5;
        const rad = i % 2 === 0 ? outerR : innerR;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.restore();
    }

    ctx.restore();
  }

  function renderSnowmanFairyLights(ctx, b, light, t) {
    const sc = getDecoScale(b, 'lights');
    if (sc <= 0.02) return;
    const r = b.r;
    const colors = ['#ffd95a', '#ff4d5a', '#4de08a', '#64cfff'];
    const phaseBase = b.stackIndex * 1.4;

    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.tiltAngle || 0);
    ctx.scale(sc, sc);

    // Thin dark-green festooned wire curving gently across the front of the snowball
    const xL = -r * 0.88;
    const xR = r * 0.88;
    const yStart = -r * 0.28 + (b.stackIndex % 2 === 0 ? 0 : r * 0.14);
    const yEnd = r * 0.28 - (b.stackIndex % 2 === 0 ? r * 0.14 : 0);
    const ctrlY = Math.max(yStart, yEnd) + r * 0.34;

    ctx.strokeStyle = light ? 'rgba(28, 72, 42, 0.72)' : 'rgba(22, 62, 36, 0.82)';
    ctx.lineWidth = Math.max(0.85, r * 0.045);
    ctx.beginPath();
    ctx.moveTo(xL, yStart);
    ctx.quadraticCurveTo(0, ctrlY, xR, yEnd);
    ctx.stroke();

    // Mini glowing bulbs along the curve
    const bulbCount = 5;
    for (let i = 0; i < bulbCount; i++) {
      const u = (i + 0.5) / bulbCount;
      const mu = 1 - u;
      const bx = mu * mu * xL + 2 * mu * u * 0 + u * u * xR;
      const by = mu * mu * yStart + 2 * mu * u * ctrlY + u * u * yEnd;
      const col = colors[(i + b.stackIndex) % colors.length];
      const glow = 0.65 + 0.35 * Math.sin(t * 4.2 + phaseBase + i * 1.3);
      const br = Math.max(1.5, r * 0.088);

      ctx.save();
      ctx.globalAlpha = glow * 0.55;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(bx, by + br * 0.4, br * 2.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.96;
      ctx.beginPath();
      ctx.arc(bx, by + br * 0.35, br, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.beginPath();
      ctx.arc(bx - br * 0.25, by + br * 0.1, br * 0.34, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  function renderSnowmanExtraCharm(ctx, b, light, t) {
    const sc = getDecoScale(b, 'charm');
    if (sc <= 0.02) return;
    const r = b.r;
    const charmType = (b.fromTop - 3) % 8;
    const palette = ['#e63946', '#2a9d8f', '#f4a261', '#5fa8ff', '#a855f7', '#e9c46a'];
    const accent = palette[(b.fromTop + Math.floor((b.fromTop - 3) / 8)) % palette.length];
    const cr = Math.max(2.6, r * 0.22);

    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.tiltAngle || 0);
    ctx.scale(sc, sc);

    if (charmType === 0) {
      // Peppermint swirl button
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = 'rgba(200, 40, 50, 0.45)';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.arc(0, 0, cr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e02f3f';
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, cr * 0.92, a, a + 0.55);
        ctx.closePath();
        ctx.fill();
      }
    } else if (charmType === 1) {
      // Ribbon bow
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.ellipse(-cr * 0.72, 0, cr * 0.68, cr * 0.44, -0.25, 0, Math.PI * 2);
      ctx.ellipse(cr * 0.72, 0, cr * 0.68, cr * 0.44, 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffe599';
      ctx.beginPath();
      ctx.arc(0, 0, cr * 0.3, 0, Math.PI * 2);
      ctx.fill();
    } else if (charmType === 2) {
      // Glossy ornament bauble
      ctx.fillStyle = '#ffd15c';
      ctx.fillRect(-cr * 0.25, -cr * 1.15, cr * 0.5, cr * 0.35);
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(0, 0, cr * 0.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath();
      ctx.arc(-cr * 0.28, -cr * 0.3, cr * 0.26, 0, Math.PI * 2);
      ctx.fill();
    } else if (charmType === 3) {
      // Holly leaf & berry pin
      ctx.fillStyle = '#1d7d3f';
      ctx.beginPath();
      ctx.ellipse(-cr * 0.55, 0, cr * 0.65, cr * 0.32, -0.4, 0, Math.PI * 2);
      ctx.ellipse(cr * 0.55, 0, cr * 0.65, cr * 0.32, 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e62e3e';
      ctx.beginPath();
      ctx.arc(0, 0, cr * 0.32, 0, Math.PI * 2);
      ctx.fill();
    } else if (charmType === 4) {
      // Golden star button
      ctx.fillStyle = '#ffd95a';
      ctx.strokeStyle = '#c8840e';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI * 0.5 + (i * Math.PI) / 5;
        const rad = i % 2 === 0 ? cr * 1.05 : cr * 0.46;
        if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (charmType === 5) {
      // Crisp 6-point snowflake brooch
      ctx.strokeStyle = light ? '#4a90d9' : '#8fd3ff';
      ctx.lineWidth = Math.max(0.9, cr * 0.22);
      ctx.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * cr * 0.95, Math.sin(a) * cr * 0.95);
        ctx.stroke();
      }
    } else if (charmType === 6) {
      // Tiny golden jingle bell
      ctx.fillStyle = '#f6c445';
      ctx.strokeStyle = '#b97e12';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.arc(0, 0, cr * 0.85, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#7c4d08';
      ctx.beginPath();
      ctx.moveTo(-cr * 0.45, cr * 0.25);
      ctx.lineTo(cr * 0.45, cr * 0.25);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, cr * 0.25, cr * 0.16, 0, Math.PI * 2);
      ctx.fillStyle = '#7c4d08';
      ctx.fill();
    } else {
      // Glowing pulsing ornament gem
      const pulse = 0.75 + 0.25 * Math.sin(t * 4 + b.stackIndex);
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.36 * pulse;
      ctx.beginPath();
      ctx.arc(0, 0, cr * 1.65, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(0, 0, cr * 0.78, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.beginPath();
      ctx.arc(-cr * 0.22, -cr * 0.24, cr * 0.24, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function renderSnowmanFace(ctx, b, light) {
    if (b.faceScale <= 0.02) return;
    const r = b.r;
    const dir = b.faceDir || 1;
    const sc = b.faceScale;
    const smileSc = getDecoScale(b, 'smile');

    ctx.save();
    ctx.rotate(b.tiltAngle || 0);
    ctx.scale(sc, sc);

    // Subtle 3/4 profile shift matching the snowman video aesthetic
    const cx = dir * r * 0.14;
    const eyeY = -r * 0.22;
    const eyeSep = r * 0.22;
    const eyeR = Math.max(1.35, r * 0.095);

    // Layer 6: Soft warm rosy cheeks
    if (smileSc > 0.02) {
      ctx.save();
      ctx.globalAlpha = smileSc * 0.42;
      ctx.fillStyle = '#ff8aa0';
      ctx.beginPath();
      ctx.ellipse(cx - eyeSep * 1.18, r * 0.06, Math.max(1.6, r * 0.13), Math.max(1.1, r * 0.08), 0, 0, Math.PI * 2);
      ctx.ellipse(cx + eyeSep * 1.08, r * 0.06, Math.max(1.5, r * 0.115), Math.max(1.0, r * 0.075), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Two coal eyes with subtle specular glint
    const eyeCoords = [cx - eyeSep, cx + eyeSep];
    for (let i = 0; i < 2; i++) {
      const ex = eyeCoords[i];
      ctx.fillStyle = light ? '#1d242b' : '#181e24';
      ctx.beginPath();
      ctx.arc(ex, eyeY, eyeR * (i === (dir > 0 ? 1 : 0) ? 0.94 : 1), 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.beginPath();
      ctx.arc(ex - eyeR * 0.28, eyeY - eyeR * 0.28, Math.max(0.45, eyeR * 0.26), 0, Math.PI * 2);
      ctx.fill();
    }

    // Layer 6: Cheerful curved coal pebble smile under the carrot nose
    if (smileSc > 0.02) {
      const smileY = r * 0.19;
      const smileR = Math.max(0.95, r * 0.056) * smileSc;
      ctx.fillStyle = light ? '#1d242b' : '#181e24';
      for (let i = -2; i <= 2; i++) {
        const sx = cx + i * r * 0.11;
        const sy = smileY + (1 - (i * i) / 4.2) * r * 0.11;
        ctx.beginPath();
        ctx.arc(sx, sy, smileR, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Tapered orange carrot nose pointing in facing direction
    const noseBaseX = cx + dir * r * 0.04;
    const noseBaseY = -r * 0.02;
    const noseLen = Math.max(4.5, r * 0.56);
    const noseHalfH = Math.max(1.5, r * 0.135);
    const tipX = noseBaseX + dir * noseLen;
    const tipY = noseBaseY + r * 0.055;

    // Soft cast shadow right beneath the carrot nose
    ctx.fillStyle = light ? 'rgba(42, 82, 120, 0.22)' : 'rgba(10, 32, 58, 0.28)';
    ctx.beginPath();
    ctx.moveTo(noseBaseX, noseBaseY + noseHalfH * 0.9);
    ctx.quadraticCurveTo(noseBaseX + dir * noseLen * 0.5, noseBaseY + noseHalfH * 1.1, tipX, tipY + noseHalfH * 0.3);
    ctx.lineTo(noseBaseX, noseBaseY + noseHalfH * 0.15);
    ctx.closePath();
    ctx.fill();

    // Carrot body gradient
    const carrotGrad = ctx.createLinearGradient(noseBaseX, noseBaseY - noseHalfH, noseBaseX, noseBaseY + noseHalfH);
    carrotGrad.addColorStop(0, '#ffa43b');
    carrotGrad.addColorStop(0.55, '#f07119');
    carrotGrad.addColorStop(1, '#c84b0a');
    ctx.fillStyle = carrotGrad;
    ctx.beginPath();
    ctx.moveTo(noseBaseX - dir * noseHalfH * 0.35, noseBaseY - noseHalfH * 0.65);
    ctx.quadraticCurveTo(noseBaseX + dir * noseLen * 0.45, noseBaseY - noseHalfH * 0.58, tipX, tipY);
    ctx.quadraticCurveTo(noseBaseX + dir * noseLen * 0.45, noseBaseY + noseHalfH * 0.72, noseBaseX - dir * noseHalfH * 0.35, noseBaseY + noseHalfH * 0.85);
    ctx.quadraticCurveTo(noseBaseX - dir * noseHalfH * 0.72, noseBaseY + noseHalfH * 0.08, noseBaseX - dir * noseHalfH * 0.35, noseBaseY - noseHalfH * 0.65);
    ctx.closePath();
    ctx.fill();

    // Tiny carrot tip highlight
    ctx.strokeStyle = 'rgba(255, 224, 178, 0.55)';
    ctx.lineWidth = Math.max(0.5, r * 0.025);
    ctx.beginPath();
    ctx.moveTo(noseBaseX + dir * r * 0.03, noseBaseY - noseHalfH * 0.32);
    ctx.lineTo(noseBaseX + dir * noseLen * 0.68, noseBaseY - noseHalfH * 0.02);
    ctx.stroke();

    ctx.restore();
  }

  function renderSnowball(ctx, b, light, footerRect, t) {
    const r = b.r;
    // Soft ambient contact shadow on the snowbank directly beneath a low non-stacked snowball
    if (!b.stackedOn && footerRect && footerRect.top >= b.y) {
      const fx = b.x - footerRect.left;
      if (fx >= -r && fx <= footerRect.width + r) {
        const surfaceY = footerRect.top - sampleHeight(Math.max(0, Math.min(footerRect.width, fx)));
        const gap = surfaceY - (b.y + r * 0.85);
        if (gap >= -r * 0.5 && gap < Math.max(120, r * 2.6)) {
          const prox = Math.max(0, 1 - Math.max(0, gap) / Math.max(120, r * 2.6));
          ctx.save();
          ctx.fillStyle = light
            ? `rgba(42, 92, 138, ${(prox * 0.22).toFixed(3)})`
            : `rgba(0, 10, 24, ${(prox * 0.36).toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(b.x, Math.min(footerRect.top - 1, surfaceY + 1), r * (0.65 + prox * 0.42), Math.max(2, r * 0.14), 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }

    // Soft curved contact shadow resting on the supporting snowball beneath a stacked ball
    if (b.stackedOn) {
      const p = b.stackedOn;
      const seamAng = b.stackAngle;
      const sx = p.x + Math.cos(seamAng) * Math.max(2, p.r * 0.94);
      const sy = p.y + Math.sin(seamAng) * Math.max(2, p.r * 0.94);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(seamAng + Math.PI * 0.5);
      ctx.fillStyle = light ? 'rgba(55, 102, 148, 0.22)' : 'rgba(12, 42, 74, 0.32)';
      ctx.beginPath();
      ctx.ellipse(0, 1, Math.min(p.r, b.r) * 0.82, Math.max(2.2, Math.min(p.r, b.r) * 0.22), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Subtle placement shadow preview when holding a snowball directly over a stack candidate
    if (b.held) {
      const cand = findStackCandidate(b, 26, 0.98);
      if (cand) {
        const ang = Math.atan2(b.y - cand.y, b.x - cand.x);
        const clampedAng = -Math.PI * 0.5 + Math.max(-0.98, Math.min(0.98, normalizeAngle(ang + Math.PI * 0.5)));
        const sx = cand.x + Math.cos(clampedAng) * cand.r * 0.95;
        const sy = cand.y + Math.sin(clampedAng) * cand.r * 0.95;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(clampedAng + Math.PI * 0.5);
        ctx.fillStyle = light ? 'rgba(42, 92, 145, 0.16)' : 'rgba(12, 42, 76, 0.28)';
        ctx.beginPath();
        ctx.ellipse(0, 0, Math.min(cand.r, r) * 0.72, Math.max(2, Math.min(cand.r, r) * 0.16), 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    ctx.save();
    ctx.translate(b.x, b.y);
    if (!b.held && (Math.abs(b.squashX - 1) > 0.004 || Math.abs(b.squashY - 1) > 0.004)) {
      ctx.rotate(b.squashAng);
      ctx.scale(b.squashX, b.squashY);
      ctx.rotate(-b.squashAng);
    }

    // Build organic packed-snow contour path (slightly lumpy harmonic silhouette rotated by ball.angle)
    const steps = Math.min(64, Math.max(26, Math.round(24 + Math.sqrt(r) * 2.5)));
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      let mod = 1;
      for (let l = 0; l < b.lobes.length; l++) {
        const lobe = b.lobes[l];
        mod += Math.sin((a - b.angle) * lobe.freq + lobe.phase) * lobe.amp;
      }
      const px = Math.cos(a) * r * mod;
      const py = Math.sin(a) * r * mod;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();

    // Soft outer contact shadow halo for depth against dark/light backgrounds
    ctx.save();
    ctx.shadowColor = light ? 'rgba(55, 110, 165, 0.28)' : 'rgba(0, 16, 36, 0.42)';
    ctx.shadowBlur = Math.min(28, Math.max(8, r * 0.32));
    ctx.shadowOffsetY = Math.min(10, Math.max(2, r * 0.1));

    // Spherical subsurface snow lighting (stationary top-left light source)
    const grad = ctx.createRadialGradient(-r * 0.32, -r * 0.34, r * 0.08, 0, 0, r * 1.06);
    if (light) {
      grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
      grad.addColorStop(0.55, 'rgba(241, 249, 255, 0.99)');
      grad.addColorStop(0.84, 'rgba(202, 226, 246, 0.98)');
      grad.addColorStop(1, 'rgba(164, 200, 232, 0.98)');
    } else {
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.99)');
      grad.addColorStop(0.52, 'rgba(232, 246, 255, 0.97)');
      grad.addColorStop(0.82, 'rgba(182, 220, 242, 0.96)');
      grad.addColorStop(1, 'rgba(130, 184, 218, 0.96)');
    }
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.restore();

    // Clip rotating snow texture features inside the organic contour
    ctx.save();
    ctx.clip();
    ctx.rotate(b.angle);
    for (let i = 0; i < b.features.length; i++) {
      const f = b.features[i];
      const fx = Math.cos(f.ang) * f.dist * r;
      const fy = Math.sin(f.ang) * f.dist * r;
      const fr = Math.max(0.8, f.size * r);
      ctx.save();
      ctx.translate(fx, fy);
      ctx.rotate(f.rot);
      if (f.shade === 'dimple') {
        ctx.fillStyle = light
          ? `rgba(148, 188, 224, ${(f.alpha * 0.45).toFixed(3)})`
          : `rgba(135, 186, 220, ${(f.alpha * 0.42).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(0, 0, fr * f.stretch, fr * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (f.shade === 'bright') {
        ctx.fillStyle = `rgba(255, 255, 255, ${(f.alpha * 0.58).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(0, 0, fr * f.stretch, fr * 0.7, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = `rgba(255, 255, 255, ${(f.alpha * 0.92).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(0.7, fr * 0.38), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore(); // end clip

    // Soft stationary upper-left rim gloss + crisp edge outline
    ctx.strokeStyle = light ? 'rgba(128, 174, 214, 0.42)' : 'rgba(255, 255, 255, 0.52)';
    ctx.lineWidth = Math.max(0.85, Math.min(2.2, r * 0.032));
    ctx.stroke();

    // Cute snowman face + top hat + holly + golden star topper on the crowning ball
    renderSnowmanFace(ctx, b, light);
    renderSnowmanHat(ctx, b, light, t);

    ctx.restore();
  }

  function renderClumpsAndRings(ctx, dt, light) {
    // Physical flying snow clumps
    for (let i = 0; i < clumps.length; i++) {
      const c = clumps[i];
      ctx.save();
      ctx.globalAlpha = c.alpha;
      ctx.translate(c.x, c.y);
      ctx.rotate(c.angle);
      ctx.beginPath();
      for (let s = 0; s < c.sides; s++) {
        const a = (s / c.sides) * Math.PI * 2;
        const rad = c.r * c.verts[s];
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = light ? 'rgba(244, 250, 255, 0.96)' : 'rgba(232, 246, 255, 0.94)';
      ctx.fill();
      ctx.strokeStyle = light ? 'rgba(130, 178, 218, 0.45)' : 'rgba(182, 224, 248, 0.5)';
      ctx.lineWidth = 0.7;
      ctx.stroke();
      ctx.restore();
    }

    // Brief frost-mist shock rings on shatter
    for (let i = impactRings.length - 1; i >= 0; i--) {
      const ring = impactRings[i];
      ring.life += dt;
      if (ring.life >= ring.maxLife) {
        impactRings.splice(i, 1);
        continue;
      }
      const p = ring.life / ring.maxLife;
      const rx = ring.rx + (ring.maxRx - ring.rx) * (1 - Math.pow(1 - p, 2.2));
      const a = (1 - p) * 0.48;
      ctx.save();
      ctx.strokeStyle = light ? `rgba(120, 180, 228, ${a.toFixed(3)})` : `rgba(220, 246, 255, ${a.toFixed(3)})`;
      ctx.lineWidth = 1.6 * (1 - p * 0.55);
      ctx.beginPath();
      ctx.ellipse(ring.x, ring.y, rx, Math.max(2, rx * 0.2), 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function stepAndRender(nowMs) {
    if (!active) return;

    if (!shouldRun()) {
      teardown();
      return;
    }

    if (reduced()) {
      snowCtx.clearRect(0, 0, vw, vh);
      if (pileCtx) pileCtx.clearRect(0, 0, pileW, pileCanvasH);
      setCursorMode('');
      rafId = requestAnimationFrame(stepAndRender);
      return;
    }

    const t = nowMs * 0.001;
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - (stepAndRender._last || nowMs)) * 0.001));
    stepAndRender._last = nowMs;

    // Smooth atmospheric wind field (gentle shifts + periodic breeze gusts)
    const gustWave = Math.max(0, Math.sin(t * 0.14) * Math.sin(t * 0.063 + 1.2));
    const globalWind = Math.sin(t * 0.19) * 16 + Math.cos(t * 0.071) * 10 + gustWave * 34;

    const scrollX = getScrollX();
    const scrollY = getScrollY();
    const footerRect = footerEl ? footerEl.getBoundingClientRect() : null;
    const footerWorldRect = toWorldRect(footerRect);
    const footerNearViewport = Boolean(footerRect && footerRect.top <= vh + 60 && footerRect.bottom >= -40);

    // Update grab/grabbing cursor hint when hovering over the snowbank or any snowball (world coords)
    if (heldBall) {
      setCursorMode('grabbing');
    } else if (pointer.inside && (findSnowballAt(pointer.x + scrollX, pointer.y + scrollY, 10) || isOverSnowPile(pointer.x, pointer.y, footerRect, 14))) {
      setCursorMode('grab');
    } else {
      setCursorMode('');
    }

    // Pointer hover flattening & stepping snowflake spray on the collected snowbank (paused while holding a snowball)
    if (!heldBall && pointer.inside && footerRect && cols > 2) {
      const fx = pointer.x - footerRect.left;
      if (fx >= -18 && fx <= footerRect.width + 18) {
        const clampedFx = Math.max(0, Math.min(footerRect.width, fx));
        const center = Math.round(clampedFx / CELL_W);
        let localMaxH = 0;
        const probeSpan = 8;
        for (let d = -probeSpan; d <= probeSpan; d++) {
          const idx = center + d;
          if (idx >= 0 && idx < cols && heights[idx] > localMaxH) {
            localMaxH = heights[idx];
          }
        }
        const crestY = footerRect.top - localMaxH;
        if (localMaxH > 1.0 && pointer.y >= crestY - 42 && pointer.y <= footerRect.top + 18) {
          const pressSpan = 10;
          const packedFloor = 0.8;
          const rate = 1 - Math.exp(-3.75 * dt); // half the original flattening rate
          let totalSquash = 0;

          for (let d = -pressSpan; d <= pressSpan; d++) {
            const idx = center + d;
            if (idx < 0 || idx >= cols) continue;
            const norm = d / (pressSpan * 0.62);
            const falloff = Math.exp(-Math.pow(norm * norm, 1.35));
            const excess = Math.max(0, heights[idx] - packedFloor);
            if (excess <= 0.02) continue;
            const squash = excess * rate * falloff;
            heights[idx] = Math.max(packedFloor, heights[idx] - squash);
            totalSquash += squash;

            if (squash > 0.01) {
              const dir = d === 0 ? (Math.random() < 0.5 ? -1 : 1) : Math.sign(d);
              const rimIdx = center + dir * (pressSpan + 1 + (Math.abs(d) % 3));
              if (rimIdx >= 0 && rimIdx < cols) {
                heights[rimIdx] = Math.min(maxSnowCeiling(), heights[rimIdx] + squash * 0.22);
              }
            }
          }

          if (totalSquash > 0.06) {
            hoverFlakeCooldown -= dt;
            if (hoverFlakeCooldown <= 0) {
              const burstCount = Math.max(2, Math.min(7, Math.round(totalSquash * 1.15)));
              const surfaceY = footerRect.top - sampleHeight(clampedFx);
              const spawnY = Math.min(surfaceY, footerRect.top - 2);
              spawnStepFlakes(pointer.x, spawnY, burstCount, pointer.vx * 0.16, 48, 125);
              spawnImpactPuffs(pointer.x, spawnY, Math.max(1, Math.floor(burstCount * 0.6)), -35, pointer.vx * 0.14);
              hoverFlakeCooldown = 0.045;
            }
          }
        }
      }
    }

    // Pointer snow-kick when cursor sweeps across the collected snowbank (paused while holding a snowball)
    if (!heldBall && pointer.active && footerRect && cols > 2) {
      const fx = pointer.x - footerRect.left;
      if (fx >= 0 && fx <= footerRect.width) {
        const localH = sampleHeight(fx);
        const crestY = footerRect.top - localH;
        const speed = Math.hypot(pointer.vx, pointer.vy);
        if (localH > 2 && speed > 45 && pointer.y >= crestY - 14 && pointer.y <= footerRect.top + 16) {
          const center = Math.round(fx / CELL_W);
          const kickSpan = 6;
          const kick = Math.min(1.3, speed * 0.0019); // half the original kick amount
          for (let d = -kickSpan; d <= kickSpan; d++) {
            const idx = center + d;
            if (idx < 0 || idx >= cols) continue;
            const falloff = Math.exp(-(d * d) / 14);
            const carv = Math.min(heights[idx], kick * falloff);
            heights[idx] -= carv;
            // Displaced snow pushes slightly outward to the sides
            const sideIdx = idx + (d === 0 ? (pointer.vx >= 0 ? 3 : -3) : Math.sign(d) * 2);
            if (sideIdx >= 0 && sideIdx < cols) {
              heights[sideIdx] = Math.min(maxSnowCeiling(), heights[sideIdx] + carv * 0.55);
            }
          }
          const puffY = Math.max(crestY, footerRect.top - localH);
          spawnImpactPuffs(pointer.x, puffY, 3, -Math.min(70, speed * 0.14), pointer.vx * 0.22);
          spawnStepFlakes(pointer.x, puffY, 2, pointer.vx * 0.2, 42, 95);
        }
      }
    }

    // Decay pointer wake velocity smoothly
    pointer.vx *= Math.pow(0.05, dt);
    pointer.vy *= Math.pow(0.05, dt);
    if (nowMs - pointer.time > 180) pointer.active = false;

    snowCtx.clearRect(0, 0, vw, vh);
    const sprites = isLightTheme() ? spritesLight : spritesDark;

    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      const prevY = f.y;

      // Spatial curl turbulence + vortex-shedding flutter
      const swirlX =
        Math.sin(f.y * 0.0075 + f.x * 0.003 + t * 0.9) * 14 +
        Math.cos(f.flutterPhase + t * f.flutterFreq) * f.flutterAmp;
      const swirlY = Math.cos(f.x * 0.0065 - t * 0.65) * 6;

      let airVx = globalWind * (0.45 + f.z * 0.65) + swirlX;
      let airVy = f.vt + swirlY;

      // Local pointer air wake
      if (pointer.active) {
        const dx = f.x - pointer.x;
        const dy = f.y - pointer.y;
        const dist2 = dx * dx + dy * dy;
        const wakeR = 115;
        if (dist2 < wakeR * wakeR && dist2 > 1) {
          const dist = Math.sqrt(dist2);
          const strength = (1 - dist / wakeR);
          const push = strength * strength;
          airVx += pointer.vx * push * 0.55 + (dx / dist) * push * 48;
          airVy += pointer.vy * push * 0.35 - push * 18;
        }
      }

      // Exponential aerodynamic drag integration
      const k = 1 - Math.exp(-dt / f.dragTau);
      f.vx += (airVx - f.vx) * k;
      f.vy += (airVy - f.vy) * k;

      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.angle += (f.spin + f.vx * 0.008) * dt;

      // Horizontal wrap seamlessly
      if (f.x < -16) f.x += vw + 32;
      else if (f.x > vw + 16) f.x -= vw + 32;

      // Check collision / accretion on any active snowball (world coords — falling snow sticks; lightly on stacked snowmen so they stay balanced!)
      let collected = false;
      const fxWorld = f.x + scrollX;
      const fyWorld = f.y + scrollY;
      for (let bi = 0; bi < snowballs.length; bi++) {
        const b = snowballs[bi];
        const dx = fxWorld - b.x;
        const dy = fyWorld - b.y;
        const hitR = b.r + f.r * 0.4;
        if (dx * dx + dy * dy <= hitR * hitR) {
          const stickScale = b.stackSize >= 2 ? 0.12 : 1.0;
          b.massArea += Math.max(0.5, f.r * 0.55) * stickScale;
          syncBallMass(b);
          collected = true;
          break;
        }
      }

      // Check collision / collection on the footer snow pile
      if (!collected && footerRect && footerRect.width > 0) {
        const fx = f.x - footerRect.left;
        if (footerNearViewport) {
          if (fx >= 0 && fx <= footerRect.width) {
            const pileH = sampleHeight(fx);
            const surfaceY = footerRect.top - pileH + 2.2;
            if (f.y + f.r >= surfaceY && prevY < surfaceY + 26 && f.y <= footerRect.top + 16) {
              const volume = (0.38 + Math.pow(f.r, 1.55) * 0.24) * (0.65 + f.z * 0.35) * 2.25;
              depositSnow(fx, f.r * 2.4, volume);
              if (f.r > 2.25) {
                spawnImpactPuffs(f.x, surfaceY, 2, 0, f.vx * 0.12);
              }
              collected = true;
            }
          }
        } else if (f.y > vh + 14) {
          // Footer is below the fold: accumulate naturally at realistic rate so scrolling down reveals drift
          if (fx >= 0 && fx <= footerRect.width) {
            const volume = (0.28 + Math.pow(f.r, 1.45) * 0.18) * (0.6 + f.z * 0.3) * 2.25;
            depositSnow(fx, f.r * 2.5, volume);
          }
          collected = true;
        }
      }

      if (collected || f.y > vh + 20) {
        const fresh = createFlake(false);
        flakes[i] = fresh;
        continue;
      }

      // Draw flake (with subtle 3D tumbling compression for flat ice crystals)
      const spr = sprites[f.kind];
      const drawSize = f.kind === 0 ? f.r * 2.6 : f.r * 3.5;
      const tiltScale = f.kind === 0 ? 1 : (0.52 + 0.48 * Math.abs(Math.cos(f.tiltPhase + t * f.tiltFreq)));

      snowCtx.save();
      snowCtx.globalAlpha = f.alpha;
      snowCtx.translate(f.x, f.y);
      if (f.kind !== 0) {
        snowCtx.rotate(f.angle);
        snowCtx.scale(1, tiltScale);
      }
      snowCtx.drawImage(spr, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
      snowCtx.restore();
    }

    // Update & render real ballistic snow impact puffs (gravity + air resistance)
    const puffColor = isLightTheme() ? 'rgba(255,255,255,' : 'rgba(240,250,255,';
    for (let i = puffs.length - 1; i >= 0; i--) {
      const p = puffs[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        puffs.splice(i, 1);
        continue;
      }
      p.vy += 150 * dt; // gravity
      p.vx *= Math.exp(-2.8 * dt);
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (footerRect && p.y >= footerRect.top - sampleHeight(p.x - footerRect.left) + 2) {
        depositSnow(p.x - footerRect.left, p.r * 1.8, 0.14);
        puffs.splice(i, 1);
        continue;
      }

      const alpha = (1 - p.life / p.maxLife) * 0.8;
      snowCtx.fillStyle = `${puffColor}${alpha.toFixed(3)})`;
      snowCtx.beginPath();
      snowCtx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      snowCtx.fill();
    }

    // Update & render snowflakes flying off the stepped-on snow pile
    for (let i = flyingFlakes.length - 1; i >= 0; i--) {
      const ff = flyingFlakes[i];
      ff.life += dt;
      if (ff.life >= ff.maxLife) {
        flyingFlakes.splice(i, 1);
        continue;
      }
      ff.vy += 205 * dt;
      ff.vx *= Math.exp(-2.1 * dt);
      ff.x += ff.vx * dt;
      ff.y += ff.vy * dt;
      ff.angle += ff.spin * dt;

      if (ff.vy > 0 && footerRect && ff.x >= footerRect.left && ff.x <= footerRect.right) {
        const fx = ff.x - footerRect.left;
        if (ff.y >= footerRect.top - sampleHeight(fx) + 2) {
          depositSnow(fx, ff.r * 1.6, 0.12);
          flyingFlakes.splice(i, 1);
          continue;
        }
      }

      const progress = ff.life / ff.maxLife;
      const alpha = ff.alpha * (1 - progress * progress);
      const spr = sprites[ff.kind];
      const drawSize = ff.kind === 0 ? ff.r * 2.6 : ff.r * 3.5;

      snowCtx.save();
      snowCtx.globalAlpha = alpha;
      snowCtx.translate(ff.x, ff.y);
      if (ff.kind !== 0) {
        snowCtx.rotate(ff.angle);
      }
      snowCtx.drawImage(spr, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
      snowCtx.restore();
    }

    // Update & render interactive snowballs, unlimited snowmen (world/page coords so thrown balls soar up and back down across scroll positions!), shatter clumps, and frost-mist rings
    const light = isLightTheme();
    stepSnowballs(dt, t, globalWind, footerWorldRect);
    stepClumps(dt, globalWind, footerWorldRect);

    snowCtx.save();
    snowCtx.translate(-scrollX, -scrollY);
    renderClumpsAndRings(snowCtx, dt, light);
    const drawOrder = snowballs.slice().sort((a, b) => a.stackDepth - b.stackDepth);
    // Pass 1: Back accessories (twig stick arms, mittens, candy cane) behind snowballs
    for (let i = 0; i < drawOrder.length; i++) {
      renderSnowmanBackDeco(snowCtx, drawOrder[i], light);
    }
    // Pass 2: Snowball bodies (bottom-to-top) with head face, smile, cheeks, top hat, holly & star
    for (let i = 0; i < drawOrder.length; i++) {
      renderSnowball(snowCtx, drawOrder[i], light, footerWorldRect, t);
    }
    // Pass 3: Front accessories (coal buttons, layer 12+ charms, fairy light garlands & neck scarf)
    for (let i = 0; i < drawOrder.length; i++) {
      const b = drawOrder[i];
      renderSnowmanButtons(snowCtx, b, light);
      renderSnowmanExtraCharm(snowCtx, b, light, t);
      renderSnowmanFairyLights(snowCtx, b, light, t);
      renderSnowmanScarf(snowCtx, b, light, t, globalWind);
    }
    snowCtx.restore();

    stepPilePhysics(dt, globalWind);
    renderPile(dt);

    rafId = requestAnimationFrame(stepAndRender);
  }

  function updatePointerCoords(x, y) {
    const now = performance.now();
    const dt = Math.max(0.008, (now - (pointer.time || now)) * 0.001);
    if (pointer.lastX > -9000) {
      const nvx = Math.max(-650, Math.min(650, (x - pointer.lastX) / dt));
      const nvy = Math.max(-650, Math.min(650, (y - pointer.lastY) / dt));
      pointer.vx = pointer.vx * 0.45 + nvx * 0.55;
      pointer.vy = pointer.vy * 0.45 + nvy * 0.55;
    }
    pointer.x = x;
    pointer.y = y;
    pointer.lastX = x;
    pointer.lastY = y;
    pointer.active = true;
    pointer.inside = true;
    pointer.time = now;
    if (heldBall) recordHoldPoint(x + getScrollX(), y + getScrollY(), now);
  }

  function onWindowScroll() {
    if (heldBall && pointer.inside) {
      recordHoldPoint(pointer.x + getScrollX(), pointer.y + getScrollY(), performance.now());
    }
  }

  function onPointerMove(e) {
    updatePointerCoords(e.clientX, e.clientY);
  }

  function onPointerDown(e) {
    if (e.pointerType === 'touch') return; // handled by touch events for clean scroll prevention
    if (e.button !== undefined && e.button !== 0) return;
    updatePointerCoords(e.clientX, e.clientY);
    if (tryGrabAt(e.clientX, e.clientY, e.target)) {
      e.preventDefault();
    }
  }

  function onTouchStart(e) {
    if (!e.touches || !e.touches.length) return;
    const touch = e.touches[0];
    updatePointerCoords(touch.clientX, touch.clientY);
    if (!heldBall && tryGrabAt(touch.clientX, touch.clientY, e.target)) {
      activeTouchId = touch.identifier;
      if (e.cancelable) e.preventDefault();
    }
  }

  function onTouchMove(e) {
    if (!e.touches || !e.touches.length) return;
    let touch = e.touches[0];
    if (activeTouchId !== null) {
      for (let i = 0; i < e.touches.length; i++) {
        if (e.touches[i].identifier === activeTouchId) {
          touch = e.touches[i];
          break;
        }
      }
    }
    updatePointerCoords(touch.clientX, touch.clientY);
    if (heldBall && e.cancelable) e.preventDefault();
  }

  function onTouchEnd(e) {
    if (heldBall) {
      if (activeTouchId === null) {
        releaseHeldBall();
      } else {
        let stillDown = false;
        if (e.touches) {
          for (let i = 0; i < e.touches.length; i++) {
            if (e.touches[i].identifier === activeTouchId) { stillDown = true; break; }
          }
        }
        if (!stillDown) releaseHeldBall();
      }
    }
    onPointerLeave();
  }

  function onPointerLeave() {
    if (heldBall) releaseHeldBall();
    pointer.inside = false;
    pointer.active = false;
    pointer.lastX = -9999;
    pointer.lastY = -9999;
    setCursorMode('');
  }

  function onPointerUp(e) {
    if (heldBall && (!e || e.pointerType !== 'touch')) {
      releaseHeldBall();
    }
    if (e && e.pointerType === 'touch') {
      onPointerLeave();
    }
  }

  // ============================================================
  // DECEMBER CHRISTMAS HAT OVERLAYS
  // (index.html YOU pill picture & dashboard.html worn profile picture)
  // ============================================================
  const DEFAULT_CREST_URL = 'https://cdn.phototourl.com/anon/2026-11-17-5f32addc-00d9-4b3c-b6c1-8a2fc1aecbc0.png';
  let hatStyleEl = null;
  const hatObservers = [];

  function makeHatSvg(extraClass, uid) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 180 116');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', `pgc-hat-svg ${extraClass}`);
    svg.innerHTML = `
      <defs>
        <linearGradient id="${uid}-velvet" x1="20%" y1="5%" x2="82%" y2="88%">
          <stop offset="0%" stop-color="#f03d47"/>
          <stop offset="48%" stop-color="#c91827"/>
          <stop offset="100%" stop-color="#7c0a15"/>
        </linearGradient>
        <linearGradient id="${uid}-fold" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#6b0610" stop-opacity="0.72"/>
          <stop offset="100%" stop-color="#a8121f" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="${uid}-fur" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#ffffff"/>
          <stop offset="68%" stop-color="#f2f7fc"/>
          <stop offset="100%" stop-color="#d2e1f0"/>
        </linearGradient>
        <radialGradient id="${uid}-pom" cx="38%" cy="32%" r="65%">
          <stop offset="0%" stop-color="#ffffff"/>
          <stop offset="65%" stop-color="#eef5fc"/>
          <stop offset="100%" stop-color="#c8daec"/>
        </radialGradient>
      </defs>
      <!-- Soft shadow beneath fur cuff -->
      <path d="M 24 93 Q 82 78 144 93 Q 142 101 136 102 Q 82 88 30 101 Q 24 99 24 93 Z"
            fill="rgba(0, 10, 24, 0.28)"/>
      <!-- Red velvet cone & soft draped tail -->
      <path d="M 27 84 C 31 44, 58 10, 96 12 C 122 13, 146 31, 160 54 C 164 60, 154 64, 148 58 C 138 47, 127 47, 126 57 C 126 67, 134 76, 139 84 Z"
            fill="url(#${uid}-velvet)"/>
      <!-- Soft inner drape crease -->
      <path d="M 105 22 C 122 30, 136 44, 148 58 C 139 48, 126 47, 125 58 C 124 66, 130 76, 135 83 L 106 80 C 110 60, 112 39, 105 22 Z"
            fill="url(#${uid}-fold)"/>
      <!-- Soft velvet highlight -->
      <path d="M 44 74 C 48 44, 68 20, 95 19 C 78 26, 61 48, 56 75 Z"
            fill="rgba(255,255,255,0.16)"/>
      <!-- Fluffy white pom-pom at tip -->
      <g>
        <circle cx="158" cy="60" r="13.5" fill="url(#${uid}-pom)"/>
        <circle cx="150" cy="54" r="5.5" fill="#ffffff" opacity="0.85"/>
        <circle cx="164" cy="54" r="4.8" fill="#f7fbff" opacity="0.8"/>
        <circle cx="166" cy="64" r="5" fill="#e5eff9" opacity="0.75"/>
      </g>
      <!-- Curved plush white fur cuff -->
      <path d="M 18 89
               C 16 79, 25 74, 34 76
               C 41 70, 52 70, 60 73
               C 69 67, 81 67, 90 71
               C 99 67, 111 69, 119 74
               C 128 72, 139 74, 145 81
               C 151 84, 151 94, 143 97
               C 134 100, 126 96, 117 94
               C 107 90, 96 89, 83 89
               C 70 89, 58 91, 47 94
               C 38 97, 29 100, 21 96
               C 17 94, 17 91, 18 89 Z"
            fill="url(#${uid}-fur)"
            stroke="rgba(210, 226, 244, 0.65)"
            stroke-width="1"/>
      <!-- Soft fur cuff top highlight -->
      <path d="M 28 81 Q 83 68 138 82"
            fill="none"
            stroke="rgba(255,255,255,0.85)"
            stroke-width="2"
            stroke-linecap="round"/>
    `;
    return svg;
  }

  function ensureHatStyles() {
    if (hatStyleEl) return;
    hatStyleEl = document.createElement('style');
    hatStyleEl.id = 'pgc-december-hat-styles';
    hatStyleEl.textContent = `
      .pgc-hat-anchor {
        position: relative;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        line-height: 0;
      }
      .pgc-hat-svg {
        position: absolute;
        pointer-events: none;
        user-select: none;
        z-index: 4;
        transform-origin: 46% 84%;
        transition: top .35s cubic-bezier(.16, 1, .3, 1);
      }
      /* index.html navbar "YOU" avatar picture */
      .pgc-hat-anchor.pgc-hat-nav {
        transition: transform .5s cubic-bezier(.16, 1, .3, 1);
      }
      .pgc-hat-anchor.pgc-hat-nav .btn-profile-pic {
        transition: none !important;
        transform: none !important;
      }
      .btn-profile:hover .pgc-hat-anchor.pgc-hat-nav {
        transform: scale(1.08);
      }
      .pgc-hat-svg.pgc-hat-nav-svg {
        left: 50%;
        top: 22%;
        width: 96%;
        height: auto;
        transform: translate(-46%, -84%) rotate(-11deg);
        filter: drop-shadow(0 2px 3px rgba(0, 10, 22, 0.42));
      }
      /* dashboard.html main portrait picture */
      .pgc-hat-anchor.pgc-hat-dash {
        border-radius: 50%;
        transition: transform .5s cubic-bezier(.16, 1, .3, 1);
      }
      .pgc-hat-anchor.pgc-hat-dash .profile-pic {
        animation: none !important;
      }
      .pgc-hat-anchor.pgc-hat-dash:hover {
        transform: scale(1.03);
      }
      .pgc-hat-anchor.pgc-hat-dash .profile-pic:hover {
        transform: none;
      }
      .pgc-hat-svg.pgc-hat-dash-svg {
        left: 50%;
        top: 20%;
        width: 78%;
        height: auto;
        transform: translate(-46%, -84%) rotate(-10deg);
        filter: drop-shadow(0 5px 9px rgba(0, 10, 22, 0.34));
      }
      /* Keep crest emblem unobstructed until user portrait loads */
      .pgc-hat-anchor.pgc-hat-crest .pgc-hat-nav-svg {
        top: 4%;
        width: 80%;
      }
      .pgc-hat-anchor.pgc-hat-crest .pgc-hat-dash-svg {
        top: 4%;
        width: 62%;
      }
    `;
    document.head.appendChild(hatStyleEl);
  }

  function syncCrestClass(picEl, wrap) {
    const src = (picEl.currentSrc || picEl.getAttribute('src') || '').trim();
    const isCrest = !src || src === DEFAULT_CREST_URL;
    wrap.classList.toggle('pgc-hat-crest', isCrest);
  }

  function wrapPicWithHat(picEl, anchorClass, svgClass, uid) {
    if (!picEl || !picEl.parentNode) return;
    let wrap = picEl.parentNode;
    if (!wrap.classList || !wrap.classList.contains('pgc-hat-anchor')) {
      wrap = document.createElement('span');
      wrap.className = `pgc-hat-anchor ${anchorClass}`;
      picEl.parentNode.insertBefore(wrap, picEl);
      wrap.appendChild(picEl);
      wrap.appendChild(makeHatSvg(svgClass, uid));
    }
    syncCrestClass(picEl, wrap);
    const mo = new MutationObserver(() => syncCrestClass(picEl, wrap));
    mo.observe(picEl, { attributes: true, attributeFilter: ['src'] });
    hatObservers.push(() => mo.disconnect());
  }

  function mountHats() {
    ensureHatStyles();
    wrapPicWithHat(document.getElementById('profileBtnPic'), 'pgc-hat-nav', 'pgc-hat-nav-svg', 'pgcHatNav');
    wrapPicWithHat(document.getElementById('userProfilePic'), 'pgc-hat-dash', 'pgc-hat-dash-svg', 'pgcHatDash');
  }

  function unmountHats() {
    while (hatObservers.length) {
      const cleanup = hatObservers.pop();
      try { cleanup(); } catch (e) {}
    }
    document.querySelectorAll('.pgc-hat-anchor').forEach(wrap => {
      const pic = wrap.querySelector('img');
      if (pic && wrap.parentNode) {
        wrap.parentNode.insertBefore(pic, wrap);
      }
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
    });
    if (hatStyleEl && hatStyleEl.parentNode) {
      hatStyleEl.parentNode.removeChild(hatStyleEl);
    }
    hatStyleEl = null;
  }

  function setup() {
    if (active || !shouldRun()) return;
    ensureSprites();
    ensureGrabStyles();
    if (isHolidayMode()) mountHats();

    snowCanvas = document.createElement('canvas');
    snowCanvas.className = 'pgc-snow-canvas';
    snowCanvas.setAttribute('aria-hidden', 'true');
    snowCanvas.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:45;';
    document.body.appendChild(snowCanvas);
    snowCtx = snowCanvas.getContext('2d');

    pileCanvasH = BASE_PILE_CANVAS_H;
    footerEl = document.querySelector('footer');
    if (footerEl) {
      if (getComputedStyle(footerEl).position === 'static') {
        footerEl.style.position = 'relative';
      }
      pileCanvas = document.createElement('canvas');
      pileCanvas.className = 'pgc-snow-pile';
      pileCanvas.setAttribute('aria-hidden', 'true');
      pileCanvas.style.cssText =
        `position:absolute;left:0;bottom:calc(100% - 1px);width:100%;height:${pileCanvasH}px;pointer-events:none;z-index:3;`;
      footerEl.appendChild(pileCanvas);
      pileCtx = pileCanvas.getContext('2d');
    }

    heights = new Float32Array(0);
    sparkles = [];
    flakes = [];
    puffs = [];
    flyingFlakes = [];
    snowballs = [];
    clumps = [];
    impactRings = [];
    heldBall = null;
    holdHistory = [];
    activeTouchId = null;
    rollTrailCooldown = 0;
    hoverFlakeCooldown = 0;
    calmShrinkTimer = 0;

    syncCanvasSizes();
    window.addEventListener('resize', syncCanvasSizes, { passive: true });
    window.addEventListener('scroll', onWindowScroll, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: false });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', onPointerLeave, { passive: true });
    window.addEventListener('touchstart', onTouchStart, { passive: false });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });
    document.addEventListener('pointerleave', onPointerLeave, { passive: true });
    window.addEventListener('blur', onPointerLeave, { passive: true });

    active = true;
    stepAndRender._last = performance.now();
    rafId = requestAnimationFrame(stepAndRender);
  }

  function teardown() {
    if (!active) return;
    active = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    window.removeEventListener('resize', syncCanvasSizes);
    window.removeEventListener('scroll', onWindowScroll);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerLeave);
    window.removeEventListener('touchstart', onTouchStart);
    window.removeEventListener('touchmove', onTouchMove);
    window.removeEventListener('touchend', onTouchEnd);
    window.removeEventListener('touchcancel', onTouchEnd);
    document.removeEventListener('pointerleave', onPointerLeave);
    window.removeEventListener('blur', onPointerLeave);
    setCursorMode('');
    if (grabStyleEl && grabStyleEl.parentNode) grabStyleEl.parentNode.removeChild(grabStyleEl);
    grabStyleEl = null;
    if (snowCanvas && snowCanvas.parentNode) snowCanvas.parentNode.removeChild(snowCanvas);
    if (pileCanvas && pileCanvas.parentNode) pileCanvas.parentNode.removeChild(pileCanvas);
    unmountHats();
    snowCanvas = null;
    snowCtx = null;
    pileCanvas = null;
    pileCtx = null;
    pileCanvasH = BASE_PILE_CANVAS_H;
    heights = new Float32Array(0);
    flakes = [];
    puffs = [];
    flyingFlakes = [];
    sparkles = [];
    snowballs = [];
    clumps = [];
    impactRings = [];
    heldBall = null;
    holdHistory = [];
    activeTouchId = null;
  }

  function refresh() {
    if (shouldRun() && !active) {
      setup();
    } else if (!shouldRun() && active) {
      teardown();
    } else if (active) {
      if (isHolidayMode()) mountHats();
      else unmountHats();
    }
  }

  function init() {
    if (window.__pgcWeatherState && window.__pgcWeatherState.condition === 'snow') {
      weatherSnowRequested = true;
    }
    window.__pgcSnow = {
      setWeatherSnow(on) {
        weatherSnowRequested = Boolean(on);
        refresh();
      }
    };
    window.addEventListener('pgc:weather', (e) => {
      weatherSnowRequested = Boolean(e && e.detail && e.detail.condition === 'snow');
      refresh();
    });

    refresh();
    window.addEventListener('pgc:prefs', refresh);
    window.addEventListener('pgc:weather-override', refresh);
    window.addEventListener('storage', refresh);
    // Periodically check calendar rollover so entering/exiting December transitions cleanly without refresh
    setInterval(refresh, 30000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
