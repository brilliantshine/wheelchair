'use strict';
(() => {
  const $ = id => document.getElementById(id);
  function updateOverflowControls() {
    const wrap = $('stages-wrap');
    const scrollEl = $('stages-scroll');
    const bar = $('stages-overflow');
    const prevBtn = $('stages-prev');
    const nextBtn = $('stages-next');
    const fadeLeft = $('stages-fade-left');
    const fadeRight = $('stages-fade-right');
    const active = document.activeElement;
    const wide = window.matchMedia('(min-width: 900px)').matches;
    const visible = !wrap.hidden && wide;
    const maxScroll = visible ? Math.max(0, scrollEl.scrollWidth - scrollEl.clientWidth) : 0;
    const hasOverflow = visible && maxScroll > 1;
    bar.hidden = !hasOverflow;
    const atStart = !hasOverflow || scrollEl.scrollLeft <= 1;
    const atEnd = !hasOverflow || scrollEl.scrollLeft >= maxScroll - 1;
    prevBtn.disabled = atStart;
    nextBtn.disabled = atEnd;
    fadeLeft.hidden = atStart;
    fadeRight.hidden = atEnd;
    if (active === prevBtn || active === nextBtn) {
      if (wrap.hidden) $('features-heading')?.focus();
      else if (active.disabled || bar.hidden) {
        const other = active === prevBtn ? nextBtn : prevBtn;
        if (!bar.hidden && !other.disabled) other.focus();
        else scrollEl.focus();
      }
    }
  }

  function scrollStagesBy(direction) {
    const scrollEl = $('stages-scroll');
    const step = Math.max(220, Math.round(scrollEl.clientWidth * 0.65));
    scrollEl.scrollLeft += direction * step;
    updateOverflowControls();
  }

  $('stages-prev').addEventListener('click', () => scrollStagesBy(-1));
  $('stages-next').addEventListener('click', () => scrollStagesBy(1));
  $('stages-scroll').addEventListener('scroll', updateOverflowControls, { passive: true });
  window.addEventListener('resize', updateOverflowControls);
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(updateOverflowControls);
    ro.observe($('stages-scroll'));
    ro.observe($('groups'));
  }

  window.updateProjectOverflowControls = updateOverflowControls;
})();
