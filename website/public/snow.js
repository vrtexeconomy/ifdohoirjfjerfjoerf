// December snowfall & real-physics snow pile on the footer.
// Active strictly during December (Dec 1 00:00:00 through Dec 31 23:59:59.999 local time).
// The snow pile starts empty on every page load / refresh.
(function () {
  'use strict';

  const root = document.documentElement;
  const CELL_W = 3;
  const MAX_PILE_H = 54;
  const PILE_CANVAS_H = 74;
  const MAX_SLOPE = 2.05; // angle-of-repose relaxation threshold per cell (~34 deg)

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

  let vw = 0;
  let vh = 0;
  let dpr = 1;
  let pileW = 0;
  let cols = 0;
  let heights = new Float32Array(0);
  let sparkles = [];
  let flakes = [];
  let puffs = [];
  let flyingFlakes = [];
  let hoverFlakeCooldown = 0;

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
      pileCanvas.height = Math.round(PILE_CANVAS_H * dpr);
      pileCanvas.style.width = pileW + 'px';
      pileCanvas.style.height = PILE_CANVAS_H + 'px';
      pileCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    // Scale target flake density cleanly to viewport area without overloading mobile GPUs
    const targetCount = Math.max(55, Math.min(175, Math.round((vw * vh) / 9500)));
    while (flakes.length < targetCount) flakes.push(createFlake(true));
    if (flakes.length > targetCount) flakes.length = targetCount;
  }

  function sampleHeight(fx) {
    if (cols < 2) return 0;
    const c = Math.max(0, Math.min(cols - 1.001, fx / CELL_W));
    const i = Math.floor(c);
    const f = c - i;
    return heights[i] * (1 - f) + heights[i + 1] * f;
  }

  function depositSnow(fx, radius, amount) {
    if (cols < 2) return;
    const center = Math.round(fx / CELL_W);
    const span = Math.max(2, Math.round((radius * 2.2) / CELL_W));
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
      // Soft self-limiting compaction near top so pile contours round organically
      const room = Math.max(0.08, 1 - heights[idx] / (MAX_PILE_H * 1.15));
      heights[idx] = Math.min(MAX_PILE_H, heights[idx] + amount * w * room);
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

  function stepPilePhysics(dt, wind) {
    if (cols < 3) return;

    // 1. Angle-of-repose granular slumping (multiple passes for smooth real avalanches)
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < cols - 1; i++) {
        const diff = heights[i] - heights[i + 1];
        if (diff > MAX_SLOPE) {
          const flow = (diff - MAX_SLOPE) * 0.34;
          heights[i] -= flow;
          heights[i + 1] += flow;
        } else if (diff < -MAX_SLOPE) {
          const flow = (-diff - MAX_SLOPE) * 0.34;
          heights[i] += flow;
          heights[i + 1] -= flow;
        }
      }
    }

    // 2. Wind saltation (surface crystals hop downwind off exposed ridges)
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
          heights[next] = Math.min(MAX_PILE_H, heights[next] + drift);
        }
      }
    }

    // 3. Gentle surface cohesion + self-weight compaction + edge taper
    let prev = heights[0];
    for (let i = 1; i < cols - 1; i++) {
      const cur = heights[i];
      const next = heights[i + 1];
      let h = cur + ((prev + next) * 0.5 - cur) * 0.045;
      if (h > 36) {
        h -= (h - 36) * 0.012 * dt;
      }
      prev = cur;
      heights[i] = Math.max(0, h);
    }
    heights[0] *= Math.max(0, 1 - 0.5 * dt);
    heights[cols - 1] *= Math.max(0, 1 - 0.5 * dt);

    // 4. Keep subtle glints on thick sunlit drifts
    if (sparkles.length < 18 && Math.random() < dt * 8) {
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
    pileCtx.clearRect(0, 0, pileW, PILE_CANVAS_H);

    // Quick exit while empty right after page refresh
    let maxH = 0;
    for (let i = 0; i < cols; i++) {
      if (heights[i] > maxH) maxH = heights[i];
    }
    if (maxH < 0.2 && puffs.length === 0) return;

    const baseY = PILE_CANVAS_H - 1;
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

  function stepAndRender(nowMs) {
    if (!active) return;

    if (!shouldRun()) {
      teardown();
      return;
    }

    if (reduced()) {
      snowCtx.clearRect(0, 0, vw, vh);
      if (pileCtx) pileCtx.clearRect(0, 0, pileW, PILE_CANVAS_H);
      rafId = requestAnimationFrame(stepAndRender);
      return;
    }

    const t = nowMs * 0.001;
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - (stepAndRender._last || nowMs)) * 0.001));
    stepAndRender._last = nowMs;

    // Smooth atmospheric wind field (gentle shifts + periodic breeze gusts)
    const gustWave = Math.max(0, Math.sin(t * 0.14) * Math.sin(t * 0.063 + 1.2));
    const globalWind = Math.sin(t * 0.19) * 16 + Math.cos(t * 0.071) * 10 + gustWave * 34;

    const footerRect = footerEl ? footerEl.getBoundingClientRect() : null;
    const footerNearViewport = Boolean(footerRect && footerRect.top <= vh + 60 && footerRect.bottom >= -40);

    // Pointer hover flattening & stepping snowflake spray on the collected snowbank
    if (pointer.inside && footerRect && cols > 2) {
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
          const rate = 1 - Math.exp(-7.5 * dt);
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
                heights[rimIdx] = Math.min(MAX_PILE_H, heights[rimIdx] + squash * 0.22);
              }
            }
          }

          if (totalSquash > 0.12) {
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

    // Pointer snow-kick when cursor sweeps across the collected snowbank
    if (pointer.active && footerRect && cols > 2) {
      const fx = pointer.x - footerRect.left;
      if (fx >= 0 && fx <= footerRect.width) {
        const localH = sampleHeight(fx);
        const crestY = footerRect.top - localH;
        const speed = Math.hypot(pointer.vx, pointer.vy);
        if (localH > 2 && speed > 45 && pointer.y >= crestY - 14 && pointer.y <= footerRect.top + 16) {
          const center = Math.round(fx / CELL_W);
          const kickSpan = 6;
          const kick = Math.min(2.6, speed * 0.0038);
          for (let d = -kickSpan; d <= kickSpan; d++) {
            const idx = center + d;
            if (idx < 0 || idx >= cols) continue;
            const falloff = Math.exp(-(d * d) / 14);
            const carv = Math.min(heights[idx], kick * falloff);
            heights[idx] -= carv;
            // Displaced snow pushes slightly outward to the sides
            const sideIdx = idx + (d === 0 ? (pointer.vx >= 0 ? 3 : -3) : Math.sign(d) * 2);
            if (sideIdx >= 0 && sideIdx < cols) {
              heights[sideIdx] = Math.min(MAX_PILE_H, heights[sideIdx] + carv * 0.55);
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

      // Check collision / collection on the footer snow pile
      let collected = false;
      if (footerRect && footerRect.width > 0) {
        const fx = f.x - footerRect.left;
        if (footerNearViewport) {
          if (fx >= 0 && fx <= footerRect.width) {
            const pileH = sampleHeight(fx);
            const surfaceY = footerRect.top - pileH + 2.2;
            if (f.y + f.r >= surfaceY && prevY < surfaceY + 26 && f.y <= footerRect.top + 16) {
              const volume = (0.38 + Math.pow(f.r, 1.55) * 0.24) * (0.65 + f.z * 0.35) * 1.5;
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
            const volume = (0.28 + Math.pow(f.r, 1.45) * 0.18) * (0.6 + f.z * 0.3) * 1.5;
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
  }

  function onPointerMove(e) {
    updatePointerCoords(e.clientX, e.clientY);
  }

  function onPointerDown(e) {
    updatePointerCoords(e.clientX, e.clientY);
  }

  function onTouchStart(e) {
    if (e.touches && e.touches[0]) {
      updatePointerCoords(e.touches[0].clientX, e.touches[0].clientY);
    }
  }

  function onTouchMove(e) {
    if (e.touches && e.touches[0]) {
      updatePointerCoords(e.touches[0].clientX, e.touches[0].clientY);
    }
  }

  function onPointerLeave() {
    pointer.inside = false;
    pointer.active = false;
    pointer.lastX = -9999;
    pointer.lastY = -9999;
  }

  function onPointerUp(e) {
    if (e.pointerType === 'touch') {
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
    if (isHolidayMode()) mountHats();

    snowCanvas = document.createElement('canvas');
    snowCanvas.className = 'pgc-snow-canvas';
    snowCanvas.setAttribute('aria-hidden', 'true');
    snowCanvas.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:45;';
    document.body.appendChild(snowCanvas);
    snowCtx = snowCanvas.getContext('2d');

    footerEl = document.querySelector('footer');
    if (footerEl) {
      if (getComputedStyle(footerEl).position === 'static') {
        footerEl.style.position = 'relative';
      }
      pileCanvas = document.createElement('canvas');
      pileCanvas.className = 'pgc-snow-pile';
      pileCanvas.setAttribute('aria-hidden', 'true');
      pileCanvas.style.cssText =
        `position:absolute;left:0;bottom:calc(100% - 1px);width:100%;height:${PILE_CANVAS_H}px;pointer-events:none;z-index:3;`;
      footerEl.appendChild(pileCanvas);
      pileCtx = pileCanvas.getContext('2d');
    }

    heights = new Float32Array(0);
    sparkles = [];
    flakes = [];
    puffs = [];
    flyingFlakes = [];
    hoverFlakeCooldown = 0;

    syncCanvasSizes();
    window.addEventListener('resize', syncCanvasSizes, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', onPointerLeave, { passive: true });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onPointerLeave, { passive: true });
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
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerLeave);
    window.removeEventListener('touchstart', onTouchStart);
    window.removeEventListener('touchmove', onTouchMove);
    window.removeEventListener('touchend', onPointerLeave);
    document.removeEventListener('pointerleave', onPointerLeave);
    window.removeEventListener('blur', onPointerLeave);
    if (snowCanvas && snowCanvas.parentNode) snowCanvas.parentNode.removeChild(snowCanvas);
    if (pileCanvas && pileCanvas.parentNode) pileCanvas.parentNode.removeChild(pileCanvas);
    unmountHats();
    snowCanvas = null;
    snowCtx = null;
    pileCanvas = null;
    pileCtx = null;
    heights = new Float32Array(0);
    flakes = [];
    puffs = [];
    flyingFlakes = [];
    sparkles = [];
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
