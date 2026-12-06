// Full-screen "liquid glass" player for direct video files (MP4 / WebM).
// The glass is drawn on the viewer's own device with WebGL2. If the video host
// does not allow cross-origin reads (CORS), it falls back to CSS frosted glass.

const ICON = {
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  pip: '<rect x="3" y="4" width="18" height="14" rx="2.5"/><rect x="12" y="11" width="7" height="5" rx="1" fill="currentColor"/><path d="M6.5 7.5l3.5 3.5M10 8v3H7"/>',
  cast: '<path d="M6 17H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-1"/><path d="M12 15l5 6H7z" fill="currentColor"/>',
  volume: '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>',
  muted: '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 9l5 6M21 9l-5 6"/>',
  back: '<path d="M5.5 8A8 8 0 1 0 12 4.5H9"/><path d="M11.5 1.8L8.5 4.5l3 2.7"/><text x="12" y="15.7">10</text>',
  fwd: '<path d="M18.5 8A8 8 0 1 1 12 4.5h3"/><path d="M12.5 1.8l3 2.7-3 2.7"/><text x="12" y="15.7">10</text>',
  play: '<path d="M7 4.5v15l13-7.500z" fill="currentColor"/>',
  pause: '<rect x="6" y="4" width="4.200" height="16" rx="1.200" fill="currentColor"/><rect x="13.800" y="4" width="4.200" height="16" rx="1.200" fill="currentColor"/>',
  speed: '<circle cx="12" cy="12" r="9"/><path d="M12 12l4-4"/><path d="M7 12h.01M8.500 8.500h.01M12 7h.01M17 12h.01"/>',
  wave: '<path d="M4 10v4M8 7v10M12 3v18M16 8v8M20 10v4"/>'
};
const svg = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;

const MAX_PANES = 9;
const VERT = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }`;
const FRAG = `#version 300 es
precision highp float;
uniform sampler2D video;
uniform vec2 canvasSize;
uniform vec4 videoRect;               // x, y, width, height (pixels, top-left origin)
uniform vec4 panes[${MAX_PANES}];     // centre x, centre y, half width, half height
uniform int paneCount;
uniform float dpr;
out vec4 outColor;

