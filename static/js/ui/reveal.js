/* ══════════════════════════════════════════════════════════════════════════════
   YT TRACKER — CINEMA SCROLL & REVEAL ENGINE (reveal.js)
   Handles Scroll-Triggered Text Masks, Progressive Text Illumination, Hero Parallax,
   Scroll Progress Bar, and Spotlight Card Tracking across #canvasBody & Window.
   ══════════════════════════════════════════════════════════════════════════════ */

const Reveal = (() => {
  let observer = null;
  let scrollBound = false;
  let pointerBound = false;
  let rafId = 0;

  const REVEAL_SELECTOR = '.reveal, .rev, .reveal-card, .scroll-text';

  const getScroller = () => {
    const body = document.getElementById('canvasBody');
    if (body && body.scrollHeight > body.clientHeight + 4) return body;
    return window;
  };

  const revealAllImmediately = () => {
    document.querySelectorAll(REVEAL_SELECTOR).forEach((el) => {
      el.classList.add('is-visible', 'in');
    });
    document.querySelectorAll('.scroll-fill-text').forEach((el) => {
      el.style.setProperty('--fill-p', '100%');
    });
  };

  const updateScrollEffects = () => {
    rafId = 0;
    const scroller = getScroller();
    const isWindow = scroller === window;
    const scrollTop = isWindow ? window.scrollY : scroller.scrollTop;
    const scrollHeight = isWindow
      ? document.documentElement.scrollHeight - window.innerHeight
      : scroller.scrollHeight - scroller.clientHeight;
    const progress = scrollHeight > 0 ? Math.min(1, Math.max(0, scrollTop / scrollHeight)) : 0;

    const bar = document.getElementById('scrollProgressBar');
    if (bar) {
      bar.style.setProperty('--scroll-p', progress.toFixed(4));
    }

    // Subtle hero backdrop parallax
    const py = Math.min(48, scrollTop * 0.14);
    document.querySelectorAll('.cinema-hero-bg').forEach((bg) => {
      bg.style.setProperty('--py', `${py.toFixed(1)}px`);
    });

    // Progressive text fill illumination as user scrolls
    const vh = isWindow ? window.innerHeight : scroller.clientHeight;
    const topOffset = isWindow ? 0 : scroller.getBoundingClientRect().top;
    document.querySelectorAll('.scroll-fill-text').forEach((el) => {
      const rect = el.getBoundingClientRect();
      const relTop = rect.top - topOffset;
      const start = vh * 0.92;
      const end = vh * 0.35;
      const raw = (start - relTop) / Math.max(1, start - end);
      const pct = Math.round(Math.min(1, Math.max(0.22, raw)) * 100);
      el.style.setProperty('--fill-p', `${pct}%`);
    });
  };

  const scheduleScrollUpdate = () => {
    if (!rafId) rafId = requestAnimationFrame(updateScrollEffects);
  };

  const bindGlobalEvents = () => {
    if (!scrollBound) {
      scrollBound = true;
      const body = document.getElementById('canvasBody');
      if (body) body.addEventListener('scroll', scheduleScrollUpdate, { passive: true });
      window.addEventListener('scroll', scheduleScrollUpdate, { passive: true });
      window.addEventListener('resize', scheduleScrollUpdate, { passive: true });
    }
    if (!pointerBound) {
      pointerBound = true;
      document.addEventListener('pointermove', (e) => {
        const card = e.target.closest?.('.spot-card');
        if (!card) return;
        const rect = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${(e.clientX - rect.left).toFixed(1)}px`);
        card.style.setProperty('--my', `${(e.clientY - rect.top).toFixed(1)}px`);
      }, { passive: true });
    }
  };

  const init = () => {
    if (observer) observer.disconnect();
    bindGlobalEvents();

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion || !('IntersectionObserver' in window)) {
      revealAllImmediately();
      updateScrollEffects();
      return;
    }

    const scroller = getScroller();
    const root = scroller === window ? null : scroller;
    const rootRect = root ? root.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };

    observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible', 'in');
            observer.unobserve(entry.target);
          }
        });
      },
      { root, threshold: 0.04, rootMargin: '0px 0px -24px 0px' }
    );

    const targets = document.querySelectorAll(
      '.reveal:not(.is-visible), .rev:not(.in), .reveal-card:not(.is-visible), .scroll-text:not(.is-visible)'
    );

    targets.forEach((el) => {
      const r = el.getBoundingClientRect();
      // Reveal above-the-fold items via rAF on initial render so stagger plays smoothly without waiting
      if (r.top < rootRect.bottom - 10 && r.bottom > rootRect.top) {
        requestAnimationFrame(() => el.classList.add('is-visible', 'in'));
      } else {
        observer.observe(el);
      }
    });

    scheduleScrollUpdate();
  };

  window.addEventListener('hashchange', () => setTimeout(init, 60));
  document.addEventListener('DOMContentLoaded', init);

  return { init, refreshScroll: scheduleScrollUpdate };
})();

window.Reveal = Reveal;
window.setupScrollReveal = Reveal.init;
