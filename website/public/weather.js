// Dynamic client-side weather effects (rain, snow via snow.js, haze).
// Inactive during holiday/special themes (December snow & hats, Jan 1-5 New Year fireworks)
// and whenever the user disables "Dynamic weather" in Settings or enables Reduce Motion.
(function () {
  'use strict';

  const root = document.documentElement;
  const CACHE_KEY = 'pgc-weather-cache-v1';
  const CACHE_TTL_MS = 10 * 60 * 1000;
  const REFRESH_INTERVAL_MS = 10 * 60 * 1000;
  const CELL_W = 3;
  const PILE_CANVAS_H = 74;
  const MAX_WATER_H = 42;
  const MAX_HAZE_BALLS = 220;
  const MAX_HAZE_STACK_H = 54;

  const OVERRIDE_KEY = 'pgc-weather-override';
  const OVERRIDE_ADM_KEY = 'pgc-weather-override-adm';

  const getManualOverride = () => {
    try {
      if (localStorage.getItem(OVERRIDE_ADM_KEY) !== 'P4671') return '';
      const v = localStorage.getItem(OVERRIDE_KEY);
      return v === 'rain' || v === 'haze' || v === 'snow' ? v : '';
    } catch (e) { return ''; }
  };

  const isWeatherOff = () => {
    try { return localStorage.getItem('pgc-weather') === 'off'; }
    catch (e) { return false; }
  };

  const isHolidayOrSpecial = () => {
    const now = new Date();
    const m = now.getMonth();
    const d = now.getDate();
    if (m === 11) return true; // December holiday theme
    if (m === 0 && d >= 1 && d <= 5) return true; // New Year fireworks special theme
    return false;
  };

  const reduced = () =>
    root.dataset.motion === 'reduced' ||
    (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const isLightTheme = () => root.dataset.theme === 'light';

  let detectedCondition = 'clear'; // 'clear' | 'rain' | 'snow' | 'haze'
  let activeMode = 'none';         // 'none' | 'rain' | 'haze'
  let rafId = 0;
  let fetchInFlight = false;
  let lastFetchAttemptAt = 0;

  let fxCanvas = null;
  let fxCtx = null;
  let pileCanvas = null;
  let pileCtx = null;
  let footerEl = null;

  let vw = 0;
  let vh = 0;
  let dpr = 1;
  let pileW = 0;
  let cols = 0;

  // Pointer & mobile touch tracking
  const pointer = {
    x: -9999,
    y: -9999,
    vx: 0,
    vy: 0,
    lastX: -9999,
    lastY: -9999,
    active: false,
    inside: false,
    time: 0,
    tapImpulse: 0
  };

  // Rain state
  let drops = [];
  let waterHeights = new Float32Array(0);
  let waterVel = new Float32Array(0);
  let splashDrops = [];
  let splashRings = [];
  let hoverSplashCooldown = 0;

  // Haze state
  let hazeWisps = [];
  let fallingBalls = [];
  let collectedBalls = [];
  let hazeDust = [];

  // ---------- Weather classification ----------
  function classifyOpenMeteo(current) {
    if (!current || typeof current !== 'object') return 'clear';
    const code = Number(current.weather_code);
    const snowfall = Number(current.snowfall || 0);
    const rain = Number(current.rain || 0);
    const visibility = current.visibility != null ? Number(current.visibility) : null;

    const SNOW_CODES = new Set([71, 73, 75, 77, 85, 86]);
    const RAIN_CODES = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99]);
    const HAZE_CODES = new Set([45, 48]);

    if (snowfall > 0 || SNOW_CODES.has(code)) return 'snow';
    if (rain > 0 || RAIN_CODES.has(code)) return 'rain';
    if (HAZE_CODES.has(code) || (Number.isFinite(visibility) && visibility < 3000)) return 'haze';
    return 'clear';
  }

  function readCachedWeather() {
    try {
      const raw = sessionStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.condition !== 'string') return null;
      if (Date.now() - Number(parsed.ts || 0) > CACHE_TTL_MS) return null;
      return parsed.condition;
    } catch (e) {
      return null;
    }
  }

  function writeCachedWeather(condition) {
    try {
      sessionStorage.setItem(CACHE_KEY, JSON.stringify({ condition, ts: Date.now() }));
    } catch (e) {}
  }

  async function fetchJson(url, timeoutMs) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs || 4500) : 0;
    try {
      const res = await fetch(url, {
        signal: ctrl ? ctrl.signal : undefined,
        cache: 'no-store'
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function getGrantedGeolocation() {
    try {
      if (!navigator.geolocation || !navigator.permissions || !navigator.permissions.query) return null;
      const perm = await navigator.permissions.query({ name: 'geolocation' });
      if (perm.state !== 'granted') return null;
      return await new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
          () => resolve(null),
          { timeout: 3500, maximumAge: 600000 }
        );
      });
    } catch (e) {
      return null;
    }
  }

  async function resolveClientCoords() {
    const gps = await getGrantedGeolocation();
    if (gps && Number.isFinite(gps.lat) && Number.isFinite(gps.lon)) return gps;

    const providers = [
      async () => {
        const d = await fetchJson('https://ipapi.co/json/', 4200);
        return { lat: Number(d.latitude), lon: Number(d.longitude) };
      },
      async () => {
        const d = await fetchJson('https://ipwho.is/', 4200);
        if (d && d.success === false) throw new Error('ipwho failed');
        return { lat: Number(d.latitude), lon: Number(d.longitude) };
      },
      async () => {
        const d = await fetchJson('https://get.geojs.io/v1/ip/geo.json', 4200);
        return { lat: Number(d.latitude), lon: Number(d.longitude) };
      }
    ];

    for (let i = 0; i < providers.length; i++) {
      try {
        const coords = await providers[i]();
        if (Number.isFinite(coords.lat) && Number.isFinite(coords.lon)) return coords;
      } catch (e) {}
    }
    return null;
  }

  async function detectClientWeather(force) {
    if (isHolidayOrSpecial() || isWeatherOff()) return;
    if (!force) {
      const cached = readCachedWeather();
      if (cached) {
        setCondition(cached);
        return;
      }
    }
    const now = Date.now();
    if (fetchInFlight || (!force && now - lastFetchAttemptAt < 45000)) return;
    fetchInFlight = true;
    lastFetchAttemptAt = now;
    try {
      const coords = await resolveClientCoords();
      if (!coords) return;
      const url =
        `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(coords.lat.toFixed(4))}` +
        `&longitude=${encodeURIComponent(coords.lon.toFixed(4))}` +
        `&current=weather_code,rain,snowfall,precipitation,visibility&timezone=auto`;
      const data = await fetchJson(url, 5000);
      const cond = classifyOpenMeteo(data && data.current);
      writeCachedWeather(cond);
      setCondition(cond);
    } catch (e) {
      // Fail silently when offline or blocked
    } finally {
      fetchInFlight = false;
    }
  }

  function notifySnowBridge(on) {
    const ov = getManualOverride();
    const effective = ov || (on ? 'snow' : detectedCondition);
    window.__pgcWeatherState = { condition: effective, override: ov };
    if (window.__pgcSnow && typeof window.__pgcSnow.setWeatherSnow === 'function') {
      window.__pgcSnow.setWeatherSnow(on);
    }
    window.dispatchEvent(new CustomEvent('pgc:weather', {
      detail: { condition: on ? 'snow' : effective, override: ov }
    }));
  }

  function desiredMode() {
    const ov = getManualOverride();
    if (ov === 'rain' || ov === 'haze') return ov;
    if (ov === 'snow') return 'none';
    if (isHolidayOrSpecial() || isWeatherOff()) return 'none';
    if (detectedCondition === 'rain') return 'rain';
    if (detectedCondition === 'haze') return 'haze';
    return 'none';
  }

  function setCondition(next) {
    const valid = next === 'rain' || next === 'snow' || next === 'haze' ? next : 'clear';
    detectedCondition = valid;
    syncMode();
  }

  function syncMode() {
    const ov = getManualOverride();
    const holidayOrOff = isHolidayOrSpecial() || isWeatherOff();
    const snowOn = ov ? ov === 'snow' : (!holidayOrOff && detectedCondition === 'snow');
    notifySnowBridge(snowOn);
    const next = desiredMode();
    if (next !== activeMode) {
      if (activeMode !== 'none') teardown();
      if (next !== 'none') setup(next);
    }
  }

  // ---------- Shared canvas & pointer lifecycle ----------
  function syncCanvasSizes() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    vw = window.innerWidth || document.documentElement.clientWidth || 1200;
    vh = window.innerHeight || document.documentElement.clientHeight || 800;

    if (fxCanvas && fxCtx) {
      fxCanvas.width = Math.round(vw * dpr);
      fxCanvas.height = Math.round(vh * dpr);
      fxCanvas.style.width = vw + 'px';
      fxCanvas.style.height = vh + 'px';
      fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    if (footerEl && pileCanvas && pileCtx) {
      const nextW = Math.max(1, footerEl.clientWidth || vw);
      const nextCols = Math.max(16, Math.ceil(nextW / CELL_W) + 1);

      if (activeMode === 'rain') {
        if (nextCols !== cols && waterHeights.length > 0) {
          const nextH = new Float32Array(nextCols);
          const nextV = new Float32Array(nextCols);
          const oldMax = waterHeights.length - 1;
          const newMax = nextCols - 1;
          for (let i = 0; i < nextCols; i++) {
            const pos = (i / Math.max(1, newMax)) * oldMax;
            const lo = Math.floor(pos);
            const hi = Math.min(oldMax, lo + 1);
            const frac = pos - lo;
            nextH[i] = waterHeights[lo] * (1 - frac) + waterHeights[hi] * frac;
            nextV[i] = waterVel[lo] * (1 - frac) + waterVel[hi] * frac;
          }
          waterHeights = nextH;
          waterVel = nextV;
        } else if (waterHeights.length === 0) {
          waterHeights = new Float32Array(nextCols);
          waterVel = new Float32Array(nextCols);
        }
      }

      if (activeMode === 'haze' && pileW > 0 && nextW !== pileW && collectedBalls.length > 0) {
        const scaleX = nextW / pileW;
        for (let i = 0; i < collectedBalls.length; i++) {
          collectedBalls[i].fx = Math.max(collectedBalls[i].r, Math.min(nextW - collectedBalls[i].r, collectedBalls[i].fx * scaleX));
          collectedBalls[i].settled = false;
        }
      }

      pileW = nextW;
      cols = nextCols;
      pileCanvas.width = Math.round(pileW * dpr);
      pileCanvas.height = Math.round(PILE_CANVAS_H * dpr);
      pileCanvas.style.width = pileW + 'px';
      pileCanvas.style.height = PILE_CANVAS_H + 'px';
      pileCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    if (activeMode === 'rain') {
      const targetDrops = Math.max(85, Math.min(210, Math.round((vw * vh) / 7600)));
      while (drops.length < targetDrops) drops.push(createRaindrop(true));
      if (drops.length > targetDrops) drops.length = targetDrops;
    } else if (activeMode === 'haze') {
      const targetBalls = Math.max(8, Math.min(18, Math.round((vw * vh) / 96000)));
      while (fallingBalls.length < targetBalls) fallingBalls.push(createFallingHazeBall(true));
      if (fallingBalls.length > targetBalls) fallingBalls.length = targetBalls;
      if (hazeWisps.length === 0) initHazeWisps();
    }
  }

  function updatePointerCoords(x, y, isTouchTap) {
    const now = performance.now();
    const dt = Math.max(0.008, (now - (pointer.time || now)) * 0.001);
    if (pointer.lastX > -9000) {
      const nvx = Math.max(-700, Math.min(700, (x - pointer.lastX) / dt));
      const nvy = Math.max(-700, Math.min(700, (y - pointer.lastY) / dt));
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
    if (isTouchTap) pointer.tapImpulse = 1;
  }

  function onPointerMove(e) {
    updatePointerCoords(e.clientX, e.clientY, false);
  }

  function onPointerDown(e) {
    updatePointerCoords(e.clientX, e.clientY, true);
  }

  function onTouchStart(e) {
    if (e.touches && e.touches[0]) {
      updatePointerCoords(e.touches[0].clientX, e.touches[0].clientY, true);
    }
  }

  function onTouchMove(e) {
    if (e.touches && e.touches[0]) {
      updatePointerCoords(e.touches[0].clientX, e.touches[0].clientY, false);
    }
  }

  function onPointerLeave() {
    pointer.inside = false;
    pointer.active = false;
    pointer.lastX = -9999;
    pointer.lastY = -9999;
  }

  function onPointerUp(e) {
    if (e.pointerType === 'touch') onPointerLeave();
  }

  // ---------- RAIN PHYSICS & RENDERING ----------
  function createRaindrop(randomY) {
    const z = 0.25 + Math.random() * 0.75;
    const len = 12 + z * 18 + Math.random() * 8;
    const vy = 580 + z * 340 + Math.random() * 140;
    return {
      x: Math.random() * Math.max(vw, 320),
      y: randomY ? Math.random() * Math.max(vh, 480) : -24 - Math.random() * 90,
      z,
      len,
      vy,
      vx: 0,
      alpha: 0.22 + z * 0.36,
      width: 0.8 + z * 0.75
    };
  }

  function sampleWaterHeight(fx) {
    if (cols < 2) return 0;
    const c = Math.max(0, Math.min(cols - 1.001, fx / CELL_W));
    const i = Math.floor(c);
    const f = c - i;
    return waterHeights[i] * (1 - f) + waterHeights[i + 1] * f;
  }

  function depositWater(fx, radiusPx, amount) {
    if (cols < 2) return;
    const center = Math.round(fx / CELL_W);
    const span = Math.max(2, Math.round(radiusPx / CELL_W));
    let wSum = 0;
    for (let d = -span; d <= span; d++) {
      const idx = center + d;
      if (idx < 0 || idx >= cols) continue;
      wSum += Math.exp(-(d * d) / (span * 0.9));
    }
    if (wSum <= 0) return;
    for (let d = -span; d <= span; d++) {
      const idx = center + d;
      if (idx < 0 || idx >= cols) continue;
      const w = Math.exp(-(d * d) / (span * 0.9)) / wSum;
      const room = Math.max(0.08, 1 - waterHeights[idx] / (MAX_WATER_H * 1.08));
      waterHeights[idx] = Math.min(MAX_WATER_H, waterHeights[idx] + amount * w * room);
    }
  }

  function spawnWaterSplash(screenX, screenY, count, vxBias, upwardMin, upwardMax) {
    for (let i = 0; i < count; i++) {
      if (splashDrops.length > 180) break;
      const spread = (Math.random() - 0.5) * 165;
      splashDrops.push({
        x: screenX + (Math.random() - 0.5) * 22,
        y: screenY - 1,
        vx: spread + vxBias,
        vy: -(upwardMin + Math.random() * (upwardMax - upwardMin)),
        r: 1.0 + Math.random() * 1.85,
        alpha: 0.58 + Math.random() * 0.34,
        life: 0,
        maxLife: 0.36 + Math.random() * 0.38
      });
    }
    if (splashRings.length < 36) {
      splashRings.push({
        x: screenX,
        y: screenY,
        rx: 4,
        maxRx: 14 + Math.random() * 16,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.2
      });
    }
  }

  function stepWaterPhysics(dt) {
    if (cols < 3) return;
    const subSteps = 2;
    const subDt = dt / subSteps;
    const tension = 175;
    const damping = 2.6;

    for (let s = 0; s < subSteps; s++) {
      for (let i = 1; i < cols - 1; i++) {
        const avgNeighbor = (waterHeights[i - 1] + waterHeights[i + 1]) * 0.5;
        const accel = tension * (avgNeighbor - waterHeights[i]) - damping * waterVel[i];
        waterVel[i] += accel * subDt;
      }
      for (let i = 1; i < cols - 1; i++) {
        waterHeights[i] = Math.max(0, Math.min(MAX_WATER_H + 8, waterHeights[i] + waterVel[i] * subDt));
      }
    }

    // Gentle leveling & edge taper so calm water pools smoothly
    let prev = waterHeights[0];
    for (let i = 1; i < cols - 1; i++) {
      const cur = waterHeights[i];
      const next = waterHeights[i + 1];
      waterHeights[i] = cur + ((prev + next) * 0.5 - cur) * Math.min(0.18, 2.2 * dt);
      prev = cur;
    }
    waterHeights[0] *= Math.max(0, 1 - 0.4 * dt);
    waterHeights[cols - 1] *= Math.max(0, 1 - 0.4 * dt);
  }

  function renderWaterPile(t) {
    if (!pileCtx || !pileCanvas || cols < 2) return;
    pileCtx.clearRect(0, 0, pileW, PILE_CANVAS_H);

    let maxH = 0;
    for (let i = 0; i < cols; i++) {
      if (waterHeights[i] > maxH) maxH = waterHeights[i];
    }
    if (maxH < 0.25) return;

    const baseY = PILE_CANVAS_H - 1;
    const light = isLightTheme();

    pileCtx.save();
    pileCtx.beginPath();
    pileCtx.moveTo(0, baseY);
    pileCtx.lineTo(0, baseY - waterHeights[0]);
    for (let i = 0; i < cols - 1; i++) {
      const x0 = i * CELL_W;
      const y0 = baseY - waterHeights[i];
      const x1 = (i + 1) * CELL_W;
      const y1 = baseY - waterHeights[i + 1];
      pileCtx.quadraticCurveTo(x0, y0, (x0 + x1) * 0.5, (y0 + y1) * 0.5);
    }
    pileCtx.lineTo(pileW, baseY - waterHeights[cols - 1]);
    pileCtx.lineTo(pileW, baseY);
    pileCtx.closePath();

    const topY = Math.max(4, baseY - maxH);
    const bodyGrad = pileCtx.createLinearGradient(0, topY, 0, baseY);
    if (light) {
      bodyGrad.addColorStop(0, 'rgba(72, 168, 228, 0.46)');
      bodyGrad.addColorStop(0.55, 'rgba(38, 134, 198, 0.56)');
      bodyGrad.addColorStop(1, 'rgba(20, 96, 158, 0.66)');
    } else {
      bodyGrad.addColorStop(0, 'rgba(130, 224, 255, 0.44)');
      bodyGrad.addColorStop(0.5, 'rgba(64, 174, 226, 0.54)');
      bodyGrad.addColorStop(1, 'rgba(22, 108, 164, 0.68)');
    }
    pileCtx.fillStyle = bodyGrad;
    pileCtx.fill();

    // Specular meniscus surface line + shimmer
    pileCtx.beginPath();
    pileCtx.moveTo(0, baseY - waterHeights[0]);
    for (let i = 0; i < cols - 1; i++) {
      const x0 = i * CELL_W;
      const y0 = baseY - waterHeights[i];
      const x1 = (i + 1) * CELL_W;
      const y1 = baseY - waterHeights[i + 1];
      pileCtx.quadraticCurveTo(x0, y0, (x0 + x1) * 0.5, (y0 + y1) * 0.5);
    }
    pileCtx.lineWidth = light ? 1.6 : 1.5;
    pileCtx.strokeStyle = light ? 'rgba(220, 244, 255, 0.85)' : 'rgba(210, 246, 255, 0.88)';
    pileCtx.stroke();

    // Subtle animated caustic glints near water surface
    const glintCount = 8;
    for (let g = 0; g < glintCount; g++) {
      const gx = ((g + 0.5) / glintCount) * pileW + Math.sin(t * 1.1 + g * 2.1) * 28;
      const gh = sampleWaterHeight(gx);
      if (gh < 4) continue;
      const gy = baseY - gh * (0.45 + 0.25 * Math.sin(t * 2 + g));
      const ga = (0.14 + 0.1 * Math.sin(t * 2.4 + g * 1.7)) * Math.min(1, gh / 14);
      pileCtx.fillStyle = light ? `rgba(255,255,255,${ga.toFixed(3)})` : `rgba(200,248,255,${ga.toFixed(3)})`;
      pileCtx.beginPath();
      pileCtx.ellipse(gx, gy, 10, 1.5, 0, 0, Math.PI * 2);
      pileCtx.fill();
    }

    pileCtx.restore();
  }

  function stepRain(dt, t, nowMs) {
    const light = isLightTheme();
    const wind = Math.sin(t * 0.35) * 32 + Math.cos(t * 0.14) * 18;
    const footerRect = footerEl ? footerEl.getBoundingClientRect() : null;
    const footerNearViewport = Boolean(footerRect && footerRect.top <= vh + 60 && footerRect.bottom >= -40);

    // Pointer hover or finger touch on the collected water reduces that spot's water level & splashes upward
    if ((pointer.inside || pointer.tapImpulse > 0) && footerRect && cols > 2) {
      const fx = pointer.x - footerRect.left;
      if (fx >= -18 && fx <= footerRect.width + 18) {
        const clampedFx = Math.max(0, Math.min(footerRect.width, fx));
        const center = Math.round(clampedFx / CELL_W);
        let localMaxH = 0;
        const probeSpan = 9;
        for (let d = -probeSpan; d <= probeSpan; d++) {
          const idx = center + d;
          if (idx >= 0 && idx < cols && waterHeights[idx] > localMaxH) {
            localMaxH = waterHeights[idx];
          }
        }
        const crestY = footerRect.top - localMaxH;
        if (localMaxH > 0.8 && pointer.y >= crestY - 40 && pointer.y <= footerRect.top + 22) {
          const pressSpan = 11;
          const filmFloor = 0.45;
          const isTap = pointer.tapImpulse > 0;
          const speed = Math.hypot(pointer.vx, pointer.vy);
          const rate = isTap ? 0.58 : (1 - Math.exp(-(6.8 + Math.min(6, speed * 0.015)) * dt));
          let removedTotal = 0;

          for (let d = -pressSpan; d <= pressSpan; d++) {
            const idx = center + d;
            if (idx < 0 || idx >= cols) continue;
            const norm = d / (pressSpan * 0.65);
            const falloff = Math.exp(-norm * norm * 1.3);
            const excess = Math.max(0, waterHeights[idx] - filmFloor);
            if (excess <= 0.02) continue;
            const dropAmt = excess * rate * falloff;
            waterHeights[idx] = Math.max(filmFloor, waterHeights[idx] - dropAmt);
            waterVel[idx] -= dropAmt * 18;
            removedTotal += dropAmt;

            // Only a small fraction ripples outward as a wave so the touched spot visibly reduces in level
            if (Math.abs(d) > pressSpan * 0.55) {
              const outIdx = center + Math.sign(d) * (pressSpan + 2);
              if (outIdx >= 0 && outIdx < cols) {
                waterVel[outIdx] += dropAmt * 12;
              }
            }
          }

          if (removedTotal > 0.08) {
            hoverSplashCooldown -= dt;
            if (isTap || hoverSplashCooldown <= 0) {
              const burst = isTap
                ? Math.max(8, Math.min(15, Math.round(removedTotal * 1.4)))
                : Math.max(3, Math.min(9, Math.round(removedTotal * 1.3)));
              const surfaceY = footerRect.top - sampleWaterHeight(clampedFx);
              const spawnY = Math.min(surfaceY, footerRect.top - 1);
              spawnWaterSplash(pointer.x, spawnY, burst, pointer.vx * 0.16, 95, 225);
              hoverSplashCooldown = 0.04;
            }
          }
        }
      }
      pointer.tapImpulse = 0;
    }

    pointer.vx *= Math.pow(0.05, dt);
    pointer.vy *= Math.pow(0.05, dt);
    if (nowMs - pointer.time > 180) pointer.active = false;

    fxCtx.clearRect(0, 0, vw, vh);
    fxCtx.lineCap = 'round';

    const dropRgb = light ? '46, 128, 192' : '168, 228, 255';
    for (let i = 0; i < drops.length; i++) {
      const d = drops[i];
      const prevY = d.y;
      d.vx = wind * (0.45 + d.z * 0.45);
      d.x += d.vx * dt;
      d.y += d.vy * dt;

      if (d.x < -20) d.x += vw + 40;
      else if (d.x > vw + 20) d.x -= vw + 40;

      let collected = false;
      if (footerRect && footerRect.width > 0) {
        const fx = d.x - footerRect.left;
        if (footerNearViewport) {
          if (fx >= 0 && fx <= footerRect.width) {
            const wh = sampleWaterHeight(fx);
            const surfaceY = footerRect.top - wh + 1.5;
            if (d.y >= surfaceY && prevY < surfaceY + 34 && d.y <= footerRect.top + 20) {
              const amt = (0.34 + d.z * 0.42);
              depositWater(fx, 8 + d.z * 8, amt);
              if (Math.random() < 0.34) {
                spawnWaterSplash(d.x, surfaceY, 1 + (d.z > 0.7 ? 1 : 0), d.vx * 0.08, 42, 96);
              }
              collected = true;
            }
          }
        } else if (d.y > vh + 20) {
          if (fx >= 0 && fx <= footerRect.width) {
            depositWater(fx, 10, 0.28 + d.z * 0.25);
          }
          collected = true;
        }
      }

      if (collected || d.y > vh + 30) {
        drops[i] = createRaindrop(false);
        continue;
      }

      const tailX = d.x - (d.vx / d.vy) * d.len;
      const tailY = d.y - d.len;
      fxCtx.strokeStyle = `rgba(${dropRgb}, ${d.alpha.toFixed(3)})`;
      fxCtx.lineWidth = d.width;
      fxCtx.beginPath();
      fxCtx.moveTo(tailX, tailY);
      fxCtx.lineTo(d.x, d.y);
      fxCtx.stroke();
    }

    // Ballistic water splash droplets (never re-add water to keep hovered area reduced)
    const splashRgb = light ? '72, 162, 224' : '195, 240, 255';
    for (let i = splashDrops.length - 1; i >= 0; i--) {
      const s = splashDrops[i];
      s.life += dt;
      if (s.life >= s.maxLife) {
        splashDrops.splice(i, 1);
        continue;
      }
      s.vy += 460 * dt;
      s.vx *= Math.exp(-1.8 * dt);
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      const p = s.life / s.maxLife;
      const a = s.alpha * (1 - p * p);
      fxCtx.fillStyle = `rgba(${splashRgb}, ${a.toFixed(3)})`;
      fxCtx.beginPath();
      fxCtx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      fxCtx.fill();
    }

    // Subtle expanding splash ripples on surface
    for (let i = splashRings.length - 1; i >= 0; i--) {
      const r = splashRings[i];
      r.life += dt;
      if (r.life >= r.maxLife) {
        splashRings.splice(i, 1);
        continue;
      }
      const p = r.life / r.maxLife;
      const rx = r.rx + (r.maxRx - r.rx) * (1 - Math.pow(1 - p, 2));
      const a = (1 - p) * 0.45;
      fxCtx.strokeStyle = `rgba(${splashRgb}, ${a.toFixed(3)})`;
      fxCtx.lineWidth = 1.1;
      fxCtx.beginPath();
      fxCtx.ellipse(r.x, r.y, rx, rx * 0.28, 0, 0, Math.PI * 2);
      fxCtx.stroke();
    }

    stepWaterPhysics(dt);
    renderWaterPile(t);
  }

  // ---------- HAZE PHYSICS & RENDERING ----------
  function initHazeWisps() {
    hazeWisps = [];
    for (let i = 0; i < 4; i++) {
      hazeWisps.push({
        x: Math.random() * Math.max(vw, 800),
        y: (0.12 + i * 0.22) * Math.max(vh, 600),
        r: 220 + Math.random() * 180,
        vx: (i % 2 === 0 ? 1 : -1) * (12 + Math.random() * 14),
        phase: Math.random() * Math.PI * 2
      });
    }
  }

  function createFallingHazeBall(randomY) {
    const z = 0.25 + Math.random() * 0.75;
    const r = 4.2 + Math.random() * 4.4 * (0.65 + z * 0.35);
    // Heavy condensed droplets/glassy mist beads fall at realistic terminal speed (~210-370 px/s, scaled by sqrt(r))
    const massFactor = Math.sqrt(r / 5.6);
    const terminalVy = (210 + z * 110 + Math.random() * 35) * massFactor;
    const startVisible = randomY && Math.random() < 0.45;
    return {
      x: Math.random() * Math.max(vw, 320),
      y: startVisible ? Math.random() * Math.max(vh, 480) : -18 - Math.random() * 60,
      delay: startVisible ? 0 : (0.5 + Math.random() * 2.2),
      z,
      r,
      vx: (Math.random() - 0.5) * 12,
      vy: startVisible ? terminalVy * (0.88 + Math.random() * 0.14) : terminalVy * 0.58,
      terminalVy,
      swayPhase: Math.random() * Math.PI * 2,
      swayFreq: 0.7 + Math.random() * 0.8,
      swayAmp: 2.5 + Math.random() * 4.0,
      refractSeed: Math.random() * Math.PI * 2,
      alpha: 0.68 + z * 0.28
    };
  }

  function drawHazeBall(ctx, x, y, r, alpha, scaleX, scaleY, light, seed) {
    const s = seed || 0;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(x, y);
    if (scaleX !== 1 || scaleY !== 1) ctx.scale(scaleX, scaleY);

    // Clip all interior glass shading & refractions inside the solid sphere
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.clip();

    // 1. Dense refractive glass body (lit upper-left -> heavy deep glass lower-right)
    const bodyGrad = ctx.createLinearGradient(-r * 0.85, -r * 0.85, r * 0.9, r * 0.9);
    if (light) {
      bodyGrad.addColorStop(0, 'rgba(246, 252, 255, 0.74)');
      bodyGrad.addColorStop(0.42, 'rgba(176, 206, 232, 0.66)');
      bodyGrad.addColorStop(0.82, 'rgba(104, 146, 184, 0.76)');
      bodyGrad.addColorStop(1, 'rgba(72, 112, 152, 0.84)');
    } else {
      bodyGrad.addColorStop(0, 'rgba(214, 238, 255, 0.58)');
      bodyGrad.addColorStop(0.45, 'rgba(134, 184, 218, 0.62)');
      bodyGrad.addColorStop(0.84, 'rgba(70, 122, 162, 0.74)');
      bodyGrad.addColorStop(1, 'rgba(42, 84, 120, 0.84)');
    }
    ctx.fillStyle = bodyGrad;
    ctx.fillRect(-r, -r, r * 2, r * 2);

    // 2. Focused caustic lens refraction pool in the lower-right interior
    const cx = r * (0.26 + Math.cos(s) * 0.05);
    const cy = r * (0.32 + Math.sin(s) * 0.04);
    const caustic = ctx.createRadialGradient(cx, cy, r * 0.04, cx, cy, r * 0.72);
    if (light) {
      caustic.addColorStop(0, 'rgba(255, 255, 255, 0.82)');
      caustic.addColorStop(0.38, 'rgba(210, 238, 255, 0.42)');
      caustic.addColorStop(1, 'rgba(180, 222, 255, 0)');
    } else {
      caustic.addColorStop(0, 'rgba(228, 248, 255, 0.72)');
      caustic.addColorStop(0.4, 'rgba(155, 225, 255, 0.34)');
      caustic.addColorStop(1, 'rgba(120, 205, 255, 0)');
    }
    ctx.fillStyle = caustic;
    ctx.fillRect(-r, -r, r * 2, r * 2);

    // 3. Little chromatic dispersion & caustic rim arcs along lower-right curve
    const baseAng = 0.25 + Math.sin(s * 1.7) * 0.22;
    ctx.lineCap = 'round';
    ctx.strokeStyle = light ? 'rgba(140, 214, 255, 0.52)' : 'rgba(150, 234, 255, 0.56)';
    ctx.lineWidth = Math.max(0.7, r * 0.14);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.74, baseAng, baseAng + 1.05);
    ctx.stroke();

    ctx.strokeStyle = light ? 'rgba(218, 200, 255, 0.34)' : 'rgba(220, 210, 255, 0.3)';
    ctx.lineWidth = Math.max(0.5, r * 0.09);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.8, baseAng + 0.14, baseAng + 0.88);
    ctx.stroke();

    // 4. Tiny internal refraction facet glints
    ctx.save();
    ctx.rotate(s * 0.8 - 0.55);
    ctx.fillStyle = light ? 'rgba(255, 255, 255, 0.36)' : 'rgba(235, 250, 255, 0.32)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.08, r * 0.12, r * 0.34, Math.max(0.55, r * 0.07), 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = light ? 'rgba(195, 232, 255, 0.28)' : 'rgba(165, 230, 255, 0.26)';
    ctx.beginPath();
    ctx.ellipse(r * 0.18, -r * 0.06, r * 0.22, Math.max(0.45, r * 0.05), -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 5. Internal dark glass rim for heavy optical wall thickness
    ctx.strokeStyle = light ? 'rgba(64, 100, 138, 0.36)' : 'rgba(24, 60, 92, 0.48)';
    ctx.lineWidth = Math.max(0.9, r * 0.18);
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(0.5, r - 0.35), 0, Math.PI * 2);
    ctx.stroke();

    // 6. Crisp top-left glass specular highlight + tiny secondary reflection
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.34, -r * 0.34, r * 0.22, r * 0.11, -0.62, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
    ctx.beginPath();
    ctx.arc(r * 0.34, -r * 0.24, Math.max(0.5, r * 0.08), 0, Math.PI * 2);
    ctx.fill();

    ctx.restore(); // end clip

    // Subtle crisp outer glass edge (no soap-bubble halo)
    ctx.strokeStyle = light ? 'rgba(95, 136, 174, 0.34)' : 'rgba(196, 234, 255, 0.26)';
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  function addCollectedHazeBall(fx, r, vx, vy, alpha, seed) {
    if (pileW <= 0) return;
    if (collectedBalls.length >= MAX_HAZE_BALLS) {
      // Gently recycle oldest settled bottom ball only when full
      for (let i = 0; i < collectedBalls.length; i++) {
        if (!collectedBalls[i].crushing) {
          collectedBalls.splice(i, 1);
          break;
        }
      }
    }
    collectedBalls.push({
      fx: Math.max(r, Math.min(pileW - r, fx)),
      yFromBottom: Math.min(PILE_CANVAS_H - r - 2, r + 6),
      vx: Math.max(-55, Math.min(55, vx * 0.22)),
      vy: Math.min(0, -Math.abs(vy) * 0.24), // heavy downward landing impulse
      r,
      seed: seed || Math.random() * Math.PI * 2,
      alpha: Math.max(0.76, alpha),
      settled: false,
      calmFrames: 0,
      crushing: false,
      crushT: 0,
      poppedDust: false
    });
  }

  function crushHazeBall(b) {
    if (b.crushing) return;
    b.crushing = true;
    b.crushT = 0;
    b.settled = false;
    // Wake neighboring balls above so stacked balls tumble naturally into the cleared space
    for (let j = 0; j < collectedBalls.length; j++) {
      const other = collectedBalls[j];
      if (other === b || other.crushing) continue;
      const dx = other.fx - b.fx;
      const dy = other.yFromBottom - b.yFromBottom;
      if (dx * dx + dy * dy < 38 * 38 && dy >= -4) {
        other.settled = false;
        other.calmFrames = 0;
      }
    }
  }

  function spawnHazeDust(screenX, screenY, r, vxBias) {
    for (let i = 0; i < 5; i++) {
      if (hazeDust.length > 180) break;
      const ang = Math.random() * Math.PI * 2;
      const sp = 22 + Math.random() * 58;
      hazeDust.push({
        x: screenX + (Math.random() - 0.5) * r,
        y: screenY + (Math.random() - 0.5) * r * 0.5,
        vx: Math.cos(ang) * sp + vxBias * 0.12,
        vy: Math.sin(ang) * sp - 18,
        r: 1.4 + Math.random() * 2.2,
        life: 0,
        maxLife: 0.26 + Math.random() * 0.24
      });
    }
  }

  function stepHazePile(dt, footerRect) {
    const grav = 920; // heavier downward settling weight
    const baseY = PILE_CANVAS_H - 1;

    // 1. Update crushing animations & prune vanished balls
    for (let i = collectedBalls.length - 1; i >= 0; i--) {
      const b = collectedBalls[i];
      if (!b.crushing) continue;
      b.crushT += dt / 0.17;
      if (!b.poppedDust && b.crushT >= 0.4 && footerRect) {
        b.poppedDust = true;
        spawnHazeDust(footerRect.left + b.fx, footerRect.top - b.yFromBottom, b.r, pointer.vx);
      }
      if (b.crushT >= 1) {
        collectedBalls.splice(i, 1);
      }
    }

    // 2. Integrate falling/rolling stacked balls + multi-pass sphere-sphere collision
    const n = collectedBalls.length;
    for (let i = 0; i < n; i++) {
      const b = collectedBalls[i];
      if (b.crushing || b.settled) continue;
      b.vy -= grav * dt; // yFromBottom increases upward, so gravity is negative
      b.vx *= Math.exp(-4.8 * dt);
      b.vy *= Math.exp(-1.2 * dt);
      b.fx += b.vx * dt;
      b.yFromBottom += b.vy * dt;

      if (b.fx < b.r) { b.fx = b.r; b.vx = Math.abs(b.vx) * 0.14; }
      else if (b.fx > pileW - b.r) { b.fx = pileW - b.r; b.vx = -Math.abs(b.vx) * 0.14; }

      if (b.yFromBottom < b.r) {
        b.yFromBottom = b.r;
        if (b.vy < 0) b.vy = 0;
      }
      if (b.yFromBottom > MAX_HAZE_STACK_H) {
        b.yFromBottom = MAX_HAZE_STACK_H;
        if (b.vy > 0) b.vy = 0;
      }
    }

    // Ball-on-ball stacking contact resolution (3 passes for solid pile packing)
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < n; i++) {
        const a = collectedBalls[i];
        if (a.crushing) continue;
        for (let j = i + 1; j < n; j++) {
          const b = collectedBalls[j];
          if (b.crushing) continue;
          if (a.settled && b.settled) continue;

          let dx = b.fx - a.fx;
          let dy = b.yFromBottom - a.yFromBottom;
          const minD = a.r + b.r;
          const d2 = dx * dx + dy * dy;
          if (d2 >= minD * minD) continue;

          let dist = Math.sqrt(d2);
          if (dist < 0.001) {
            dx = (i % 2 === 0 ? 1 : -1) * 0.5;
            dy = 0.86;
            dist = 1;
          }
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = minD - dist;

          if (a.settled && !b.settled) {
            b.fx += nx * overlap;
            b.yFromBottom += ny * overlap;
            if (b.vy < 0 && ny > 0.2) b.vy *= 0.18;
            b.vx += nx * 16 * dt;
          } else if (b.settled && !a.settled) {
            a.fx -= nx * overlap;
            a.yFromBottom -= ny * overlap;
            if (a.vy < 0 && ny < -0.2) a.vy *= 0.18;
            a.vx -= nx * 16 * dt;
          } else {
            const half = overlap * 0.5;
            a.fx -= nx * half;
            a.yFromBottom -= ny * half;
            b.fx += nx * half;
            b.yFromBottom += ny * half;
            a.vx *= 0.82;
            b.vx *= 0.82;
            a.vy *= 0.78;
            b.vy *= 0.78;
          }
        }
        // Re-clamp floor & side walls
        a.fx = Math.max(a.r, Math.min(pileW - a.r, a.fx));
        if (a.yFromBottom < a.r) {
          a.yFromBottom = a.r;
          if (a.vy < 0) a.vy = 0;
        }
      }
    }

    // Settle calm balls
    for (let i = 0; i < n; i++) {
      const b = collectedBalls[i];
      if (b.crushing || b.settled) continue;
      if (Math.hypot(b.vx, b.vy) < 12) {
        b.calmFrames++;
        if (b.calmFrames > 9) {
          b.settled = true;
          b.vx = 0;
          b.vy = 0;
        }
      } else {
        b.calmFrames = 0;
      }
    }

    // Render collected glassy haze balls on pileCanvas
    if (!pileCtx || !pileCanvas) return;
    pileCtx.clearRect(0, 0, pileW, PILE_CANVAS_H);
    if (collectedBalls.length === 0) return;

    const light = isLightTheme();
    for (let i = 0; i < collectedBalls.length; i++) {
      const b = collectedBalls[i];
      const cy = baseY - b.yFromBottom;
      if (b.crushing) {
        const p = Math.min(1, b.crushT);
        const sx = 1 + p * 0.55;
        const sy = Math.max(0.08, 1 - p * 0.92);
        const squashY = cy + b.r * (1 - sy);
        drawHazeBall(pileCtx, b.fx, squashY, b.r, b.alpha * (1 - p), sx, sy, light, b.seed);
      } else {
        drawHazeBall(pileCtx, b.fx, cy, b.r, b.alpha, 1, 1, light, b.seed);
      }
    }
  }

  function stepHaze(dt, t, nowMs) {
    const light = isLightTheme();
    const footerRect = footerEl ? footerEl.getBoundingClientRect() : null;
    const footerNearViewport = Boolean(footerRect && footerRect.top <= vh + 60 && footerRect.bottom >= -40);

    // Mouse hover or finger touch crushes and vanishes touched haze balls
    if ((pointer.inside || pointer.tapImpulse > 0) && footerRect && collectedBalls.length > 0) {
      const fx = pointer.x - footerRect.left;
      const fyFromBottom = footerRect.top - pointer.y;
      if (fx >= -28 && fx <= footerRect.width + 28 && fyFromBottom >= -18 && fyFromBottom <= MAX_HAZE_STACK_H + 34) {
        const touchRadius = pointer.tapImpulse > 0 ? 30 : 24;
        for (let i = 0; i < collectedBalls.length; i++) {
          const b = collectedBalls[i];
          if (b.crushing) continue;
          const dx = b.fx - fx;
          const dy = b.yFromBottom - fyFromBottom;
          const hitR = touchRadius + b.r;
          if (dx * dx + dy * dy <= hitR * hitR) {
            crushHazeBall(b);
          }
        }
      }
      pointer.tapImpulse = 0;
    }

    pointer.vx *= Math.pow(0.05, dt);
    pointer.vy *= Math.pow(0.05, dt);
    if (nowMs - pointer.time > 180) pointer.active = false;

    fxCtx.clearRect(0, 0, vw, vh);

    // Subtle drifting atmospheric haze layer
    const mistRgb = light ? '160, 188, 214' : '182, 218, 238';
    for (let i = 0; i < hazeWisps.length; i++) {
      const w = hazeWisps[i];
      w.x += w.vx * dt;
      if (w.x < -w.r) w.x = vw + w.r;
      else if (w.x > vw + w.r) w.x = -w.r;
      const wy = w.y + Math.sin(t * 0.25 + w.phase) * 18;
      const grad = fxCtx.createRadialGradient(w.x, wy, w.r * 0.1, w.x, wy, w.r);
      grad.addColorStop(0, `rgba(${mistRgb}, ${light ? '0.11' : '0.08'})`);
      grad.addColorStop(1, `rgba(${mistRgb}, 0)`);
      fxCtx.fillStyle = grad;
      fxCtx.beginPath();
      fxCtx.arc(w.x, wy, w.r, 0, Math.PI * 2);
      fxCtx.fill();
    }

    // Falling heavy glassy haze balls (staggered so they fall less often)
    for (let i = 0; i < fallingBalls.length; i++) {
      const f = fallingBalls[i];
      if (f.delay > 0) {
        f.delay -= dt;
        continue;
      }
      const prevY = f.y;
      const swayVx = Math.cos(f.swayPhase + t * f.swayFreq) * f.swayAmp;
      f.vx += (swayVx - f.vx) * Math.min(1, 2.0 * dt);
      f.vy = Math.min(f.terminalVy, f.vy + 760 * dt);
      f.x += f.vx * dt;
      f.y += f.vy * dt;

      if (f.x < -20) f.x += vw + 40;
      else if (f.x > vw + 20) f.x -= vw + 40;

      let landed = false;
      if (footerRect && footerRect.width > 0) {
        const fx = f.x - footerRect.left;
        if (footerNearViewport) {
          if (fx >= 0 && fx <= footerRect.width) {
            const fyFromBottom = footerRect.top - f.y;
            const prevFyFromBottom = footerRect.top - prevY;
            if (fyFromBottom <= MAX_HAZE_STACK_H + 14 && prevFyFromBottom >= -10 && f.y <= footerRect.top + 16) {
              if (fyFromBottom <= f.r + 2) {
                addCollectedHazeBall(fx, f.r, f.vx, f.vy, f.alpha, f.refractSeed);
                landed = true;
              } else {
                const midFy = (fyFromBottom + prevFyFromBottom) * 0.5;
                for (let j = 0; j < collectedBalls.length; j++) {
                  const cb = collectedBalls[j];
                  if (cb.crushing) continue;
                  const dx = fx - cb.fx;
                  const dy = fyFromBottom - cb.yFromBottom;
                  const dyMid = midFy - cb.yFromBottom;
                  const hit = f.r + cb.r;
                  if (dx * dx + dy * dy <= hit * hit || dx * dx + dyMid * dyMid <= hit * hit) {
                    addCollectedHazeBall(fx, f.r, f.vx, f.vy, f.alpha, f.refractSeed);
                    landed = true;
                    break;
                  }
                }
              }
            }
          }
        } else if (f.y > vh + 24) {
          if (fx >= 0 && fx <= footerRect.width && Math.random() < 0.35) {
            addCollectedHazeBall(fx, f.r, f.vx, f.vy, f.alpha, f.refractSeed);
          }
          landed = true;
        }
      }

      if (landed || f.y > vh + 30) {
        fallingBalls[i] = createFallingHazeBall(false);
        continue;
      }

      drawHazeBall(fxCtx, f.x, f.y, f.r, f.alpha, 1, 1, light, f.refractSeed + t * 0.35);
    }

    // Dissipating crushed haze mist dust
    const dustRgb = light ? '145, 175, 204' : '222, 244, 255';
    for (let i = hazeDust.length - 1; i >= 0; i--) {
      const p = hazeDust[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        hazeDust.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= Math.exp(-3 * dt);
      p.vy *= Math.exp(-3 * dt);
      const a = (1 - p.life / p.maxLife) * 0.55;
      fxCtx.fillStyle = `rgba(${dustRgb}, ${a.toFixed(3)})`;
      fxCtx.beginPath();
      fxCtx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      fxCtx.fill();
    }

    stepHazePile(dt, footerRect);
  }

  // ---------- Main animation loop ----------
  function stepAndRender(nowMs) {
    if (activeMode === 'none') return;

    if (desiredMode() !== activeMode) {
      syncMode();
      return;
    }

    if (reduced() || document.hidden) {
      if (fxCtx) fxCtx.clearRect(0, 0, vw, vh);
      if (pileCtx) pileCtx.clearRect(0, 0, pileW, PILE_CANVAS_H);
      stepAndRender._last = nowMs;
      rafId = requestAnimationFrame(stepAndRender);
      return;
    }

    const t = nowMs * 0.001;
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - (stepAndRender._last || nowMs)) * 0.001));
    stepAndRender._last = nowMs;

    if (activeMode === 'rain') stepRain(dt, t, nowMs);
    else if (activeMode === 'haze') stepHaze(dt, t, nowMs);

    rafId = requestAnimationFrame(stepAndRender);
  }

  function setup(mode) {
    if (activeMode !== 'none' || mode === 'none') return;
    activeMode = mode;

    fxCanvas = document.createElement('canvas');
    fxCanvas.className = 'pgc-weather-canvas';
    fxCanvas.setAttribute('aria-hidden', 'true');
    fxCanvas.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:45;';
    document.body.appendChild(fxCanvas);
    fxCtx = fxCanvas.getContext('2d');

    footerEl = document.querySelector('footer');
    if (footerEl) {
      if (getComputedStyle(footerEl).position === 'static') {
        footerEl.style.position = 'relative';
      }
      pileCanvas = document.createElement('canvas');
      pileCanvas.className = 'pgc-weather-pile';
      pileCanvas.setAttribute('aria-hidden', 'true');
      pileCanvas.style.cssText =
        `position:absolute;left:0;bottom:calc(100% - 1px);width:100%;height:${PILE_CANVAS_H}px;pointer-events:none;z-index:3;`;
      footerEl.appendChild(pileCanvas);
      pileCtx = pileCanvas.getContext('2d');
    }

    drops = [];
    waterHeights = new Float32Array(0);
    waterVel = new Float32Array(0);
    splashDrops = [];
    splashRings = [];
    hoverSplashCooldown = 0;

    hazeWisps = [];
    fallingBalls = [];
    collectedBalls = [];
    hazeDust = [];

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

    stepAndRender._last = performance.now();
    rafId = requestAnimationFrame(stepAndRender);
  }

  function teardown() {
    if (activeMode === 'none') return;
    activeMode = 'none';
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

    if (fxCanvas && fxCanvas.parentNode) fxCanvas.parentNode.removeChild(fxCanvas);
    if (pileCanvas && pileCanvas.parentNode) pileCanvas.parentNode.removeChild(pileCanvas);
    fxCanvas = null;
    fxCtx = null;
    pileCanvas = null;
    pileCtx = null;

    drops = [];
    waterHeights = new Float32Array(0);
    waterVel = new Float32Array(0);
    splashDrops = [];
    splashRings = [];
    hazeWisps = [];
    fallingBalls = [];
    collectedBalls = [];
    hazeDust = [];
  }

  function handlePrefsChange() {
    syncMode();
    if (!isHolidayOrSpecial() && !isWeatherOff()) {
      detectClientWeather(false);
    }
  }

  function init() {
    window.__pgcWeather = {
      getCondition: () => getManualOverride() || detectedCondition,
      getOverride: () => getManualOverride(),
      sync: syncMode,
      refresh: (force) => detectClientWeather(Boolean(force))
    };

    handlePrefsChange();
    window.addEventListener('pgc:prefs', handlePrefsChange);
    window.addEventListener('pgc:weather-override', syncMode);
    window.addEventListener('storage', handlePrefsChange);
    setInterval(() => {
      syncMode();
      detectClientWeather(false);
    }, 30000);
    setInterval(() => detectClientWeather(true), REFRESH_INTERVAL_MS);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