float sdf(vec2 p, vec2 half_, float r){
  vec2 q = abs(p) - half_ + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
vec3 sampleVideo(vec2 px, float lod){
  vec2 uv = (px - videoRect.xy) / videoRect.zw;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return vec3(0.0);
  return textureLod(video, uv, lod).rgb;
}
vec3 frosted(vec2 px){
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 16; i++){
    float a = float(i) * 2.39996;
    float r = sqrt((float(i) + 0.5) / 16.0) * 9.0 * dpr;
    sum += sampleVideo(px + vec2(cos(a), sin(a)) * r, 1.6);
  }
  return sum / 16.0;
}
void main(){
  vec2 px = vec2(gl_FragCoord.x, canvasSize.y - gl_FragCoord.y);
  for (int i = 0; i < ${MAX_PANES}; i++){
    if (i >= paneCount) break;
    vec2 c = panes[i].xy, h = panes[i].zw;
    vec2 p = px - c;
    float radius = min(h.x, h.y);
    float d = sdf(p, h, radius);
    if (d > 0.5) continue;
    vec2 n = normalize(vec2(
      sdf(p + vec2(1.0, 0.0), h, radius) - sdf(p - vec2(1.0, 0.0), h, radius),
      sdf(p + vec2(0.0, 1.0), h, radius) - sdf(p - vec2(0.0, 1.0), h, radius)) + 1e-5);
    float bevel = min(radius, 24.0 * dpr);
    float edge = 1.0 - clamp(-d / bevel, 0.0, 1.0);   // 1 at the rim, 0 inside
    float bend = edge * edge * edge;
    vec2 off = -n * bend * bevel * 1.5;               // lens: pull pixels from further in
    vec3 col = frosted(px + off);
    // slight colour fringing on the curved edge
    col.r = mix(col.r, sampleVideo(px + off * 1.14, 1.0).r, bend);
    col.b = mix(col.b, sampleVideo(px + off * 0.86, 1.0).b, bend);
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(vec3(lum), col, 1.35);
    col = mix(col, vec3(0.62, 0.78, 0.86), 0.10);      // faint club-blue tint
    col *= 0.93;
    float rim = smoothstep(2.2 * dpr, 0.0, -d);
    float light = abs(dot(n, normalize(vec2(-0.6, -0.8))));
    col += rim * (0.10 + 0.45 * pow(light, 3.0));
    float alpha = clamp(0.5 - d, 0.0, 1.0);
    outColor = vec4(col * alpha, alpha);
    return;
  }
  outColor = vec4(0.0);
}`;

function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: false });
  if (!gl) return null;
  const shader = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  let program;
  try {
    program = gl.createProgram();
    gl.attachShader(program, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  } catch (err) {
    console.warn('Glass shader unavailable:', err);
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const u = (n) => gl.getUniformLocation(program, n);
  const loc_ = { size: u('canvasSize'), rect: u('videoRect'), panes: u('panes'), count: u('paneCount'), dpr: u('dpr') };

  return {
    draw(video, stage, paneEls) {
      if (video.readyState < 2 || !video.videoWidth) return true;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);   // capped to save battery
      const box = stage.getBoundingClientRect();
      const w = Math.round(box.width * dpr), h = Math.round(box.height * dpr);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h);
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
      } catch (err) {
        return false;   // cross-origin video without CORS
      }
      gl.generateMipmap(gl.TEXTURE_2D);
      const scale = Math.min(w / video.videoWidth, h / video.videoHeight);
      const vw = video.videoWidth * scale, vh = video.videoHeight * scale;
      const data = new Float32Array(MAX_PANES * 4);
      let n = 0;
      for (const el of paneEls) {
        if (el.hidden || !el.offsetParent || n >= MAX_PANES) continue;
        const r = el.getBoundingClientRect();
        data.set([(r.left - box.left + r.width / 2) * dpr, (r.top - box.top + r.height / 2) * dpr,
                  r.width / 2 * dpr, r.height / 2 * dpr], n * 4);
        n++;
      }
      gl.uniform2f(loc_.size, w, h);
      gl.uniform4f(loc_.rect, (w - vw) / 2, (h - vh) / 2, vw, vh);
      gl.uniform4fv(loc_.panes, data);
      gl.uniform1i(loc_.count, n);
      gl.uniform1f(loc_.dpr, dpr);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return true;
    },
    destroy() { gl.getExtension('WEBGL_lose_context')?.loseContext(); }
  };
}

const clock = (s) => {
  if (!isFinite(s)) return '0:00';
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

export function openGlassPlayer({ url, title, description = '', startAt = 0, rate = 1, sources = [], onClose }) {
  const previousFocus = document.activeElement;
  const root = document.createElement('div');
  root.className = 'gp';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Video player');
  const btn = (act, icon, label, cls = '') => `<button type="button" class="${cls}" data-act="${act}" aria-label="${label}">${svg(icon)}</button>`;
  root.innerHTML = `
    <video class="gp-video" playsinline preload="auto"></video>
    <canvas class="gp-canvas" aria-hidden="true"></canvas>
    <div class="gp-ui">
      <div class="gp-glass gp-close">${btn('close', 'close', 'Close player')}</div>
      <div class="gp-glass gp-top-left">${btn('pip', 'pip', 'Picture in picture')}${btn('cast', 'cast', 'AirPlay or cast')}</div>
      <div class="gp-glass gp-volume">
        <input type="range" class="gp-range gp-vol" min="0" max="1" step="0.01" aria-label="Volume">
        ${btn('mute', 'volume', 'Mute')}
      </div>
      <div class="gp-glass gp-skip gp-skip-back">${btn('back', 'back', 'Back 10 seconds')}</div>
      <div class="gp-glass gp-main">${btn('toggle', 'play', 'Play')}</div>
      <div class="gp-glass gp-skip gp-skip-fwd">${btn('fwd', 'fwd', 'Forward 10 seconds')}</div>
      <button type="button" class="gp-title" data-act="info"><span></span> ›</button>
      <div class="gp-glass gp-tools">${btn('speed', 'speed', 'Playback speed')}${btn('sound', 'wave', 'Sound options')}</div>
      <div class="gp-glass gp-bar">
        <span class="gp-now">0:00</span>
        <input type="range" class="gp-range gp-seek" min="0" max="1000" step="1" value="0" aria-label="Seek">
        <span class="gp-left">-0:00</span>
      </div>
      <div class="gp-glass gp-menu" hidden></div>
    </div>
    <p class="gp-error" hidden>This video could not be played. Check that the link goes straight to an MP4 or WebM file.</p>`;
  document.body.appendChild(root);
  const oldOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';

  const $ = (s) => root.querySelector(s);
  const video = $('.gp-video'), canvas = $('.gp-canvas'), menu = $('.gp-menu');
  const seek = $('.gp-seek'), vol = $('.gp-vol');
  $('.gp-title span').textContent = title;

  let renderer = null, frame = 0, hideTimer = 0, closed = false, seeking = false, triedPlain = false;

  function useCssGlass() {
    renderer?.destroy();
    renderer = null;
    canvas.hidden = true;
    root.classList.remove('gp-webgl');
  }

  // Try CORS first so WebGL can read the frames; retry without it if refused.
  video.crossOrigin = 'anonymous';
  video.src = url;
  renderer = createRenderer(canvas);
  if (renderer) root.classList.add('gp-webgl'); else canvas.hidden = true;
  canvas.addEventListener('webglcontextlost', () => { if (!closed) useCssGlass(); });

  video.addEventListener('error', () => {
    if (closed) return;
    if (!triedPlain) {
      triedPlain = true;
      useCssGlass();
      video.removeAttribute('crossorigin');
      video.src = url;
      video.play().catch(() => {});
    } else {
      $('.gp-error').hidden = false;
    }
  });
  video.addEventListener('loadedmetadata', () => {
    if (startAt > 0 && startAt < video.duration) video.currentTime = startAt;
    startAt = 0;
    sync();
  });
  video.playbackRate = rate || 1;
  let currentUrl = url;
  function switchQuality(next) {
    if (next === currentUrl) return;
    const t = video.currentTime, playing = !video.paused, r = video.playbackRate;
    currentUrl = next;
    video.src = next;
    video.addEventListener('loadedmetadata', () => {
      if (t > 0 && t < video.duration) video.currentTime = t;
      video.playbackRate = r;
      if (playing) video.play().catch(() => {});
    }, { once: true });
  }

  function loop() {
    if (closed) return;
    if (renderer && !root.classList.contains('gp-idle') && !document.hidden) {
      const panes = root.querySelectorAll('.gp-glass');
      if (!renderer.draw(video, root, panes)) useCssGlass();
    }
    frame = requestAnimationFrame(loop);
  }
  loop();

  function setIcon(act, icon, label) {
    const b = root.querySelector(`[data-act="${act}"]`);
    if (b.dataset.icon === icon) return;
    b.dataset.icon = icon;
    b.innerHTML = svg(icon);
    b.setAttribute('aria-label', label);
  }
  const paint = (input, ratio) => input.style.setProperty('--fill', `${ratio * 100}%`);
  function sync() {
    setIcon('toggle', video.paused ? 'play' : 'pause', video.paused ? 'Play' : 'Pause');
    const silent = video.muted || video.volume === 0;
    setIcon('mute', silent ? 'muted' : 'volume', silent ? 'Unmute' : 'Mute');
    vol.value = silent ? 0 : video.volume;
    paint(vol, Number(vol.value));
    const dur = video.duration || 0;
    if (!seeking) seek.value = dur ? Math.round(video.currentTime / dur * 1000) : 0;
    paint(seek, seek.value / 1000);
    $('.gp-now').textContent = clock(video.currentTime);
    $('.gp-left').textContent = '-' + clock(dur - video.currentTime);
  }
  ['play', 'pause', 'timeupdate', 'volumechange', 'durationchange', 'ended'].forEach((e) => video.addEventListener(e, sync));

  function wake() {
    root.classList.remove('gp-idle');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (!video.paused && menu.hidden && !seeking) root.classList.add('gp-idle');
    }, 3200);
  }
  video.addEventListener('play', wake);
  video.addEventListener('pause', wake);
  root.addEventListener('pointermove', wake);

  function showMenu(kind, items) {
    if (!menu.hidden && menu.dataset.kind === kind) { menu.hidden = true; return; }
    menu.dataset.kind = kind;
    menu.replaceChildren(...items);
    menu.hidden = false;
  }
  const menuButton = (label, active, run) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = (active ? '✓ ' : '') + label;
    b.addEventListener('click', (e) => { e.stopPropagation(); run(); menu.hidden = true; wake(); });
    return b;
  };

  const toggle = () => { if (video.paused) video.play().catch(() => {}); else video.pause(); };
  const jump = (s) => { video.currentTime = Math.min(Math.max(video.currentTime + s, 0), video.duration || 0); };

  const actions = {
    close,
    toggle,
    back: () => jump(-10),
    fwd: () => jump(10),
    mute: () => {
      if (video.muted || video.volume === 0) { video.muted = false; if (!video.volume) video.volume = 0.5; }
      else video.muted = true;
    },
    pip: () => {
      if (document.pictureInPictureElement) document.exitPictureInPicture();
      else video.requestPictureInPicture().catch(() => {});
    },
    cast: () => {
      if (video.webkitShowPlaybackTargetPicker) video.webkitShowPlaybackTargetPicker();
      else video.remote?.prompt().catch(() => {});
    },
    speed: () => showMenu('speed', [0.5, 0.75, 1, 1.25, 1.5, 2].map((r) =>
      menuButton(r === 1 ? 'Normal' : `${r}×`, video.playbackRate === r, () => { video.playbackRate = r; }))),
    sound: () => showMenu('sound', [
      menuButton('Mute', video.muted, () => { video.muted = !video.muted; }),
      menuButton('Loop video', video.loop, () => { video.loop = !video.loop; }),
      ...(sources.length > 1 ? sources.map((s) => menuButton(`Quality: ${s.label}`, s.url === currentUrl, () => switchQuality(s.url))) : [])
    ]),
    info: () => {
      const p = document.createElement('p');
      p.textContent = description || 'No description.';
      showMenu('info', [p]);
    }
  };
  if (!document.pictureInPictureEnabled) root.querySelector('[data-act="pip"]').hidden = true;
  if (!video.webkitShowPlaybackTargetPicker && !video.remote) root.querySelector('[data-act="cast"]').hidden = true;
  const topLeft = $('.gp-top-left');
  if (![...topLeft.children].some((b) => !b.hidden)) topLeft.hidden = true;

  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b) { actions[b.dataset.act](); if (!closed) wake(); return; }
    if (e.target === video || e.target === canvas || e.target.classList.contains('gp-ui')) {
      if (!menu.hidden) menu.hidden = true;
      else if (root.classList.contains('gp-idle')) wake();
      else if (!video.paused) root.classList.add('gp-idle');
    }
  });
  seek.addEventListener('input', () => {
    seeking = true;
    if (video.duration) video.currentTime = seek.value / 1000 * video.duration;
    paint(seek, seek.value / 1000);
    wake();
  });
  seek.addEventListener('change', () => { seeking = false; });
  vol.addEventListener('input', () => { video.volume = Number(vol.value); video.muted = Number(vol.value) === 0; wake(); });

  function onKey(e) {
    wake();
    if (e.key === 'Tab') {                       // keep keyboard focus inside the player
      const items = [...root.querySelectorAll('button, input')].filter((el) => el.offsetParent);
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      return;
    }
    const onControl = e.target.closest?.('button, input');
    if (e.key === 'Escape' || e.key === 'f') close();
    else if (e.key === 'k' || (e.key === ' ' && !onControl)) toggle();
    else if (e.key === 'ArrowLeft' && !onControl) jump(-10);
    else if (e.key === 'ArrowRight' && !onControl) jump(10);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
  document.addEventListener('keydown', onKey, true);

  // Real full screen where supported. iPhone Safari keeps our fixed full-window layout.
  let wasFullscreen = false;
  const onFsChange = () => {
    if (document.fullscreenElement === root) wasFullscreen = true;
    else if (wasFullscreen) close();
  };
  document.addEventListener('fullscreenchange', onFsChange);
  root.requestFullscreen?.().then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});

  function close() {
    if (closed) return;
    closed = true;
    const time = video.currentTime;
    cancelAnimationFrame(frame);
    clearTimeout(hideTimer);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('fullscreenchange', onFsChange);
    if (document.pictureInPictureElement === video) document.exitPictureInPicture().catch(() => {});
    video.pause();
    video.removeAttribute('src');
    video.load();
    renderer?.destroy();
    if (document.fullscreenElement === root) document.exitFullscreen().catch(() => {});
    root.remove();
    document.body.style.overflow = oldOverflow;
    previousFocus?.focus?.();
    onClose?.(time);
  }

  video.play().catch(() => {});
  wake();
  $('[data-act="toggle"]').focus({ preventScroll: true });
  return { close };
}
