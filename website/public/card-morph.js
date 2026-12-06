/* ============================================================
   CARD MORPH
   The "card grows into place" animation from the Bold Ideas / Play Reel card on lusion.co,
   rebuilt for the DOM and applied to every openable card on the site.

   What Lusion's shader does, and what this does too:
     - the card does not just scale. It is a *mesh* whose vertices travel from the small
       thumbnail rect to the full rect, each on its own schedule. The lower-right corner leaves first,
       the upper-left arrives last: smoothstep(w*.3, .7+w*.3, t)  (w = per-vertex weight)
     - so the outline warps while it grows (we draw it as a clip-path polygon of ~70 vertices)
     - the corner radius starts pill-round and settles on the card's real radius
     - while in flight it drifts sideways (up to ~6% of its width) and wobbles a couple of degrees
     - it starts as a flat colour (tint) and "develops" into the real card

   Used for:
     - every .modal card (login, settings, streak, support, schedule, manage, media upload, RSVP,
       attendance, close-ticket, image viewer ...)  -> grows out of whatever you clicked, folds back on close
     - the Meetings tile (small square -> full list)
     - the expandable meeting rows (.meeting-item.mi)
     - the Shorts comments sheet (.yt-sheet)
   ============================================================ */
(() => {
  'use strict';
  if (window.PGCMorph) return;

  const root = document.documentElement;
  const reduced = () => root.dataset.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const norm = (r) => ({
    x: r.left !== undefined ? r.left : r.x,
    y: r.top !== undefined ? r.top : r.y,
    w: r.width !== undefined ? r.width : r.w,
    h: r.height !== undefined ? r.height : r.h
  });

  /* ---------------------------------------------------------- geometry */
  const ARC = 8, EDGE = 6;               // vertices per corner arc / per straight edge
  /* a rounded rect as a closed ring of vertices. Both rings (small + big) use the same parametrisation so
     vertex i of one ring corresponds to vertex i of the other. */
  function ring(rc, r) {
    const { x, y, w, h } = rc;
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    const PI = Math.PI;
    const c = [[x + r, y + r, PI], [x + w - r, y + r, 1.5 * PI], [x + w - r, y + h - r, 0], [x + r, y + h - r, 0.5 * PI]];
    const out = [];
    for (let ci = 0; ci < 4; ci++) {
      const [cx, cy, a0] = c[ci];
      for (let k = 0; k <= ARC; k++) {
        const a = a0 + (k / ARC) * (PI / 2);
        out.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      }
      const aEnd = a0 + PI / 2, ex = cx + Math.cos(aEnd) * r, ey = cy + Math.sin(aEnd) * r;
      const [nx, ny, na] = c[(ci + 1) % 4];
      const sx = nx + Math.cos(na) * r, sy = ny + Math.sin(na) * r;
      for (let e = 1; e <= EDGE; e++) { const f = e / (EDGE + 1); out.push(ex + (sx - ex) * f, ey + (sy - ey) * f); }
    }
    return out;
  }

  /* ---------------------------------------------------------- the animation */
  const states = new WeakMap();

  function paint(st) {
    const el = st.el, t = st.t;
    let B, S;
    if (st.live) {                                       // in-flow element that is growing through layout (accordion rows)
      B = norm(el.getBoundingClientRect());
      S = { x: B.x, y: B.y, w: B.w, h: Math.min(st.h1 || B.h, B.h) };
    } else { B = st.big; S = st.small; }

    const rB = Math.min(st.rB, B.w / 2, B.h / 2);
    const rS = st.live ? rB : Math.min(28, Math.min(S.w, S.h) / 2);       // pill-round start
    const ringS = ring(S, rS), ringB = ring(B, rB), n = ringB.length / 2;

    const g = smooth(0.08, 0.92, t);                       // the card as a whole
    const cbx = B.x + B.w / 2, cby = B.y + B.h / 2;
    let s = 1, tx = 0, ty = 0, rot = 0;
    if (!st.live) {
      const s0 = clamp(Math.max(S.w / B.w, S.h / B.h), 0.55, 1);
      s = s0 + (1 - s0) * g;
      tx = (S.x + S.w / 2 - cbx) * (1 - g);
      ty = (S.y + S.h / 2 - cby) * (1 - g);
      tx += Math.min(60, B.w * 0.06) * Math.pow(Math.sin(Math.PI * g), 2);   // sideways drift mid-flight
      rot = (smooth(0, 1, g) - g) * -0.5;                                    // small wobble
    }
    const cos = Math.cos(rot), sin = Math.sin(rot);

    const pts = new Array(n);
    for (let i = 0; i < n; i++) {
      const bx = ringB[2 * i], by = ringB[2 * i + 1];
      const u = clamp((bx - B.x) / B.w, 0, 1), v = clamp((by - B.y) / B.h, 0, 1);
      const pw = 1 - (Math.pow(u, 1.5) + Math.pow(v, 1.5)) / 2;             // per-vertex weight (lusion's placementWeight)
      const r = smooth(pw * 0.3, 0.7 + pw * 0.3, t);                         // per-vertex progress
      const px = ringS[2 * i] + (bx - ringS[2 * i]) * r;
      const py = ringS[2 * i + 1] + (by - ringS[2 * i + 1]) * r;
      let lx, ly;
      if (st.live) { lx = px - B.x; ly = py - B.y; }
      else {                                                                 // screen -> the card's own (transformed) space
        const dx = px - cbx - tx, dy = py - cby - ty;
        lx = (dx * cos + dy * sin) / s + B.w / 2;
        ly = (-dx * sin + dy * cos) / s + B.h / 2;
      }
      pts[i] = lx.toFixed(1) + 'px ' + ly.toFixed(1) + 'px';
    }
    const clip = 'polygon(' + pts.join(',') + ')';
    el.style.clipPath = clip; el.style.webkitClipPath = clip;

    if (!st.live) {
      const tf = `translate(${tx.toFixed(2)}px,${ty.toFixed(2)}px) rotate(${rot.toFixed(4)}rad) scale(${s.toFixed(4)})`;
      el.style.transform = tf;
      el.style.setProperty('--pgc-tf', tf);
    }
    if (st.tintEl) st.tintEl.style.opacity = (1 - smooth(0.12, 0.88, t)).toFixed(3);
    if (st.fade) el.style.opacity = smooth(0, 0.22, t).toFixed(3);
  }

  function teardown(st) {
    cancelAnimationFrame(st.raf); clearTimeout(st.timer);
    const el = st.el;
    el.style.clipPath = ''; el.style.webkitClipPath = '';
    el.style.transform = st.prevTransform || '';
    el.style.removeProperty('--pgc-tf');
    el.style.transformOrigin = '';
    el.style.visibility = '';
    if (st.fade) el.style.opacity = '';
    if (st.tintEl) st.tintEl.remove();
    if (st.posFix) el.style.position = '';
    el.classList.remove('pgc-morphing');
    if (states.get(el) === st) states.delete(el);
  }

  function finish(st) {
    if (st.t <= 0 && st.hold) {                           // closed modal card: keep it folded away until it has faded out
      st.el.style.visibility = 'hidden';
      st.timer = setTimeout(() => { teardown(st); st.onDone && st.onDone(); }, 520);
      return;
    }
    teardown(st);
    st.onDone && st.onDone();
  }

  /* o: { dir:'open'|'close', small:Rect, big?:Rect, live?, h1?, dur?, tint?, fade?, hold?, onDone? } */
  function start(el, o) {
    if (reduced() || !el || !el.isConnected) return null;
    const prev = states.get(el);
    const t0 = prev ? prev.t : (o.dir === 'open' ? 0 : 1);   // reversing mid-flight continues from where it is
    if (prev) teardown(prev);

    const cs = getComputedStyle(el);
    let rB = parseFloat(cs.borderTopLeftRadius) || 0;
    if (!rB && el.querySelector(':scope > img')) rB = 12;
    const live = !!o.live;
    const st = {
      el, live, dir: o.dir, sign: o.dir === 'open' ? 1 : -1, t: t0,
      dur: o.dur || (o.dir === 'open' ? 950 : 640),
      rB, h1: o.h1 || 0, fade: !!o.fade, hold: !!o.hold, onDone: o.onDone,
      prevTransform: el.style.transform
    };
    if (!live) {
      st.big = norm(o.big || el.getBoundingClientRect());
      st.small = norm(o.small);
      if (!(st.big.w > 2 && st.big.h > 2) || !(st.small.w >= 0 && st.small.h >= 0)) return null;
      st.small.w = Math.max(st.small.w, 2); st.small.h = Math.max(st.small.h, 2);
    }
    if (cs.position === 'static') { el.style.position = 'relative'; st.posFix = true; }
    el.classList.add('pgc-morphing');
    el.style.transformOrigin = '50% 50%';
    if (!live && o.tint !== false) {
      const d = document.createElement('div');
      d.className = 'pgc-tint'; d.setAttribute('aria-hidden', 'true');
      el.appendChild(d); st.tintEl = d;
    }
    states.set(el, st);
    paint(st);

    let last = performance.now();
    const loop = (now) => {
      if (!el.isConnected) { teardown(st); return; }
      const dt = Math.min(48, now - last); last = now;
      st.t = clamp(st.t + st.sign * dt / st.dur, 0, 1);
      paint(st);
      if ((st.sign > 0 && st.t >= 1) || (st.sign < 0 && st.t <= 0)) finish(st);
      else st.raf = requestAnimationFrame(loop);
    };
    st.raf = requestAnimationFrame(loop);
    return st;
  }

  /* ---------------------------------------------------------- public helpers */
  /* element already sits at its final size; grow it out of `fromRect` */
  function expand(el, fromRect, opts) { return start(el, Object.assign({ dir: 'open', small: fromRect }, opts)); }

  /* element is already collapsed in layout; play the shrink on a ghost copy of its open state */
  function collapse(el, ghost, bigRect, smallRect, parent) {
    if (reduced() || !ghost) return null;
    ghost.removeAttribute('id');
    ghost.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    ghost.setAttribute('aria-hidden', 'true');
    ghost.inert = true;
    ghost.classList.add('pgc-ghost');
    Object.assign(ghost.style, {
      position: 'fixed', left: bigRect.left + 'px', top: bigRect.top + 'px',
      width: bigRect.width + 'px', height: bigRect.height + 'px', margin: '0',
      zIndex: '90', transition: 'none', animation: 'none', boxSizing: 'border-box'
    });
    (parent || (el && el.parentNode) || document.body).appendChild(ghost);
    const st = start(ghost, {
      dir: 'close', big: bigRect, small: smallRect, fade: true, dur: 700,
      onDone: () => ghost.remove()
    });
    if (!st) ghost.remove();
    return st;
  }

  /* ---------------------------------------------------------- origins: what did the user click? */
  let lastClick = null;
  document.addEventListener('click', (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    const el = t.closest('button,a,[role=button],[onclick],.dash-card,img,.yt-chip,label,summary') || t;
    const r = el.getBoundingClientRect();
    lastClick = { el, rect: { x: r.left, y: r.top, w: r.width, h: r.height }, at: performance.now() };
  }, true);

  function pickOrigin(card) {
    const c = lastClick;
    if (c && performance.now() - c.at < 2500 && c.rect.w > 0 && c.rect.h > 0 && !card.contains(c.el)) return c;
    return null;
  }
  function freshRect(o, B) {
    if (o) {
      if (o.el && o.el.isConnected) {
        const r = o.el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth) return norm(r);
      }
      if (o.rect) return o.rect;
    }
    // nothing to grow from: grow out of the middle of the card
    const w = B.w * 0.22, h = B.h * 0.12;
    return { x: B.x + B.w / 2 - w / 2, y: B.y + B.h / 2 - h / 2, w, h };
  }

  const origins = new WeakMap();

  /* ---------------------------------------------------------- modals */
  const modalCard = (m) => m.querySelector(':scope > .modal-card, :scope > .attendance-card, :scope > .image-viewer-card');

  function onModal(m, isOpen) {
    const card = modalCard(m);
    if (!card || reduced()) return;
    if (isOpen) {
      const o = pickOrigin(card);
      origins.set(m, o);
      const go = () => {
        if (!m.classList.contains('open')) return;
        card.style.visibility = '';
        const prev = states.get(card);
        if (prev) teardown(prev);
        const B = norm(card.getBoundingClientRect());
        start(card, { dir: 'open', big: B, small: freshRect(o, B) });
      };
      const img = card.querySelector('img');
      if (img && !img.complete) {                         // image viewer: wait until the picture has a size
        card.style.visibility = 'hidden';
        let done = false;
        const f = () => { if (done) return; done = true; go(); };
        img.addEventListener('load', f, { once: true });
        img.addEventListener('error', f, { once: true });
        setTimeout(f, 900);
      } else go();
    } else {
      const prev = states.get(card);
      const t0 = prev ? prev.t : 1;
      if (prev) teardown(prev);
      card.style.visibility = '';
      const B = norm(card.getBoundingClientRect());
      start(card, { dir: 'close', big: B, small: freshRect(origins.get(m), B), t0, hold: true });
    }
  }

  /* ---------------------------------------------------------- accordion rows (meetings) */
  function onRow(item, isOpen) {
    if (reduced()) return;
    const head = item.querySelector('.mi-head');
    const h1 = head ? head.getBoundingClientRect().height + 2 : 56;
    start(item, { dir: isOpen ? 'open' : 'close', live: true, h1, dur: 700 });
  }

  /* ---------------------------------------------------------- comments sheet on the shorts page */
  function onSheet(sheet, isOpen) {
    if (!isOpen || reduced()) return;
    const o = pickOrigin(sheet);
    origins.set(sheet, o);
    const B = norm(sheet.getBoundingClientRect());
    start(sheet, { dir: 'open', big: B, small: freshRect(o, B) });
  }
  document.addEventListener('click', (e) => {          // closing: the sheet is display:none straight away, so fold a ghost copy
    const b = e.target instanceof Element && e.target.closest('.yt-sheet-close');
    if (!b || reduced()) return;
    const sheet = b.closest('.yt-sheet');
    if (!sheet) return;
    const rect = sheet.getBoundingClientRect(), ghost = sheet.cloneNode(true), o = origins.get(sheet);
    setTimeout(() => {
      if (!sheet.hidden) return;
      const B = norm(rect);
      collapse(sheet, ghost, rect, freshRect(o, B), document.body);
    }, 0);
  }, true);

  /* ---------------------------------------------------------- wiring */
  const hasOpen = (v) => /(^|\s)open(\s|$)/.test(v || '');
  new MutationObserver((recs) => {
    for (const r of recs) {
      const t = r.target;
      if (!(t instanceof Element)) continue;
      if (r.attributeName === 'class') {
        const was = hasOpen(r.oldValue), is = t.classList.contains('open');
        if (was === is) continue;
        if (t.classList.contains('modal')) onModal(t, is);
        else if (t.matches('.meeting-item.mi')) onRow(t, is);
      } else if (r.attributeName === 'hidden' && t.matches('.yt-sheet')) {
        const was = r.oldValue === null, is = !t.hidden;      // was = was visible
        if (was !== is) onSheet(t, is);
      }
    }
  }).observe(root, { subtree: true, attributes: true, attributeFilter: ['class', 'hidden'], attributeOldValue: true });

  window.PGCMorph = { expand, collapse, start, enabled: () => !reduced() };
})();
