// Posts, Shorts and Videos for the member dashboard.
// Everything typed by users is inserted with textContent, never innerHTML.
import { collection, addDoc, deleteDoc, doc, onSnapshot, query, orderBy, updateDoc,
         serverTimestamp, arrayUnion, arrayRemove, getDoc }
  from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
import { openGlassPlayer } from "./glass-player.js";
import { createGlassNav } from "./glass-nav.js";
import { createInlinePlayer } from "./inline-player.js";

const LOGO = 'https://cdn.phototourl.com/anon/2026-11-17-5f32addc-00d9-4b3c-b6c1-8a2fc1aecbc0.png';
const CLUB_NAME = 'Pearl Gavel Club';

const ICONS = {
  up: '<path d="M7 10v11H3V10zM7 10l5-8a2.5 2.5 0 0 1 2.5 3L13.500 9H19a2 2 0 0 1 2 2.300l-1.400 8A2 2 0 0 1 17.600 21H7"/>',
  down: '<path d="M17 14V3h4v11zM17 14l-5 8a2.5 2.5 0 0 1-2.5-3l1-4H5a2 2 0 0 1-2-2.300l1.400-8A2 2 0 0 1 6.400 3H17"/>',
  comment: '<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6"/>',
  posts: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  shorts: '<rect x="6" y="2" width="12" height="20" rx="4"/><path d="M10 9l5 3-5 3z" fill="currentColor"/>',
  videos: '<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M10 9l5 3-5 3z" fill="currentColor"/>',
  chevronUp: '<path d="M6 15l6-6 6 6"/>',
  chevronDown: '<path d="M6 9l6 6 6-6"/>',
  expand: '<path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/>',
  sound: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9a4 4 0 0 1 0 6"/>',
  silent: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9l5 6M21 9l-5 6"/>'
};
const icon = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'on') for (const [ev, fn] of Object.entries(value)) el.addEventListener(ev, fn);
    else if (key === 'html') el.innerHTML = value;           // trusted icon markup only
    else if (key in el) el[key] = value;
    else el.setAttribute(key, value);
  }
  el.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

function safeUrl(value) {
  try {
    const u = new URL(String(value || '').trim());
    return u.protocol === 'https:' ? u.href : '';
  } catch { return ''; }
}

export function youtubeId(value) {
  const href = safeUrl(value);
  if (!href) return '';
  const u = new URL(href);
  const host = u.hostname.replace(/^(www\.|m\.)/, '');
  let id = '';
  if (host === 'youtu.be') id = u.pathname.split('/')[1];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = u.pathname === '/watch' ? u.searchParams.get('v')
       : (u.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/) || [])[1];
  }
  return /^[\w-]{11}$/.test(id || '') ? id : '';
}

function youtubeFrame(id, title, autoplay) {
  const params = new URLSearchParams({ playsinline: '1', rel: '0' });
  if (autoplay) { params.set('autoplay', '1'); params.set('mute', '1'); }
  return h('iframe', {
    src: `https://www.youtube.com/embed/${id}?${params}`,
    title,
    allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen',
    allowFullscreen: true,
    referrerPolicy: 'strict-origin-when-cross-origin'
  });
}

function ago(ts) {
  const date = ts?.toDate ? ts.toDate() : ts ? new Date(ts) : null;
  if (!date || isNaN(date)) return 'Just now';
  const secs = (Date.now() - date.getTime()) / 1000;
  for (const [size, name] of [[31536000, 'year'], [2592000, 'month'], [604800, 'week'], [86400, 'day'], [3600, 'hour'], [60, 'minute']]) {
    const n = Math.floor(secs / size);
    if (n >= 1) return `${n} ${name}${n > 1 ? 's' : ''} ago`;
  }
  return 'Just now';
}

function explain(err) {
  const code = err?.code || 'unknown';
  if (code === 'permission-denied') return 'Firestore blocked this (permission-denied). Check that the latest security rules are published.';
  if (code === 'unavailable') return 'Cannot reach the database. Check your internet connection and try again.';
  return `Something went wrong (${code}). ${err?.message || ''}`;
}

