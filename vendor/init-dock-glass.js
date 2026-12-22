import { createGlass } from './vaso-core.js';

const REDUCED_MOTION = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function initDockGlass() {
  const dock = document.getElementById('floating-dock');
  if (!dock || dock.dataset.vasoPillInit === 'true') return;
  dock.dataset.vasoPillInit = 'true';

  // Ensure the dock has NO overflow clipping and hosts the sliding Vaso pill
  const pill = document.createElement('div');
  pill.className = 'dock-vaso-pill';
  pill.setAttribute('aria-hidden', 'true');
  pill.style.position = 'absolute';
  pill.style.pointerEvents = 'none';
  pill.style.top = '3px';
  pill.style.left = '0px';
  pill.style.height = '38px';
  pill.style.borderRadius = '19px';
  dock.insertBefore(pill, dock.firstChild);

  let glass = null;
  try {
    glass = createGlass(pill, {
      width: 80,
      height: 38,
      radius: 19,
      depth: 1.4,
      blur: 0.1,
      dispersion: 0.5,
      specular: 0.75
    });
  } catch (err) {
    console.warn('Vaso pill init failed:', err);
  }

  dock.classList.add('has-vaso-pill');

  const items = Array.from(dock.querySelectorAll('.dock-item[data-nav]'));
  if (!items.length) return;

  function measureItem(el) {
    const dockRect = dock.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return {
      left: r.left - dockRect.left - dock.clientLeft,
      width: r.width
    };
  }

  function getActiveItem() {
    return dock.querySelector('.dock-item.is-active') || items[0];
  }

  // Spring physics state
  const initM = measureItem(getActiveItem());
  let x = initM.left;
  let w = initM.width;
  let vx = 0;
  let vw = 0;
  let targetX = x;
  let targetW = w;
  let rafId = null;
  let lastTs = 0;

  function applyGeometry(stretch) {
    const s = Math.max(0, Math.min(36, stretch));
    const baseH = 38;
    const width = w + s;
    const height = baseH - Math.min(4, s * 0.14);
    const radius = height / 2;
    const depth = 1.4 + s * 0.04;
    const pillX = x - s * 0.5;
    const top = (dock.clientHeight - height) / 2;

    pill.style.left = pillX.toFixed(2) + 'px';
    pill.style.top = top.toFixed(2) + 'px';
    pill.style.width = width.toFixed(2) + 'px';
    pill.style.height = height.toFixed(2) + 'px';
    pill.style.borderRadius = radius.toFixed(2) + 'px';

    if (glass) {
      glass.update({
        width,
        height,
        radius,
        depth,
        blur: 0.1
      });
    }
  }

  function step(now) {
    const dt = Math.min(0.032, (now - lastTs) / 1000 || 0.016);
    lastTs = now;

    if (REDUCED_MOTION) {
      x = targetX;
      w = targetW;
      vx = 0;
      vw = 0;
      applyGeometry(0);
      rafId = null;
      return;
    }

    // Crisp liquid spring (slight bounce on settle)
    const stiffness = 290;
    const damping = 24;

    const ax = (targetX - x) * stiffness - vx * damping;
    const aw = (targetW - w) * stiffness - vw * damping;

    vx += ax * dt;
    vw += aw * dt;
    x += vx * dt;
    w += vw * dt;

    // Velocity-driven stretch matching user's exact Vaso pill formula
    const stretch = Math.abs(vx) * 0.032;
    applyGeometry(stretch);

    const settled =
      Math.abs(targetX - x) < 0.2 &&
      Math.abs(targetW - w) < 0.2 &&
      Math.abs(vx) < 2 &&
      Math.abs(vw) < 2;

    if (settled) {
      x = targetX;
      w = targetW;
      vx = 0;
      vw = 0;
      applyGeometry(0);
      rafId = null;
    } else {
      rafId = requestAnimationFrame(step);
    }
  }

  function moveTo(el, instant) {
    if (!el) return;
    const m = measureItem(el);
    targetX = m.left;
    targetW = m.width;

    if (instant || REDUCED_MOTION) {
      x = targetX;
      w = targetW;
      vx = 0;
      vw = 0;
      applyGeometry(0);
      return;
    }

    if (!rafId) {
      lastTs = performance.now();
      rafId = requestAnimationFrame(step);
    }
  }

  // Initial snap
  applyGeometry(0);

  // Lock out intermediate IntersectionObserver jumps during smooth scrolling
  let lockedUntil = 0;
  let scrollSettleTimer = null;

  function unlockAfterScroll() {
    clearTimeout(scrollSettleTimer);
    scrollSettleTimer = setTimeout(() => {
      lockedUntil = 0;
      window.sfDockLockUntil = 0;
    }, 120);
  }

  window.addEventListener('scroll', () => {
    if (performance.now() < lockedUntil) unlockAfterScroll();
  }, { passive: true });
  window.addEventListener('scrollend', () => {
    lockedUntil = 0;
    window.sfDockLockUntil = 0;
    clearTimeout(scrollSettleTimer);
  }, { passive: true });

  function setDockActive(target) {
    items.forEach((it) => {
      const active = it === target;
      it.classList.toggle('is-active', active);
      if (active) it.setAttribute('aria-current', 'true');
      else it.removeAttribute('aria-current');
    });
  }

  // Move on click in one smooth unbroken arc (zero bounce through middle sections)
  dock.querySelectorAll('.dock-item').forEach((item) => {
    item.addEventListener('click', () => {
      if (item.hasAttribute('data-nav')) {
        lockedUntil = performance.now() + 1100;
        window.sfDockLockUntil = lockedUntil;
        unlockAfterScroll();
        setDockActive(item);
      }
      moveTo(item, false);
    });
  });

  // Follow IntersectionObserver scroll-active class changes only when not mid-click-scroll
  const mo = new MutationObserver(() => {
    if (performance.now() < lockedUntil) return;
    const active = getActiveItem();
    if (active) moveTo(active, false);
  });
  items.forEach((item) => mo.observe(item, { attributes: true, attributeFilter: ['class'] }));

  // Re-measure cleanly on resize & font load
  window.addEventListener('resize', () => moveTo(getActiveItem(), true), { passive: true });
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => moveTo(getActiveItem(), true));
  }

  window.sfDockGlass = glass;
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initDockGlass);
} else {
  initDockGlass();
}
