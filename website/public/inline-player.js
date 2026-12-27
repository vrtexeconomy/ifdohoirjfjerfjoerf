// YouTube-style player for direct video files (MP4 / WebM) on the watch page.
// Controls sit ON the video: play, seek bar, volume, time, settings (speed / quality / loop),
// picture-in-picture and full screen. The full screen button opens the liquid-glass player.

const ICON = {
  play: '<path d="M7 4.5v15l13-7.5z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6" y="4" width="4.2" height="16" rx="1.2" fill="currentColor" stroke="none"/><rect x="13.8" y="4" width="4.2" height="16" rx="1.2" fill="currentColor" stroke="none"/>',
  replay: '<path d="M4 4v6h6"/><path d="M5.5 15a8 8 0 1 0 1.2-8.2L4 10"/>',
  volume: '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>',
  low: '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 9a4 4 0 0 1 0 6"/>',
  muted: '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 9l5 6M21 9l-5 6"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  pip: '<rect x="3" y="4" width="18" height="14" rx="2.5"/><rect x="12" y="11" width="7" height="5" rx="1" fill="currentColor"/>',
  full: '<path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  back: '<path d="M15 6l-6 6 6 6"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  speed: '<circle cx="12" cy="12" r="9"/><path d="M12 12l4-4"/>',
  quality: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M8 10v4M8 12h3M11 10v4M15.5 10h1a1.5 1.5 0 0 1 0 4h-1z"/>',
  loop: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>',
  skip: '<path d="M5.5 8A8 8 0 1 0 12 4.5H9"/><path d="M11.5 1.8L8.5 4.5l3 2.7"/>'
};
const svg = (n, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${ICON[n]}</svg>`;

const clock = (s) => {
  if (!isFinite(s)) return '0:00';
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

export function createInlinePlayer({ url, sources = [], title = 'Video', onFullscreen }) {
  // sources: [{ label, url }] extra qualities. The original link is always first.
  const all = [{ label: 'Original', url }, ...sources.filter((s) => s && s.url && s.url !== url)];
  let current = 0, auto = all.length > 1;

  const root = document.createElement('div');
  root.className = 'ip';
  root.tabIndex = 0;
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', `${title} video player`);
  root.innerHTML = `
    <video class="ip-video" playsinline preload="metadata"></video>
    <div class="ip-spinner" hidden></div>
    <button type="button" class="ip-big" data-act="toggle" aria-label="Play">${svg('play')}</button>
    <div class="ip-flash" aria-hidden="true"></div>
    <div class="ip-ui">
      <div class="ip-seekbox">
        <div class="ip-track"><div class="ip-buffer"></div><div class="ip-fill"></div><div class="ip-knob"></div></div>
        <input type="range" class="ip-seek" min="0" max="1000" step="1" value="0" aria-label="Seek">
        <span class="ip-tip" hidden>0:00</span>
      </div>
      <div class="ip-row">
        <button type="button" data-act="toggle" aria-label="Play">${svg('play')}</button>
        <div class="ip-vol">
          <button type="button" data-act="mute" aria-label="Mute">${svg('volume')}</button>
          <input type="range" class="ip-volume" min="0" max="1" step="0.02" value="1" aria-label="Volume">
        </div>
        <span class="ip-time"><span class="ip-now">0:00</span> / <span class="ip-dur">0:00</span></span>
        <span class="ip-spacer"></span>
        <button type="button" data-act="settings" aria-label="Settings" aria-haspopup="true" aria-expanded="false">${svg('gear')}</button>
        <button type="button" data-act="pip" aria-label="Picture in picture">${svg('pip')}</button>
        <button type="button" data-act="full" aria-label="Full screen">${svg('full')}</button>
      </div>
    </div>
    <div class="ip-menu" hidden role="menu"></div>`;

  const $ = (s) => root.querySelector(s);
  const video = $('.ip-video'), seek = $('.ip-seek'), volume = $('.ip-volume');
  const menu = $('.ip-menu'), spinner = $('.ip-spinner'), tip = $('.ip-tip');
  video.src = url;
  video.disableRemotePlayback = true;      // hides the browser's own cast overlay
  video.setAttribute('aria-label', title);

  // ---------- state sync ----------
  function sync() {
    const ended = video.ended;
    const icon = ended ? 'replay' : video.paused ? 'play' : 'pause';
    const label = ended ? 'Replay' : video.paused ? 'Play' : 'Pause';
    root.querySelectorAll('[data-act="toggle"]').forEach((b) => {
      if (b.dataset.icon !== icon) { b.dataset.icon = icon; b.innerHTML = svg(icon); }
      b.setAttribute('aria-label', label);
    });
    root.classList.toggle('is-paused', video.paused);
    const silent = video.muted || video.volume === 0;
    const m = $('[data-act="mute"]');
    const vi = silent ? 'muted' : video.volume < 0.5 ? 'low' : 'volume';
    if (m.dataset.icon !== vi) { m.dataset.icon = vi; m.innerHTML = svg(vi); }
    m.setAttribute('aria-label', silent ? 'Unmute' : 'Mute');
    volume.value = silent ? 0 : video.volume;
    volume.style.setProperty('--fill', `${volume.value * 100}%`);
    const dur = video.duration || 0;
    const ratio = dur ? video.currentTime / dur : 0;
    if (!scrubbing) seek.value = Math.round(ratio * 1000);
    root.style.setProperty('--played', `${(scrubbing ? seek.value / 1000 : ratio) * 100}%`);
    $('.ip-now').textContent = clock(video.currentTime);
    $('.ip-dur').textContent = clock(dur);
    let buffered = 0;
    for (let i = 0; i < video.buffered.length; i++) if (video.buffered.start(i) <= video.currentTime + 0.5) buffered = Math.max(buffered, video.buffered.end(i));
    root.style.setProperty('--buffered', `${dur ? buffered / dur * 100 : 0}%`);
  }
  let scrubbing = false;
  ['play', 'pause', 'timeupdate', 'volumechange', 'durationchange', 'loadedmetadata', 'progress', 'ended', 'seeked'].forEach((e) => video.addEventListener(e, sync));
  video.addEventListener('waiting', () => { spinner.hidden = false; });
  ['playing', 'canplay', 'seeked', 'error'].forEach((e) => video.addEventListener(e, () => { spinner.hidden = true; }));
  video.addEventListener('play', () => { root.classList.add('started'); wake(); });
  video.addEventListener('pause', wake);
  video.addEventListener('error', () => {
    if (!root.querySelector('.ip-error')) {
      const p = document.createElement('p');
      p.className = 'ip-error';
      p.textContent = 'This video could not be played. Check that the link goes straight to an MP4 or WebM file.';
      root.append(p);
    }
  });

  // ---------- auto-hide ----------
  let hideTimer = 0;
  function wake() {
    root.classList.remove('ip-idle');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (!video.paused && menu.hidden && !scrubbing) root.classList.add('ip-idle');
    }, 2600);
  }
  root.addEventListener('pointermove', wake);
  root.addEventListener('pointerleave', () => { if (!video.paused && menu.hidden) root.classList.add('ip-idle'); });

  // ---------- actions ----------
  const toggle = () => {
    if (video.ended) video.currentTime = 0;
    if (video.paused) video.play().catch(() => {}); else video.pause();
  };
  const jump = (s) => { video.currentTime = Math.min(Math.max(video.currentTime + s, 0), video.duration || 0); };
  function flash(kind) {
    const f = $('.ip-flash');
    f.innerHTML = kind === 'back' ? `${svg('skip')}<span>10</span>` : kind === 'fwd' ? `${svg('skip')}<span>10</span>` : svg(kind);
    f.dataset.kind = kind;
    f.classList.remove('go');
    void f.offsetWidth;
    f.classList.add('go');
  }
  function setSource(i) {
    const t = video.currentTime, wasPlaying = !video.paused, rate = video.playbackRate;
    current = i; auto = false;
    video.src = all[i].url;
    video.addEventListener('loadedmetadata', () => {
      if (t > 0 && t < video.duration) video.currentTime = t;
      video.playbackRate = rate;
      if (wasPlaying) video.play().catch(() => {});
    }, { once: true });
    spinner.hidden = false;
  }
  const qualityName = () => {
    const h = video.videoHeight;
    const own = all[current].label === 'Original' ? (h ? `${h}p` : 'Original') : all[current].label;
    return all.length > 1 && auto ? `Auto (${own})` : own;
  };

  const actions = {
    toggle,
    mute: () => {
      if (video.muted || video.volume === 0) { video.muted = false; if (!video.volume) video.volume = 0.6; }
      else video.muted = true;
    },
    pip: () => {
      if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
      else video.requestPictureInPicture?.().catch(() => {});
    },
    full: () => onFullscreen?.({ currentTime: video.currentTime, playbackRate: video.playbackRate, url: all[current].url, sources: all, pause: () => video.pause() }),
    settings: () => (menu.hidden ? openMenu('main') : closeMenu())
  };
  if (!document.pictureInPictureEnabled) $('[data-act="pip"]').hidden = true;

  // ---------- settings menu (main -> speed / quality) ----------
  function row(iconName, label, value, go) {
    const b = document.createElement('button');
    b.type = 'button'; b.setAttribute('role', 'menuitem');
    b.innerHTML = `${svg(iconName)}<span class="ip-m-label"></span><span class="ip-m-value"></span>${svg('chevron')}`;
    b.querySelector('.ip-m-label').textContent = label;
    b.querySelector('.ip-m-value').textContent = value;
    b.addEventListener('click', (e) => { e.stopPropagation(); go(); });
    return b;
  }
  function head(label) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'ip-m-head';
    b.innerHTML = `${svg('back')}<span></span>`;
    b.querySelector('span').textContent = label;
    b.addEventListener('click', (e) => { e.stopPropagation(); openMenu('main'); });
    return b;
  }
  function choice(label, on, run) {
    const b = document.createElement('button');
    b.type = 'button'; b.setAttribute('role', 'menuitemradio'); b.setAttribute('aria-checked', String(on));
    b.className = 'ip-m-choice' + (on ? ' on' : '');
    b.innerHTML = `<span class="ip-m-tick">${on ? svg('check') : ''}</span><span></span>`;
    b.querySelector('span:last-child').textContent = label;
    b.addEventListener('click', (e) => { e.stopPropagation(); run(); closeMenu(); });
    return b;
  }
  function openMenu(panel) {
    const items = [];
    if (panel === 'main') {
      const loop = document.createElement('button');
      loop.type = 'button'; loop.setAttribute('role', 'menuitemcheckbox'); loop.setAttribute('aria-checked', String(video.loop));
      loop.innerHTML = `${svg('loop')}<span class="ip-m-label">Loop video</span><span class="ip-switch${video.loop ? ' on' : ''}"></span>`;
      loop.addEventListener('click', (e) => { e.stopPropagation(); video.loop = !video.loop; openMenu('main'); });
      items.push(
        row('speed', 'Playback speed', video.playbackRate === 1 ? 'Normal' : `${video.playbackRate}×`, () => openMenu('speed')),
        row('quality', 'Quality', qualityName(), () => openMenu('quality')),
        loop);
    } else if (panel === 'speed') {
      items.push(head('Playback speed'), ...SPEEDS.map((r) => choice(r === 1 ? 'Normal' : `${r}×`, video.playbackRate === r, () => { video.playbackRate = r; })));
    } else {
      items.push(head('Quality'));
      if (all.length > 1) items.push(choice('Auto', auto, () => { auto = true; if (current !== 0) setSource(0); auto = true; }));
      all.forEach((s, i) => items.push(choice(s.label === 'Original' && video.videoHeight ? `${video.videoHeight}p (original)` : s.label, !auto && current === i, () => { if (i !== current) setSource(i); else auto = false; })));
      if (all.length === 1) {
        const note = document.createElement('p');
        note.className = 'ip-m-note';
        note.textContent = 'Only one quality was uploaded for this video.';
        items.push(note);
      }
    }
    menu.replaceChildren(...items);
    menu.hidden = false;
    root.classList.add('menu-open');
    $('[data-act="settings"]').setAttribute('aria-expanded', 'true');
    clearTimeout(hideTimer);
  }
  function closeMenu() {
    menu.hidden = true;
    root.classList.remove('menu-open');
    $('[data-act="settings"]').setAttribute('aria-expanded', 'false');
    wake();
  }

  // ---------- pointer / click handling ----------
  let lastTap = 0, lastTapX = 0, tapTimer = 0;
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b && root.contains(b)) { actions[b.dataset.act]?.(); wake(); return; }
    if (e.target.closest('.ip-menu, .ip-seekbox, .ip-row')) return;
    if (!menu.hidden) { closeMenu(); return; }
    // video surface: double tap on the sides skips 10s, single tap toggles play
    const rect = root.getBoundingClientRect();
    const x = e.clientX - rect.left, now = Date.now();
    if (now - lastTap < 300 && Math.abs(x - lastTapX) < 80 && (x < rect.width / 3 || x > rect.width * 2 / 3)) {
      clearTimeout(tapTimer);
      if (x < rect.width / 3) { jump(-10); flash('back'); } else { jump(10); flash('fwd'); }
      lastTap = 0;
      return;
    }
    lastTap = now; lastTapX = x;
    clearTimeout(tapTimer);
    tapTimer = setTimeout(() => {
      if (root.classList.contains('ip-idle')) { wake(); return; }
      toggle(); flash(video.paused ? 'pause' : 'play'); wake();
    }, 220);
  });
  root.addEventListener('dblclick', (e) => {          // double click in the middle = full screen
    const rect = root.getBoundingClientRect(), x = e.clientX - rect.left;
    if (x >= rect.width / 3 && x <= rect.width * 2 / 3 && !e.target.closest('.ip-ui, .ip-menu')) { clearTimeout(tapTimer); actions.full(); }
  });

  seek.addEventListener('input', () => {
    scrubbing = true;
    if (video.duration) video.currentTime = seek.value / 1000 * video.duration;
    sync(); wake();
  });
  seek.addEventListener('change', () => { scrubbing = false; sync(); });
  seek.addEventListener('pointermove', (e) => {
    const r = seek.getBoundingClientRect();
    const ratio = Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1);
    tip.hidden = !video.duration;
    tip.textContent = clock(ratio * (video.duration || 0));
    tip.style.left = `${ratio * 100}%`;
  });
  seek.addEventListener('pointerleave', () => { tip.hidden = true; });
  volume.addEventListener('input', () => { video.volume = Number(volume.value); video.muted = Number(volume.value) === 0; });

  root.addEventListener('keydown', (e) => {
    if (e.target.matches?.('input[type="range"]') && /Arrow/.test(e.key)) return;
    const k = e.key;
    if (k === ' ' || k === 'k') { if (e.target.closest?.('button')) return; toggle(); flash(video.paused ? 'pause' : 'play'); }
    else if (k === 'ArrowLeft') { jump(-5); flash('back'); }
    else if (k === 'ArrowRight') { jump(5); flash('fwd'); }
    else if (k === 'ArrowUp') { video.volume = Math.min(1, video.volume + 0.1); video.muted = false; }
    else if (k === 'ArrowDown') { video.volume = Math.max(0, video.volume - 0.1); }
    else if (k === 'm') actions.mute();
    else if (k === 'f') actions.full();
    else if (k === 'Escape' && !menu.hidden) closeMenu();
    else return;
    e.preventDefault();
    wake();
  });
  document.addEventListener('pointerdown', onOutside, true);
  function onOutside(e) { if (!menu.hidden && !root.contains(e.target)) closeMenu(); }

  sync();
  return {
    el: root,
    video,
    destroy() { clearTimeout(hideTimer); clearTimeout(tapTimer); document.removeEventListener('pointerdown', onOutside, true); video.pause(); }
  };
}
