// Intro / loading screen (3 seconds). Shared by every page - include it SYNCHRONOUSLY in <head>.
//
//   0.00 - 0.65s  the big club logo pops in at the middle of the screen
//   0.65 - 1.30s  it slides to the side while "PEARL / GAVEL CLUB" is written out next to it
//   1.55 - 2.30s  logo + wordmark, as one piece, fly to the top-left corner and shrink to the exact resting
//                 position they have in the top nav bar (measured cleanly with nav locked at y = 0)
//   2.10 - 2.70s  the nav bar materializes cleanly around the docked logo
//   2.15 - 3.00s  the loading cover opens up from the logo like an iris and the website is revealed
//
// Skipped when the visitor turned on "reduced motion" in the site settings. It also does not replay when you
// move between pages of the site (only on first visit / reload) - set SKIP_INTERNAL to false to always play.
(function () {
  'use strict';
  var SKIP_INTERNAL = true;
  var root = document.documentElement;
  var BACKDROPS = {
    dark: 'radial-gradient(900px 640px at 8% -12%, #06658f 0%, rgba(6,101,143,0) 62%),' +
          'radial-gradient(780px 620px at 97% -2%, #01787e 0%, rgba(1,120,126,0) 58%),#014165',
    light: 'radial-gradient(1000px 640px at 4% -14%, #d2e5fc 0%, rgba(210,229,252,0) 62%),' +
           'radial-gradient(820px 600px at 100% -6%, #dbeafd 0%, rgba(219,234,253,0) 58%),' +
           'linear-gradient(180deg,#f1f7ff 0%,#e4eefb 100%)',
    glass: 'radial-gradient(900px 640px at 8% -12%, #0a7cae 0%, rgba(10,124,174,0) 62%),' +
           'radial-gradient(780px 620px at 97% -2%, #1766c4 0%, rgba(23,102,196,0) 58%),' +
           'radial-gradient(1100px 820px at 50% 118%, #0a3f88 0%, rgba(10,63,136,0) 66%),' +
           'linear-gradient(180deg,#01375a,#012a45)',
    'glass-light': 'radial-gradient(900px 640px at 8% -12%, #7fd0ff 0%, rgba(127,208,255,0) 62%),' +
                   'radial-gradient(780px 620px at 97% -2%, #5aa2ff 0%, rgba(90,162,255,0) 58%),' +
                   'radial-gradient(1100px 820px at 50% 118%, #2f78d0 0%, rgba(47,120,208,0) 66%),' +
                   'linear-gradient(180deg,#1d86c6,#0f5f9e)'
  };
  var themeKey = root.dataset.theme === 'glass' && root.dataset.glassTone === 'light'
    ? 'glass-light'
    : (BACKDROPS[root.dataset.theme] ? root.dataset.theme : 'dark');

  var playIntro = root.dataset.motion !== 'reduced';
  if (playIntro) {
    try {
      var navEntry = performance.getEntriesByType('navigation')[0];
      var navType = navEntry ? navEntry.type : 'navigate';
      if (navType === 'back_forward') playIntro = false;
      if (playIntro && SKIP_INTERNAL && navType === 'navigate' && document.referrer &&
          new URL(document.referrer).origin === location.origin) playIntro = false;
    } catch (e) { /* play it */ }
  }
  if (playIntro && (!document.head || !root.animate)) playIntro = false;

  if (!playIntro) {
    if (!document.head) return;
    var hStyle = document.createElement('style');
    hStyle.textContent =
      'html.pgc-hydrating{background:' + BACKDROPS[themeKey] + '!important;background-attachment:fixed!important;min-height:100%}' +
      'html.pgc-hydrating body{opacity:0!important}' +
      'html.pgc-hydrating *,html.pgc-hydrating *::before,html.pgc-hydrating *::after{animation-play-state:paused!important}';
    root.classList.add('pgc-hydrating');
    document.head.appendChild(hStyle);
    var hydrated = false;
    var finishHydrate = function () {
      if (hydrated) return;
      hydrated = true;
      root.classList.remove('pgc-hydrating');
      if (hStyle && hStyle.parentNode) hStyle.remove();
    };
    window.__pgcHydrated = finishHydrate;
    document.addEventListener('DOMContentLoaded', finishHydrate, { once: true });
    window.addEventListener('pageshow', finishHydrate, { once: true });
    setTimeout(finishHydrate, 700);
    return;
  }

  var T_REVEAL = 2150, T_REVEAL_LEN = 850, T_PLAY = 2150, T_HANDOFF = 2350, T_END = 3000;
  var EASE_OUT = 'cubic-bezier(.16,1,.3,1)', EASE_IO = 'cubic-bezier(.65,0,.35,1)';

  /* ------------------------------------------------------------ cover (shown immediately: no flash of site) */
  root.classList.add('pgc-loading');
  var style = document.createElement('style');
  style.textContent =
    'html.pgc-loading{overflow:hidden!important}' +
    // hold the page\'s own entrance animations until the reveal starts
    'html.pgc-loading:not(.pgc-play) *,html.pgc-loading:not(.pgc-play) *::before,html.pgc-loading:not(.pgc-play) *::after{animation-play-state:paused!important}' +
    // keep the nav stationary at y=0 and opacity:1 so the iris wipes cleanly across live glass without jitter or backdrop-filter pops
    'html.pgc-loading .nav{animation:none!important;transform:none!important;opacity:1!important}' +
    // the real nav brand keeps its place but stays invisible until the flying copy has docked, then swaps atomically
    'html.pgc-loading:not(.pgc-brand) .nav .brand,html.pgc-loading:not(.pgc-brand) header .brand{visibility:hidden!important}' +
    '@property --pgc-r{syntax:"<length>";inherits:false;initial-value:0px}' +
    '#pgc-loader{position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483000;pointer-events:none;overflow:hidden}' +
    '#pgc-loader .pgc-bg{position:absolute;left:0;top:0;right:0;bottom:0;pointer-events:auto;--pgc-r:0px;--pgc-x:0px;--pgc-y:0px;' +
    'background:' + BACKDROPS[themeKey] + ';' +
    '-webkit-mask-image:radial-gradient(circle at var(--pgc-x) var(--pgc-y),transparent calc(var(--pgc-r) - 90px),#000 var(--pgc-r));' +
    'mask-image:radial-gradient(circle at var(--pgc-x) var(--pgc-y),transparent calc(var(--pgc-r) - 90px),#000 var(--pgc-r))}' +
    '#pgc-loader .pgc-gw{position:absolute;left:0;top:0}' +
    '#pgc-loader .pgc-g{position:absolute;left:0;top:0;display:flex;align-items:center;white-space:nowrap;transform-origin:0 0;will-change:transform;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}' +
    '#pgc-loader .pgc-lw{position:relative;flex:none}' +
    '#pgc-loader .pgc-lw img{display:block;width:100%;height:100%;border-radius:50%;object-fit:cover}' +
    '#pgc-loader .pgc-ring{position:absolute;left:0;top:0;right:0;bottom:0;border-radius:50%;opacity:0;pointer-events:none}' +
    '#pgc-loader .pgc-tx{display:flex;flex-direction:column}' +
    '#pgc-loader .pgc-tx>*{display:block}';
  document.head.appendChild(style);

  var overlay = document.createElement('div');
  overlay.id = 'pgc-loader';
  overlay.setAttribute('aria-hidden', 'true');
  var bg = document.createElement('div');
  bg.className = 'pgc-bg';
  overlay.appendChild(bg);
  root.appendChild(overlay);

  var cleaned = false, timers = [];
  function cleanup() {
    if (cleaned) return;
    cleaned = true;
    timers.forEach(clearTimeout);
    var nav = document.querySelector('.nav') || document.querySelector('header');
    if (nav) nav.style.animation = 'none';
    overlay.remove(); style.remove();
    root.classList.remove('pgc-loading', 'pgc-play', 'pgc-brand');
  }
  timers.push(setTimeout(cleanup, 9000));                 // failsafe: never trap the visitor behind the cover

  /* ------------------------------------------------------------ wait for the real nav brand (the dock target) */
  function brandOf() { return document.querySelector('.nav .brand') || document.querySelector('header .brand'); }
  function brandReady() {
    var b = brandOf();
    return !!(b && b.querySelector('.brand-logo') && b.querySelector('.brand-text strong') && b.querySelector('.brand-text span') &&
      (b.nextElementSibling || document.readyState !== 'loading'));
  }
  var started = false;
  function go() {
    if (started || cleaned) return;
    started = true;
    var b = brandOf();
    if (!b) { fallbackReveal(); return; }
    var img = b.querySelector('.brand-logo');
    var assets = [];
    try {
      if (document.fonts) {
        if (document.fonts.load) {
          assets.push(
            document.fonts.load('600 16px Outfit'),
            document.fonts.load('500 16px Outfit'),
            document.fonts.load('400 16px Outfit')
          );
        }
        if (document.fonts.ready) assets.push(document.fonts.ready);
      }
      var probe = new Image();
      probe.src = img.currentSrc || img.src;
      if (probe.decode) assets.push(probe.decode());
    } catch (e) { /* ignore */ }
    var settle = Promise.all(assets.map(function (p) { return Promise.resolve(p).catch(function () {}); }));
    Promise.race([settle, new Promise(function (r) { setTimeout(r, 700); })]).then(function () {
      if (!cleaned) {
        requestAnimationFrame(function () {
          if (!cleaned) { try { play(b); } catch (e) { fallbackReveal(); } }
        });
      }
    });
  }
  var mo = new MutationObserver(function () { if (brandReady()) { mo.disconnect(); go(); } });
  mo.observe(root, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', function () { mo.disconnect(); go(); });
  setTimeout(function () { mo.disconnect(); go(); }, 1500);
  if (brandReady()) { mo.disconnect(); go(); }

  // no usable nav brand on this page: just fade the cover away
  function fallbackReveal() {
    root.classList.add('pgc-play');
    bg.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 600, delay: 300, fill: 'both' });
    timers.push(setTimeout(cleanup, 950));
  }

  /* ------------------------------------------------------------ the show */
  function play(brand) {
    var cs = getComputedStyle;
    var num = function (v) { return parseFloat(v) || 0; };
    var imgR = brand.querySelector('.brand-logo');
    var strongR = brand.querySelector('.brand-text strong');
    var subR = brand.querySelector('.brand-text span');
    var bcs = cs(brand), icss = cs(imgR), scs = cs(strongR), ucs = cs(subR);
    var vw = window.innerWidth, vh = window.innerHeight;
    var logoPx = num(icss.width) || 34;

    var g = document.createElement('div'), lw = document.createElement('div'), ring = document.createElement('div');
    var logo = document.createElement('img'), tx = document.createElement('div');
    var l1 = document.createElement('strong'), l2 = document.createElement('span');
    var gw = document.createElement('div');
    gw.className = 'pgc-gw';
    g.className = 'pgc-g'; lw.className = 'pgc-lw'; ring.className = 'pgc-ring'; tx.className = 'pgc-tx';
    logo.src = imgR.currentSrc || imgR.src; logo.alt = ''; logo.draggable = false;
    l1.textContent = strongR.textContent; l2.textContent = subR.textContent;
    lw.appendChild(ring); lw.appendChild(logo); tx.appendChild(l1); tx.appendChild(l2);
    g.appendChild(lw); g.appendChild(tx);
    gw.appendChild(g);
    overlay.appendChild(gw);
    var subShown = ucs.display !== 'none';                           // the nav hides the 2nd line on very narrow phones
    if (!subShown) tx.removeChild(l2);

    // lay the group out at scale S (real font sizes, so it stays razor sharp), measure, and pick S to fit the screen
    var light = themeKey === 'light';
    function layout(S) {
      g.style.gap = (num(bcs.columnGap) * S) + 'px';
      lw.style.width = lw.style.height = (logoPx * S) + 'px';
      logo.style.boxShadow = light ? '0 0 0 ' + S + 'px rgba(18,52,74,.1),0 ' + (4 * S) + 'px ' + (12 * S) + 'px rgba(18,52,74,.18)'
                                   : '0 0 ' + (12 * S) + 'px rgba(140,225,255,.35)';
      ring.style.border = Math.max(1.5, S * .8) + 'px solid ' + scs.color;
      [[l1, scs], [l2, ucs]].forEach(function (p) {
        var el = p[0], c = p[1];
        // each line keeps ITS OWN line-height (as in the real nav), otherwise the wordmark sits higher / looser than the real one
        var lh = c.lineHeight === 'normal' ? 'normal' : (num(c.lineHeight) * S) + 'px';
        el.style.fontFamily = c.fontFamily; el.style.fontWeight = c.fontWeight;
        el.style.fontSize = (num(c.fontSize) * S) + 'px';
        el.style.letterSpacing = (num(c.letterSpacing) * S) + 'px';
        el.style.textTransform = c.textTransform; el.style.color = c.color;
        el.style.lineHeight = lh;
      });
      l2.style.marginTop = (num(ucs.marginTop) * S) + 'px';
    }
    layout(1);
    var natW = g.offsetWidth || 160;
    var S = Math.max(1.2, Math.min(3, (vw * 0.84) / natW, (vh * 0.3) / logoPx));
    layout(S);
    var W = g.offsetWidth, Hh = g.offsetHeight, L = logoPx * S;

    // keyframe positions (measured directly from the stationary resting nav so docking lands with subpixel precision)
    var ax = vw / 2 - L / 2, ay = vh / 2 - Hh / 2;                 // A: logo alone, dead centre
    var bx = (vw - W) / 2, by = ay;                                 // B: logo + wordmark, centred as a whole
    var r = brand.getBoundingClientRect();
    var ir = imgR.getBoundingClientRect();
    var docked = r.width > 0 && r.height > 0 && ir.width > 0;
    var cx = ir.left, cy = ir.top - (Hh - L) / (2 * S);             // C: exact top-left of real logo + brand
    var ox = ir.left + (ir.width / 2), oy = ir.top + (ir.height / 2);
    if (!docked) { cx = 14; cy = 12; ox = 34; oy = 30; }

    var tf = function (x, y, s) { return 'translate3d(' + x.toFixed(2) + 'px,' + y.toFixed(2) + 'px,0) scale(' + s + ')'; };
    g.animate([
      { transform: tf(ax, ay, 1), offset: 0 },
      { transform: tf(ax, ay, 1), offset: 650 / 2300, easing: EASE_OUT },
      { transform: tf(bx, by, 1), offset: 1300 / 2300 },
      { transform: tf(bx, by, 1), offset: 1550 / 2300, easing: EASE_IO },
      { transform: tf(cx, cy, 1 / S), offset: 1 }
    ], { duration: 2300, fill: 'both' });

    // 1 - the logo pops in, with a ring of light rippling out of it
    logo.animate([{ opacity: 0, transform: 'scale(.3)', filter: 'blur(8px)' }, { opacity: 1, transform: 'scale(1)', filter: 'blur(0)' }],
      { duration: 700, easing: 'cubic-bezier(.34,1.56,.64,1)', fill: 'both' });
    ring.animate([{ opacity: .55, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.9)' }],
      { duration: 900, delay: 150, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'both' });

    // 2 - the wordmark is written out beside the logo, line by line
    tx.animate([{ clipPath: 'inset(-25% 100% -25% 0)' }, { clipPath: 'inset(-25% -6% -25% 0)' }],
      { duration: 700, delay: 650, easing: EASE_OUT, fill: 'both' });
    [l1, l2].forEach(function (el, i) {
      el.animate([{ opacity: 0, transform: 'translateX(' + (-26 * S) + 'px)' }, { opacity: 1, transform: 'translateX(0)' }],
        { duration: 700, delay: 650 + i * 110, easing: EASE_OUT, fill: 'both' });
    });

    // 4 - the website is revealed: the cover opens like an iris from the logo
    var R = Math.hypot(Math.max(ox, vw - ox), Math.max(oy, vh - oy)) + 100;
    bg.style.setProperty('--pgc-x', ox + 'px'); bg.style.setProperty('--pgc-y', oy + 'px');
    bg.animate([{ '--pgc-r': '0px' }, { '--pgc-r': R + 'px' }],
      { duration: T_REVEAL_LEN, delay: T_REVEAL, easing: 'cubic-bezier(.6,.02,.2,1)', fill: 'both' });
    bg.animate([{ opacity: 1 }, { opacity: 1, offset: .72 }, { opacity: 0 }],
      { duration: T_REVEAL_LEN, delay: T_REVEAL, easing: 'linear', fill: 'both' });
    if (!docked) g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 400, delay: T_REVEAL, fill: 'both' });

    // Atomic same-frame handoff once the flying copy has landed AND the nav has finished fading in
    timers.push(setTimeout(function () {
      requestAnimationFrame(function () {
        if (cleaned) return;
        root.classList.add('pgc-brand');
        gw.style.visibility = 'hidden';
      });
    }, T_HANDOFF));

    timers.push(setTimeout(function () { root.classList.add('pgc-play'); }, T_PLAY));   // release page animations & fade nav in
    timers.push(setTimeout(cleanup, T_END + 30));
  }
})();