export function initMedia({ db, getUser, getMemberPhoto, onImage }) {
  const view = document.getElementById('view-media');
  const stage = document.getElementById('mediaStage');

  let items = [], status = 'loading', errorText = '', unsubscribe = null;
  let tab = 'posts', active = false, watchingId = null, signature = '';
  let updaters = [];                 // refresh counts/comments without restarting videos
  let cleanups = [];
  let shortsMuted = true, currentShortId = null, photoVersion = 0;

  const isShort = (m) => m.type === 'short';
  const isVideo = (m) => m.type === 'video';
  const isPost = (m) => !isShort(m) && !isVideo(m);   // includes old "pic" entries
  const find = (id) => items.find((m) => m.id === id);

  // ---------- bottom navigation ----------
  const nav = createGlassNav({
    parent: document.body,
    initial: tab,
    tabs: [['posts', 'Posts'], ['shorts', 'Shorts'], ['videos', 'Videos']].map(([key, label]) => ({ key, label, icon: icon(key) })),
    onSelect: (key) => show(key)
  });
  nav.el.hidden = true;

  function show(next) {
    tab = next;
    watchingId = null;
    render(true);
    if (tab === 'shorts') stage.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  // ---------- data ----------
  function start() {
    if (unsubscribe) return;           // one live listener only
    status = 'loading';
    const q = query(collection(db, 'media'), orderBy('timestamp', 'desc'));
    unsubscribe = onSnapshot(q, (snap) => {
      items = snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }));
      status = 'ready';
      render(false);
    }, (err) => {
      unsubscribe = null;              // allows "Try again"
      const current = typeof getUser === 'function' ? getUser() : null;
      if (current && current.isSignedOut) return;
      console.warn('Media listener issue:', err?.code || err?.message || err);
      status = 'error';
      errorText = explain(err);
      render(true);
    });
  }

  function stop() {
    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
  }

  const reactSeq = new Map();

  async function react(id, field) {
    const item = find(id);
    const me = getUser().admission;
    if (!item || !me) return;
    const other = field === 'likes' ? 'dislikes' : 'likes';
    const prevField = [...(item[field] || [])];
    const prevOther = [...(item[other] || [])];
    const has = prevField.includes(me);
    const change = { [field]: has ? arrayRemove(me) : arrayUnion(me) };
    if (!has && prevOther.includes(me)) change[other] = arrayRemove(me);

    const seq = (reactSeq.get(id) || 0) + 1;
    reactSeq.set(id, seq);
    item[field] = has ? prevField.filter((x) => x !== me) : [...prevField, me];
    if (!has && prevOther.includes(me)) item[other] = prevOther.filter((x) => x !== me);
    updaters.forEach((u) => u());

    try { await updateDoc(doc(db, 'media', id), change); }
    catch (err) {
      if (reactSeq.get(id) === seq) {
        const cur = find(id);
        if (cur) { cur[field] = prevField; cur[other] = prevOther; updaters.forEach((u) => u()); }
      }
      console.error(err); alert(explain(err));
    }
  }

  async function remove(id) {
    if (!confirm('Delete this permanently?')) return;
    try {
      await deleteDoc(doc(db, 'media', id));
      if (watchingId === id) watchingId = null;
    } catch (err) { console.error(err); alert(explain(err)); }
  }

  // ---------- shared pieces ----------
  const avatarFallback = (name) => h('span', { className: 'yt-avatar', 'aria-hidden': 'true' }, (name || 'E').trim().charAt(0).toUpperCase());
  const avatar = (name, photoUrl = '') => {
    const src = safeUrl(photoUrl);
    if (!src) return avatarFallback(name);
    const img = h('img', {
      className: 'yt-avatar',
      src,
      alt: '',
      loading: 'lazy',
      referrerPolicy: 'no-referrer'
    });
    img.addEventListener('error', () => {
      if (img.parentNode) img.replaceWith(avatarFallback(name));
    }, { once: true });
    return img;
  };
  const clubAvatar = () => avatar(CLUB_NAME, LOGO);
  const normName = (name) => String(name || '').trim().replace(/^(?:gav\.?|tm)\s+/i, '').toLowerCase().replace(/\s+/g, ' ');
  function resolveCommentPhoto(comment) {
    const direct = safeUrl(comment?.photoUrl || comment?.imageUrl || '');
    if (direct) return direct;
    const admission = comment?.admission || comment?.admissionNo || comment?.authorAdmission || '';
    const name = comment?.name || '';
    if (typeof getMemberPhoto === 'function') {
      const looked = safeUrl(getMemberPhoto({ admission, name }));
      if (looked) return looked;
    }
    const me = typeof getUser === 'function' ? getUser() : null;
    if (me) {
      const myPhoto = safeUrl(me.imageUrl || '');
      const sameAdm = admission && me.admission && String(admission).toUpperCase() === String(me.admission).toUpperCase();
      const sameName = name && me.name && normName(name) === normName(me.name);
      if (myPhoto && (sameAdm || sameName)) return myPhoto;
    }
    return '';
  }
  const reducedMotion = () => document.documentElement.dataset.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches;

  function spawnLikeBurst(ico) {
    if (reducedMotion()) return;
    ico.querySelector('.yt-burst')?.remove();
    const burst = h('span', { className: 'yt-burst', 'aria-hidden': 'true' },
      h('i', { className: 'yt-aura' }),
      h('i', { className: 'yt-ring' }));
    const angles = [-122, -78, -36, 8, 52, 102, 148, -166];
    const shapes = ['', ' is-diamond', ' is-ring', '', ' is-diamond', '', ' is-ring', ''];
    const colors = ['var(--like-c1)', 'var(--like-c2)', 'var(--like-c3)'];
    angles.forEach((deg, idx) => {
      const rad = (deg + (idx % 2 ? 7 : -7)) * (Math.PI / 180);
      const dist = 22 + (idx % 3) * 5;
      const spark = document.createElement('i');
      spark.className = 'yt-spark' + shapes[idx];
      spark.style.setProperty('--tx', `${(Math.cos(rad) * dist).toFixed(1)}px`);
      spark.style.setProperty('--ty', `${(Math.sin(rad) * dist).toFixed(1)}px`);
      spark.style.setProperty('--sz', `${idx % 3 === 0 ? 6 : idx % 3 === 1 ? 5 : 7}px`);
      spark.style.setProperty('--rot', `${(idx % 2 ? 140 : -140)}deg`);
      spark.style.setProperty('--dl', `${(idx % 4) * 18}ms`);
      spark.style.setProperty('--sc', colors[idx % colors.length]);
      burst.appendChild(spark);
    });
    ico.appendChild(burst);
    setTimeout(() => { if (burst.isConnected) burst.remove(); }, 760);
  }

  function animateCount(wrap, numEl, from, to, timerRef) {
    if (reducedMotion()) { numEl.textContent = String(to); return; }
    clearTimeout(timerRef.id);
    wrap.querySelectorAll('.yt-cnt-ghost').forEach((n) => n.remove());
    const ghost = h('span', { className: 'yt-cnt-ghost', 'aria-hidden': 'true' }, String(from));
    wrap.appendChild(ghost);
    numEl.textContent = String(to);
    wrap.classList.remove('yt-roll-up', 'yt-roll-down');
    void wrap.offsetWidth;
    wrap.classList.add(to > from ? 'yt-roll-up' : 'yt-roll-down');
    timerRef.id = setTimeout(() => {
      ghost.remove();
      wrap.classList.remove('yt-roll-up', 'yt-roll-down');
    }, 340);
  }

  function reactionButtons(id, extraClass = '') {
    const likeIco = h('span', { className: 'yt-ico', 'aria-hidden': 'true', html: icon('up') });
    const likeNum = h('span', { className: 'yt-cnt' }, '0');
    const likeCountWrap = h('span', { className: 'yt-cnt-wrap' }, likeNum);
    const disIco = h('span', { className: 'yt-ico', 'aria-hidden': 'true', html: icon('down') });
    const disCount = h('span', { className: 'yt-sr' });
    const like = h('button', { type: 'button', className: 'yt-chip yt-like', 'aria-label': 'Like', on: { click: () => react(id, 'likes') } }, likeIco, likeCountWrap);
    const dislike = h('button', { type: 'button', className: 'yt-chip yt-dislike', 'aria-label': 'Dislike', on: { click: () => react(id, 'dislikes') } }, disIco, disCount);

    let prevLike = null, prevDis = null, prevCount = null;
    let likeTimer = 0, disTimer = 0;
    const cntTimer = { id: 0 };

    updaters.push(() => {
      const item = find(id);
      if (!item) return;
      const me = getUser().admission;
      const likes = item.likes || [];
      const dislikes = item.dislikes || [];
      const likeOn = likes.includes(me);
      const disOn = dislikes.includes(me);
      const nextCount = likes.length;

      like.classList.toggle('on', likeOn);
      like.setAttribute('aria-pressed', String(likeOn));
      dislike.classList.toggle('on', disOn);
      dislike.setAttribute('aria-pressed', String(disOn));

      if (prevLike === null) {
        likeNum.textContent = String(nextCount);
        prevLike = likeOn;
        prevDis = disOn;
        prevCount = nextCount;
        return;
      }

      if (nextCount !== prevCount) animateCount(likeCountWrap, likeNum, prevCount, nextCount, cntTimer);

      if (likeOn !== prevLike) {
        clearTimeout(likeTimer);
        like.classList.remove('is-liking', 'is-unliking');
        void like.offsetWidth;
        if (likeOn) {
          like.classList.add('is-liking');
          spawnLikeBurst(likeIco);
          likeTimer = setTimeout(() => like.classList.remove('is-liking'), 720);
        } else {
          like.classList.add('is-unliking');
          likeTimer = setTimeout(() => like.classList.remove('is-unliking'), 360);
        }
      }

      if (disOn !== prevDis) {
        clearTimeout(disTimer);
        dislike.classList.remove('is-disliking', 'is-undisliking');
        void dislike.offsetWidth;
        dislike.classList.add(disOn ? 'is-disliking' : 'is-undisliking');
        disTimer = setTimeout(() => dislike.classList.remove('is-disliking', 'is-undisliking'), 440);
      }

      prevLike = likeOn;
      prevDis = disOn;
      prevCount = nextCount;
    });
    return h('div', { className: `yt-reactions ${extraClass}` }, like, dislike);
  }

  function deleteButton(id) {
    if (!getUser().isExcom) return null;
    return h('button', { type: 'button', className: 'yt-chip yt-danger', 'aria-label': 'Delete', html: icon('trash'), on: { click: () => remove(id) } });
  }

  function commentSection(id) {
    const heading = h('h4');
    const list = h('div', { className: 'yt-comment-list' });
    const input = h('input', { type: 'text', maxLength: 500, placeholder: 'Add a comment…', 'aria-label': 'Add a comment' });
    const send = h('button', { type: 'submit', className: 'yt-send' }, 'Comment');
    const meNow = getUser();
    let formPhotoKey = resolveCommentPhoto({ admission: meNow.admission, name: meNow.name, photoUrl: meNow.imageUrl });
    let formAvatar = avatar(meNow.name, formPhotoKey);
    const form = h('form', { className: 'yt-comment-form' }, formAvatar, input, send);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      send.disabled = true;
      try {
        await updateDoc(doc(db, 'media', id), {
          comments: arrayUnion({ name: getUser().name, text, timestamp: new Date() })
        });
        input.value = '';
      } catch (err) { console.error(err); alert(explain(err)); }
      send.disabled = false;
    });
    let drawn = '';
    updaters.push(() => {
      const me = getUser();
      const nextFormPhoto = resolveCommentPhoto({ admission: me.admission, name: me.name, photoUrl: me.imageUrl });
      if (nextFormPhoto !== formPhotoKey) {
        formPhotoKey = nextFormPhoto;
        const nextAvatar = avatar(me.name, nextFormPhoto);
        formAvatar.replaceWith(nextAvatar);
        formAvatar = nextAvatar;
      }
      const comments = find(id)?.comments || [];
      heading.textContent = `${comments.length} Comment${comments.length === 1 ? '' : 's'}`;
      const key = JSON.stringify([photoVersion, comments]);
      if (key === drawn) return;
      drawn = key;
      list.replaceChildren(...[...comments].reverse().map((c) =>
        h('div', { className: 'yt-comment' }, avatar(c.name, resolveCommentPhoto(c)),
          h('div', {},
            h('div', { className: 'yt-meta' }, h('strong', {}, c.name || 'Member'), ` · ${ago(c.timestamp)}`),
            h('p', {}, c.text || '')))));
    });
    return h('section', { className: 'yt-comments' }, heading, form, list);
  }

  const emptyState = (text) => h('p', { className: 'yt-empty' }, text);

  // ---------- Posts ----------
  function renderPosts() {
    const posts = items.filter(isPost);
    if (!posts.length) return emptyState('No posts yet.');
    return h('div', { className: 'yt-posts' }, ...posts.map((m) => {
      const url = safeUrl(m.url);
      const comments = commentSection(m.id);
      const drawer = h('div', { className: 'yt-comments-collapse' },
        h('div', { className: 'yt-comments-inner' }, comments));
      drawer.dataset.commentsFor = m.id;
      drawer.setAttribute('aria-hidden', 'true');
      drawer.inert = true;
      const count = h('span');
      const commentBtn = h('button', {
        type: 'button', className: 'yt-chip yt-comment-toggle', 'aria-label': 'Comments', 'aria-expanded': 'false', html: icon('comment'),
        on: {
          click: () => {
            const open = drawer.classList.toggle('is-open');
            drawer.setAttribute('aria-hidden', String(!open));
            drawer.inert = !open;
            commentBtn.setAttribute('aria-expanded', String(open));
            commentBtn.classList.toggle('is-open', open);
            if (open) {
              drawer.querySelectorAll('.yt-comment').forEach((el, idx) => {
                el.style.setProperty('--ci', String(Math.min(idx, 8)));
              });
            }
          }
        }
      }, count);
      const time = h('span');
      updaters.push(() => {
        const item = find(m.id);
        count.textContent = (item?.comments || []).length;
        time.textContent = ago(item?.timestamp);
      });
      return h('article', { className: 'yt-post' },
        h('header', {}, clubAvatar(),
          h('div', { className: 'yt-meta' }, h('strong', {}, CLUB_NAME), ' ', time),
          deleteButton(m.id)),
        m.title ? h('h3', {}, m.title) : null,
        h('p', { className: 'yt-text' }, m.description || ''),
        url ? h('img', { className: 'yt-post-img', src: url, alt: m.title || 'Post image', loading: 'lazy', on: { click: () => onImage(url) } }) : null,
        h('div', { className: 'yt-actions' }, reactionButtons(m.id), commentBtn),
        drawer);
    }));
  }

  // ---------- Videos ----------
  function thumbnail(m) {
    const custom = safeUrl(m.thumbnailUrl), yt = youtubeId(m.url), url = safeUrl(m.url);
    if (custom || yt) return h('img', { src: custom || `https://i.ytimg.com/vi/${yt}/hqdefault.jpg`, alt: '', loading: 'lazy' });
    if (url) return h('video', { src: `${url.split('#')[0]}#t=0.5`, muted: true, preload: 'metadata', playsInline: true, tabIndex: -1 });
    return h('div');
  }

  function videoCard(m) {
    const views = h('span');
    updaters.push(() => { views.textContent = ago(find(m.id)?.timestamp); });
    return h('button', { type: 'button', className: 'yt-card', on: { click: (e) => { const card = e.currentTarget; watchingId = m.id; render(true); stage.scrollIntoView({ block: 'start' }); const wm = stage.querySelector('.yt-watch-main'); if (wm && window.CardAnim) window.CardAnim.animateCard(wm, card); } } },
      h('span', { className: 'yt-thumb' }, thumbnail(m)),
      h('span', { className: 'yt-card-info' }, clubAvatar(),
        h('span', {}, h('strong', {}, m.title || 'Untitled'),
          h('span', { className: 'yt-meta' }, CLUB_NAME),
          h('span', { className: 'yt-meta' }, views))));
  }

  function renderVideos() {
    const videos = items.filter(isVideo);
    if (watchingId && videos.some((m) => m.id === watchingId)) return renderWatch(find(watchingId), videos);
    watchingId = null;
    if (!videos.length) return emptyState('No videos yet.');
    return h('div', { className: 'yt-grid' }, ...videos.map(videoCard));
  }

  function renderWatch(m, videos) {
    const yt = youtubeId(m.url), url = safeUrl(m.url);
    let player, tools = null;
    if (yt) {
      // YouTube's rules: nothing may be placed over its player, and it keeps its own full screen.
      player = h('div', { className: 'yt-player' }, youtubeFrame(yt, m.title || 'Video', false));
    } else if (url) {
      const extra = Array.isArray(m.qualities) ? m.qualities.map((q) => ({ label: String(q?.label || '').slice(0, 20), url: safeUrl(q?.url) })).filter((q) => q.label && q.url) : [];
      const inline = createInlinePlayer({
        url, sources: extra, title: m.title || 'Video',
        onFullscreen: (s) => {
          s.pause();
          const opened = openGlassPlayer({
            url: s.url, sources: s.sources, title: m.title || 'Video', description: m.description || '',
            startAt: s.currentTime, rate: s.playbackRate,
            onClose: (t) => { if (inline.video.isConnected && inline.video.src) inline.video.currentTime = t; }
          });
          cleanups.push(opened.close);
        }
      });
      cleanups.push(inline.destroy);
      player = h('div', { className: 'yt-player' }, inline.el);
    } else {
      player = emptyState('This video link is not valid.');
    }
    const when = h('strong');
    updaters.push(() => { when.textContent = ago(find(m.id)?.timestamp); });
    const description = h('div', { className: 'yt-description' }, when, h('p', {}, m.description || ''));
    const others = videos.filter((v) => v.id !== m.id);
    const comments = commentSection(m.id);
    comments.dataset.commentsFor = m.id;
    return h('div', { className: 'yt-watch' },
      h('div', { className: 'yt-watch-main' },
        h('button', { type: 'button', className: 'yt-back', on: { click: () => { watchingId = null; render(true); } } }, '← All videos'),
        player,
        h('h2', {}, m.title || 'Untitled'),
        h('div', { className: 'yt-channel' },
          clubAvatar(),
          h('div', {}, h('strong', {}, CLUB_NAME), h('span', { className: 'yt-meta' }, `Posted by ${m.authorName || 'ExCom'}`)),
          h('div', { className: 'yt-actions' }, reactionButtons(m.id), tools, deleteButton(m.id))),
        description,
        comments),
      h('aside', { className: 'yt-next', 'aria-label': 'More videos' }, ...(others.length ? others.map(videoCard) : [emptyState('No other videos yet.')])));
  }

  // ---------- Shorts ----------
  function renderShorts() {
    const shorts = items.filter(isShort);
    if (!shorts.length) return emptyState('No shorts yet.');

    const feed = h('div', { className: 'yt-shorts', tabIndex: 0, 'aria-label': 'Shorts feed' });
    const sheetBody = h('div', { className: 'yt-sheet-body' });
    const sheet = h('aside', { className: 'yt-sheet', hidden: true, 'aria-label': 'Comments' },
      h('button', { type: 'button', className: 'yt-sheet-close', 'aria-label': 'Close comments', on: { click: () => closeSheet() } }, '✕'),
      sheetBody);
    const players = new Map();
    let sheetUpdaters = [];

    function stop(slide) {
      const box = slide.querySelector('.yt-short-media');
      const video = box.querySelector('video');
      if (video) video.pause();
      box.querySelector('iframe')?.remove();
    }
    function play(slide) {
      const p = players.get(slide);
      if (!p || !active || document.querySelector('.gp')) return;
      if (p.yt) {
        if (!p.box.querySelector('iframe')) p.box.appendChild(youtubeFrame(p.yt, p.title, true));
      } else if (p.video) {
        p.video.muted = shortsMuted;
        p.video.play().catch(() => { p.video.muted = true; p.video.play().catch(() => {}); });
      }
    }
    function activate(slide) {
      if (!slide) return;
      currentShortId = slide.dataset.id;
      for (const other of players.keys()) if (other !== slide) stop(other);
      play(slide);
    }
    function closeSheet() {
      if (sheet.hidden) return;
      sheet.hidden = true;
      updaters = updaters.filter((u) => !sheetUpdaters.includes(u));
      sheetUpdaters = [];
      const slide = [...players.keys()].find((s) => s.dataset.id === currentShortId);
      if (slide && players.get(slide).yt) play(slide);
    }
    function openSheet(id, slide) {
      closeSheet();
      // A YouTube player must not be covered, so it is removed while comments are open.
      if (players.get(slide).yt) stop(slide);
      const before = updaters.length;
      sheetBody.replaceChildren(commentSection(id));
      sheetUpdaters = updaters.slice(before);
      sheetUpdaters.forEach((u) => u());
      sheet.dataset.commentsFor = id;
      sheet.hidden = false;
      if (window.CardAnim) window.CardAnim.animateCard(sheet, slide.querySelector('[aria-label="Comments"]'));
    }

    shorts.forEach((m) => {
      const yt = youtubeId(m.url), url = safeUrl(m.url);
      const box = h('div', { className: 'yt-short-media' });
      let video = null;
      if (yt) {
        box.appendChild(h('img', { src: safeUrl(m.thumbnailUrl) || `https://i.ytimg.com/vi/${yt}/hqdefault.jpg`, alt: '', loading: 'lazy' }));
      } else if (url) {
        video = h('video', { src: url, loop: true, muted: true, playsInline: true, preload: 'metadata', poster: safeUrl(m.thumbnailUrl) });
        video.addEventListener('click', () => { if (video.paused) video.play().catch(() => {}); else video.pause(); });
        const progress = h('i', { className: 'yt-short-progress' });
        video.addEventListener('timeupdate', () => { progress.style.width = `${video.currentTime / (video.duration || 1) * 100}%`; });
        const mute = h('button', { type: 'button', className: 'yt-short-mute', 'aria-label': 'Sound on or off', html: icon(shortsMuted ? 'silent' : 'sound') });
        mute.addEventListener('click', () => { shortsMuted = !shortsMuted; video.muted = shortsMuted; });
        video.addEventListener('volumechange', () => { mute.innerHTML = icon(video.muted ? 'silent' : 'sound'); });
        box.append(video, mute, progress);
      }
      const caption = h('div', { className: 'yt-short-caption' },
        h('div', {}, clubAvatar(), h('strong', {}, CLUB_NAME)),
        h('p', {}, m.title || ''),
        m.description ? h('small', {}, m.description) : null);
      const count = h('span');
      updaters.push(() => { count.textContent = (find(m.id)?.comments || []).length; });
      const slide = h('section', { className: `yt-short ${yt ? 'is-youtube' : 'is-file'}` });
      const rail = h('div', { className: 'yt-rail' },
        reactionButtons(m.id, 'vertical'),
        h('button', { type: 'button', className: 'yt-chip', 'aria-label': 'Comments', html: icon('comment'), on: { click: () => openSheet(m.id, slide) } }, count),
        deleteButton(m.id));
      const frame = h('div', { className: 'yt-short-frame' }, box, caption);
      slide.append(frame, rail);
      slide.dataset.id = m.id;
      players.set(slide, { yt, video, box, title: m.title || 'Short' });
      feed.appendChild(slide);
    });

    const step = (dir) => {
      closeSheet();
      const slides = [...players.keys()];
      const i = slides.findIndex((s) => s.dataset.id === currentShortId);
      const next = slides[Math.min(Math.max(i + dir, 0), slides.length - 1)];
      feed.scrollTo({ top: next.offsetTop, behavior: 'smooth' });
    };
    feed.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); step(e.key === 'ArrowDown' ? 1 : -1); }
    });
    const arrows = h('div', { className: 'yt-arrows' },
      h('button', { type: 'button', className: 'yt-chip', 'aria-label': 'Previous short', html: icon('chevronUp'), on: { click: () => step(-1) } }),
      h('button', { type: 'button', className: 'yt-chip', 'aria-label': 'Next short', html: icon('chevronDown'), on: { click: () => step(1) } }));

    const wrap = h('div', { className: 'yt-shorts-wrap' }, feed, arrows, sheet);
    const observer = new IntersectionObserver((entries) => {
      const hit = entries.find((e) => e.isIntersecting && e.intersectionRatio >= 0.6);
      if (hit && hit.target.dataset.id !== currentShortId) { closeSheet(); activate(hit.target); }
    }, { root: feed, threshold: 0.6 });
    players.forEach((_, slide) => observer.observe(slide));
    cleanups.push(() => { observer.disconnect(); for (const s of players.keys()) stop(s); });

    requestAnimationFrame(() => {
      const slide = [...players.keys()].find((s) => s.dataset.id === currentShortId) || players.keys().next().value;
      feed.scrollTop = slide.offsetTop;
      activate(slide);
    });
    return wrap;
  }

  // ---------- render ----------
  function contentSignature() {
    const list = tab === 'posts' ? items.filter(isPost) : tab === 'shorts' ? items.filter(isShort) : items.filter(isVideo);
    return JSON.stringify([tab, watchingId, status, list.map((m) => [m.id, m.type, m.url, m.thumbnailUrl, m.title, m.description, m.authorName])]);
  }

  function teardown() {
    cleanups.forEach((fn) => fn());
    cleanups = [];
    updaters = [];
    stage.replaceChildren();
    signature = '';
  }

  function render(force) {
    nav.setValue(tab);
    view.dataset.section = tab;
    if (!active) return;
    const next = contentSignature();
    if (force || next !== signature) {
      const openIds = [...stage.querySelectorAll('.yt-post .yt-comments-collapse.is-open[data-comments-for]')].map((el) => el.dataset.commentsFor);
      teardown();
      signature = next;
      let content;
      if (status === 'loading') content = emptyState('Loading…');
      else if (status === 'error') content = h('div', { className: 'yt-empty' }, h('p', {}, errorText),
        h('button', { type: 'button', className: 'yt-send', on: { click: () => { start(); render(true); } } }, 'Try again'));
      else content = tab === 'posts' ? renderPosts() : tab === 'shorts' ? renderShorts() : renderVideos();
      stage.appendChild(content);
      openIds.forEach((id) => {
        const el = stage.querySelector(`.yt-comments-collapse[data-comments-for="${CSS.escape(id)}"]`);
        if (!el) return;
        el.classList.add('is-open', 'no-anim');
        el.setAttribute('aria-hidden', 'false');
        el.inert = false;
        const btn = el.closest('.yt-post')?.querySelector('.yt-comment-toggle');
        if (btn) { btn.setAttribute('aria-expanded', 'true'); btn.classList.add('is-open'); }
        requestAnimationFrame(() => el.classList.remove('no-anim'));
      });
    }
    updaters.forEach((u) => u());
  }

  function setActive(on) {
    active = on;
    nav.el.hidden = !on;
    if (on) { nav.setValue(tab, true); start(); render(true); }
    else teardown();                   // stops all playback when leaving the tab
  }

  // ---------- publishing ----------
  async function publish({ type, title, description, url, thumbnailUrl, qualities = [] }) {
    const user = getUser();
    const link = safeUrl(url), thumb = safeUrl(thumbnailUrl);
    if (url && !link) throw new Error('The media link must be a full https:// address.');
    if (thumbnailUrl && !thumb) throw new Error('The thumbnail link must be a full https:// address.');
    if (type !== 'post' && !link) throw new Error('Please add a media link.');
    if (type === 'post' && youtubeId(link)) throw new Error('For a YouTube link, choose Short or Video.');
    if (!user.name) throw new Error('Your member record has no "name" field.');
    const data = {
      type, title, description, url: link, authorName: user.name, authorAdmission: user.admission,
      timestamp: serverTimestamp(), likes: [], dislikes: [], comments: []
    };
    if (thumb) data.thumbnailUrl = thumb;
    const extra = qualities.map((q) => ({ label: String(q.label).slice(0, 20), url: safeUrl(q.url) })).filter((q) => q.url);
    if (type === 'video' && extra.length && !youtubeId(link)) data.qualities = extra;   // only written when used
    try {
      await addDoc(collection(db, 'media'), data);
    } catch (err) {
      let hint = explain(err);
      if (err.code === 'permission-denied') {
        // The rules look up gaveliers/<ADMISSION NUMBER>, so check that this document exists.
        try {
          const record = await getDoc(doc(db, 'gaveliers', user.admission));
          if (!record.exists()) hint += ` Also: there is no gaveliers document with the ID ${user.admission}. The rules need the document ID to be the admission number.`;
        } catch { /* reading was blocked too */ }
      }
      throw new Error(hint);
    }
    tab = type === 'short' ? 'shorts' : type === 'video' ? 'videos' : 'posts';
    watchingId = null;
    currentShortId = null;
  }

  function refreshPhotos() {
    photoVersion += 1;
    updaters.forEach((u) => u());
  }

  return { start, stop, setActive, publish, refreshPhotos };
}
