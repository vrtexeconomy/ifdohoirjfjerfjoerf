// Ultra-smooth curved-arc card & modal opening/closing animations.
// Captures the clicked card/button origin and expands modals with an organic
// curved trajectory, subtle tilt, and silky exponential deceleration.
(function () {
  'use strict';

  const root = document.documentElement;
  const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
  const lerp = (a, b, t) => a + (b - a) * t;
  const reduced = () =>
    root.dataset.motion === 'reduced' ||
    (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const TRIGGER_SEL = [
    '.dash-card',
    '.yt-card',
    '.image-gallery img',
    '.yt-post-img',
    '.btn',
    'button',
    '[role="button"]'
  ].join(',');

  const CARD_SEL = '.modal-card, .attendance-card, .image-viewer-card';

  let lastTrigger = null;

  function findTrigger(target) {
    if (!target || !target.closest) return null;
    // Inside an already-open modal, prefer the specific button/image clicked rather than the outer modal card
    if (target.closest('.modal')) {
      return target.closest('.image-gallery img, .yt-post-img, .btn, button, [role="button"]');
    }
    return target.closest(TRIGGER_SEL);
  }

  function recordTrigger(target) {
    const el = findTrigger(target);
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    lastTrigger = { el, rect, time: performance.now() };
  }

  document.addEventListener('pointerdown', (e) => recordTrigger(e.target), true);
  document.addEventListener('click', (e) => recordTrigger(e.target), true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') recordTrigger(e.target);
  }, true);

  function resolveOriginRect(modal) {
    const explicit = modal && modal._cardOrigin;
    if (explicit) {
      if (explicit.el && explicit.el.isConnected) {
        const r = explicit.el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) return r;
      }
      if (explicit.rect) return explicit.rect;
    }
    if (lastTrigger && performance.now() - lastTrigger.time < 3000) {
      if (lastTrigger.el && lastTrigger.el.isConnected && !lastTrigger.el.closest('.modal') || (lastTrigger.el && lastTrigger.el.closest('.modal') !== modal)) {
        const r = lastTrigger.el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) return r;
      }
      return lastTrigger.rect;
    }
    return null;
  }

  function cancelAnim(el) {
    if (el && el._cardAnim) {
      try { el._cardAnim.cancel(); } catch (e) {}
      el._cardAnim = null;
    }
  }

  function buildOpenFrames(cardRect, originRect) {
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const hasOrigin = Boolean(
      originRect &&
      originRect.width > 4 &&
      originRect.height > 4 &&
      originRect.right > -40 &&
      originRect.left < vw + 40 &&
      originRect.bottom > -40 &&
      originRect.top < vh + 40
    );

    let dx = 0;
    let dy = 52;
    let sx0 = 0.80;
    let sy0 = 0.80;
    let tiltPeak = -2.4;
    let arcLift = 22;
    let arcLat = 0;

    if (hasOrigin) {
      const ocx = originRect.left + originRect.width / 2;
      const ocy = originRect.top + originRect.height / 2;
      const mcx = cardRect.left + cardRect.width / 2;
      const mcy = cardRect.top + cardRect.height / 2;
      dx = ocx - mcx;
      dy = ocy - mcy;

      const rawSx = clamp(originRect.width / Math.max(cardRect.width, 1), 0.22, 0.94);
      const rawSy = clamp(originRect.height / Math.max(cardRect.height, 1), 0.22, 0.94);
      const avgS = clamp((rawSx + rawSy) * 0.5, 0.28, 0.88);
      sx0 = lerp(avgS, rawSx, 0.42);
      sy0 = lerp(avgS, rawSy, 0.42);

      const dist = Math.hypot(dx, dy);
      arcLift = clamp(dist * 0.11 + 14, 14, 34);
      // Slight lateral bow so straight diagonals feel gracefully curved
      arcLat = Math.abs(dx) > 24 ? -Math.sign(dx) * clamp(Math.abs(dx) * 0.08, 4, 22) : -8;
      // Organic tilt peaking counter-clockwise from left/bottom or mirrored from far right
      tiltPeak = dx > 48 ? clamp(dx * 0.011, 1.8, 3.2) : -clamp(Math.max(Math.abs(dx) * 0.011, 2.3), 2.3, 3.2);
    }

    const STEPS = 24;
    const frames = [];
    for (let i = 0; i <= STEPS; i++) {
      const t = i / STEPS;
      // Smooth exponential deceleration (silky lift, zero snap at settle)
      const p = 1 - Math.pow(1 - t, 4.15);
      // Bell-shaped organic curve for arc & tilt (starts gentle, peaks mid-flight, settles flat at 0)
      const bow = Math.sin(Math.PI * Math.pow(t, 0.72)) * Math.pow(1 - t, 0.85);
      const tiltShape = 0.14 * (1 - p) + 0.92 * bow;

      const x = dx * (1 - p) + arcLat * bow;
      const y = dy * (1 - p) - arcLift * bow;
      // Aspect normalises early so inner text stays sharp and distortion-free
      const aspectT = clamp(p * 1.35, 0, 1);
      const uniformS = lerp(sx0 * 0.5 + sy0 * 0.5, 1, p);
      const sx = lerp(lerp(sx0, uniformS, aspectT), 1, p);
      const sy = lerp(lerp(sy0, uniformS, aspectT), 1, p);
      const rz = tiltPeak * tiltShape;

      frames.push({
        offset: t,
        opacity: 1,
        transform:
          `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) ` +
          `rotate(${rz.toFixed(2)}deg) ` +
          `scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`
      });
    }
    frames[STEPS] = {
      offset: 1,
      opacity: 1,
      transform: 'translate3d(0px, 0px, 0) rotate(0deg) scale(1, 1)'
    };
    return { frames, hasOrigin };
  }

  function buildCloseFrames(cardRect, originRect) {
    let dx = 0;
    let dy = 34;
    let endS = 0.84;
    let tiltPeak = 1.6;
    let arcLift = 12;

    if (originRect && originRect.width > 4 && originRect.height > 4) {
      const ocx = originRect.left + originRect.width / 2;
      const ocy = originRect.top + originRect.height / 2;
      const mcx = cardRect.left + cardRect.width / 2;
      const mcy = cardRect.top + cardRect.height / 2;
      dx = (ocx - mcx) * 0.78;
      dy = (ocy - mcy) * 0.78;
      const sx = clamp(originRect.width / Math.max(cardRect.width, 1), 0.34, 0.92);
      const sy = clamp(originRect.height / Math.max(cardRect.height, 1), 0.34, 0.92);
      endS = clamp((sx + sy) * 0.5, 0.38, 0.88);
      tiltPeak = dx > 36 ? -2.0 : 2.0;
      arcLift = 14;
    }

    const STEPS = 16;
    const frames = [];
    for (let i = 0; i <= STEPS; i++) {
      const t = i / STEPS;
      const p = 1 - Math.pow(1 - t, 2.75);
      const bow = Math.sin(Math.PI * t);
      const x = dx * p;
      const y = dy * p - arcLift * bow * 0.55;
      const s = lerp(1, endS, p);
      const rz = tiltPeak * bow * 0.75;
      const op = clamp(1 - Math.pow(t, 1.8), 0, 1);

      frames.push({
        offset: t,
        opacity: op,
        transform:
          `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) ` +
          `rotate(${rz.toFixed(2)}deg) ` +
          `scale(${s.toFixed(4)}, ${s.toFixed(4)})`
      });
    }
    return frames;
  }

  function animateOpen(modal) {
    const card = modal.querySelector(CARD_SEL);
    if (!card || reduced() || typeof card.animate !== 'function') return;

    cancelAnim(card);

    // Measure resting centered geometry cleanly and ensure SVG liquid glass filter is ready on frame 1
    const prevTransform = card.style.transform;
    card.style.transform = 'none';
    if (window.Liquid && window.Liquid.refreshCard) window.Liquid.refreshCard(card);
    const cardRect = card.getBoundingClientRect();
    card.style.transform = prevTransform;

    if (!cardRect || cardRect.width <= 0 || cardRect.height <= 0) return;

    const originRect = resolveOriginRect(modal);
    modal._lastOriginRect = originRect;

    const { frames } = buildOpenFrames(cardRect, originRect);
    const anim = card.animate(frames, {
      duration: 620,
      easing: 'linear',
      fill: 'none'
    });
    card._cardAnim = anim;
    anim.onfinish = () => { if (card._cardAnim === anim) card._cardAnim = null; };
    anim.oncancel = () => { if (card._cardAnim === anim) card._cardAnim = null; };
  }

  function animateClose(modal) {
    const card = modal.querySelector(CARD_SEL);
    if (!card || reduced() || typeof card.animate !== 'function') return;

    cancelAnim(card);
    const cardRect = card.getBoundingClientRect();
    if (!cardRect || cardRect.width <= 0 || cardRect.height <= 0) return;

    const originRect = resolveOriginRect(modal) || modal._lastOriginRect;
    const frames = buildCloseFrames(cardRect, originRect);
    const anim = card.animate(frames, {
      duration: 360,
      easing: 'linear',
      fill: 'none'
    });
    card._cardAnim = anim;
    anim.onfinish = () => { if (card._cardAnim === anim) card._cardAnim = null; };
    anim.oncancel = () => { if (card._cardAnim === anim) card._cardAnim = null; };
    modal._cardOrigin = null;
  }

  // Observe every .modal for classList.add('open') / classList.remove('open')
  const observed = new WeakSet();
  function watchModal(modal) {
    if (!modal || observed.has(modal)) return;
    observed.add(modal);
    const mo = new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.attributeName !== 'class') continue;
        const wasOpen = (m.oldValue || '').split(/\s+/).includes('open');
        const isOpen = modal.classList.contains('open');
        if (!wasOpen && isOpen) animateOpen(modal);
        else if (wasOpen && !isOpen) animateClose(modal);
      }
    });
    mo.observe(modal, { attributes: true, attributeFilter: ['class'], attributeOldValue: true });
  }

  function scanModals(node) {
    if (!node || node.nodeType !== 1) return;
    if (node.matches && node.matches('.modal')) watchModal(node);
    if (node.querySelectorAll) node.querySelectorAll('.modal').forEach(watchModal);
  }

  function init() {
    scanModals(document.body);
    const bodyObserver = new MutationObserver((muts) => {
      muts.forEach((m) => m.addedNodes.forEach(scanModals));
    });
    bodyObserver.observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // Explicit helper for async flows (e.g. openStreakModal after Firestore fetch)
  // or inline sheets (.yt-sheet, .yt-watch-main)
  window.CardAnim = {
    markOrigin(modal, triggerEl) {
      if (!modal) return;
      if (triggerEl && triggerEl.getBoundingClientRect) {
        const rect = triggerEl.getBoundingClientRect();
        modal._cardOrigin = { el: triggerEl, rect };
      } else {
        modal._cardOrigin = null;
      }
    },
    animateCard(el, originEl) {
      if (!el || reduced() || typeof el.animate !== 'function') return;
      cancelAnim(el);
      const cardRect = el.getBoundingClientRect();
      if (!cardRect || cardRect.width <= 0 || cardRect.height <= 0) return;
      const originRect =
        originEl && originEl.getBoundingClientRect
          ? originEl.getBoundingClientRect()
          : (lastTrigger && performance.now() - lastTrigger.time < 2500 ? lastTrigger.rect : null);
      const { frames } = buildOpenFrames(cardRect, originRect);
      const anim = el.animate(frames, { duration: 560, easing: 'linear', fill: 'none' });
      el._cardAnim = anim;
      anim.onfinish = () => { if (el._cardAnim === anim) el._cardAnim = null; };
    }
  };
})();
