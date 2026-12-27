// Shared mobile / tablet menu behaviour for the header on every page.
(function () {
  const nav = document.querySelector('header.nav');
  if (!nav) return;
  const inner = nav.querySelector('.nav-inner');
  const links = nav.querySelector('.nav-links');
  if (!inner || !links) return;

  let btn = nav.querySelector('.nav-toggle');
  if (!btn) {
    btn = document.createElement('button');
    btn.className = 'nav-toggle';
    btn.innerHTML = '<span></span><span></span>';
    inner.appendChild(btn);
  }
  btn.type = 'button';
  btn.setAttribute('aria-label', 'Menu');
  btn.setAttribute('aria-expanded', 'false');
  if (!links.id) links.id = 'navLinks';
  btn.setAttribute('aria-controls', links.id);

  const scrim = document.createElement('div');
  scrim.className = 'nav-scrim';
  document.body.appendChild(scrim);

  [...links.querySelectorAll('a')].forEach((a, i) => a.style.setProperty('--i', i));

  const wide = window.matchMedia('(min-width: 961px)');
  function setOpen(open) {
    links.classList.toggle('active', open);
    btn.classList.toggle('active', open);
    scrim.classList.toggle('show', open);
    btn.setAttribute('aria-expanded', String(open));
  }

  btn.addEventListener('click', (e) => { e.stopPropagation(); setOpen(!links.classList.contains('active')); });
  scrim.addEventListener('click', () => setOpen(false));
  links.addEventListener('click', (e) => { if (e.target.closest('a')) setOpen(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });
  document.addEventListener('click', (e) => { if (!nav.contains(e.target)) setOpen(false); });
  (wide.addEventListener ? wide.addEventListener.bind(wide, 'change') : wide.addListener.bind(wide))((e) => { if (e.matches) setOpen(false); });
  window.addEventListener('scroll', () => { if (links.classList.contains('active')) setOpen(false); }, { passive: true });
})();
