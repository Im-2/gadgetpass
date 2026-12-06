// Scroll and load motion. CSS does the animating (transform and opacity only, see styles.css);
// this file only adds the `is-in` class at the right moment and drives the hero parallax.
// Timing and easing live in styles.css (:root --ease, --dur-*, --stagger).

declare global {
  // also declared in vite-env.d.ts
  interface Window {
    __motion?: boolean;
  }
}

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function show(el: Element) {
  el.classList.add('is-in');
}

/** A group reveals all its [data-reveal] children together (their --i gives the stagger). */
function reveal(target: Element) {
  if (target.hasAttribute('data-group')) {
    target.querySelectorAll('[data-reveal]').forEach(show);
    // the hero photo wrapper carries the settle scale class too
  }
  if (target.hasAttribute('data-reveal')) show(target);
  target.classList.add('is-in');
}

export function initReveal(root: ParentNode = document) {
  const targets = [...root.querySelectorAll<Element>('[data-group]:not([data-on-load]), [data-reveal]:not([data-in-group])')].filter(
    (el) => !el.closest('[data-group]') || el.hasAttribute('data-group'),
  );
  if (reduced() || !('IntersectionObserver' in window)) {
    targets.forEach(reveal);
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        // reveal when entering, or if it is already above the viewport (anchor jump): animate once only
        if (e.isIntersecting || e.boundingClientRect.top < 0) {
          reveal(e.target);
          io.unobserve(e.target);
        }
      }
    },
    { threshold: 0.18, rootMargin: '0px 0px -6% 0px' },
  );
  targets.forEach((t) => io.observe(t));
}

/** Hero on load: lines, button, then the photo (order comes from --i in the markup). */
export async function initHeroLoad() {
  const hero = document.querySelector<HTMLElement>('[data-on-load]');
  if (!hero) return;
  if (reduced()) return reveal(hero);
  const img = hero.querySelector('img');
  // wait for the photo (but never longer than 600 ms) so it drifts in instead of popping in
  if (img && !img.complete) {
    await Promise.race([img.decode().catch(() => undefined), new Promise((r) => setTimeout(r, 600))]);
  }
  requestAnimationFrame(() => requestAnimationFrame(() => reveal(hero)));
}

/** Sticky nav: a light blur and a thin border once the page has moved. */
export function initNav() {
  const nav = document.querySelector<HTMLElement>('.nav');
  if (!nav) return;
  const update = () => nav.classList.toggle('is-stuck', window.scrollY > 8);
  update();
  window.addEventListener('scroll', update, { passive: true });
}

/** Hero photo moves slower than the page and eases out as the hero leaves. Desktop only. */
export function initParallax() {
  const hero = document.querySelector<HTMLElement>('.hero');
  const layer = document.querySelector<HTMLElement>('.hero__parallax');
  if (!hero || !layer || reduced()) return;
  const wide = window.matchMedia('(min-width: 900px)');
  const RATE = 0.14; // how much slower than the page
  let ticking = false;
  const frame = () => {
    ticking = false;
    if (!wide.matches) {
      layer.style.transform = '';
      layer.style.opacity = '';
      return;
    }
    const y = Math.max(0, window.scrollY);
    const h = hero.offsetHeight || 1;
    if (y > h * 1.2) return;
    const t = Math.min(1, y / h);
    const fade = 1 - t * t * 0.85; // eases out as the hero leaves
    layer.style.transform = `translate3d(0, ${(y * RATE).toFixed(1)}px, 0)`;
    layer.style.opacity = fade.toFixed(3);
  };
  window.addEventListener(
    'scroll',
    () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(frame);
      }
    },
    { passive: true },
  );
  wide.addEventListener('change', frame);
  frame();
}

/** FAQ: smooth open and close on native <details> (works without JS; this only adds the animation). */
export function initFaq() {
  document.querySelectorAll<HTMLDetailsElement>('.faq__item').forEach((d) => {
    const summary = d.querySelector('summary');
    const panel = d.querySelector<HTMLElement>('.faq__a');
    if (!summary || !panel) return;
    summary.addEventListener('click', (ev) => {
      ev.preventDefault();
      if (reduced()) {
        d.open = !d.open;
        d.classList.toggle('is-open', d.open);
        return;
      }
      if (!d.open) {
        d.open = true;
        void panel.offsetHeight; // start from the collapsed state, then ease open
        d.classList.add('is-open');
      } else {
        d.classList.remove('is-open');
        const done = () => {
          if (!d.classList.contains('is-open')) d.open = false;
        };
        panel.addEventListener('transitionend', done, { once: true });
        setTimeout(done, 900);
      }
    });
  });
}

export function initMotion() {
  window.__motion = true;
  initNav();
  initReveal();
  initFaq();
}
