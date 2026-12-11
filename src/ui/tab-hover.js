(() => {
  const strip = document.getElementById('tabs');
  const send = (value) => window.paper.action('tab-hover', value);
  let row;
  let timer;
  let shown = false;

  function dismiss(allowCard = false) {
    clearTimeout(timer);
    row = undefined;
    if (shown) send(allowCard ? 'leave' : null);
    shown = false;
  }

  function track(next) {
    if (row === next) return;
    if (!next) return dismiss(true);
    clearTimeout(timer);
    row = next;
    const show = () => {
      if (!row?.isConnected || strip.closest('.dragging-tabs')) return dismiss();
      shown = true;
      send({ id: Number(row.dataset.tabId), left: Math.round(row.getBoundingClientRect().left) });
    };
    if (shown) show();
    else timer = setTimeout(show, 450);
  }

  strip.addEventListener('pointerover', (event) => {
    if (event.pointerType === 'touch' || event.buttons) return;
    track(event.target.closest('.tab-close, .tab-audio') ? null : event.target.closest('.tab'));
  });
  strip.addEventListener('pointerleave', () => dismiss(true));
  strip.addEventListener('focusin', (event) => {
    if (event.target.matches('.tab-select:focus-visible')) track(event.target.closest('.tab'));
  });
  strip.addEventListener('focusout', () => dismiss());
  strip.addEventListener('scroll', () => dismiss());
  document.addEventListener('pointerdown', () => dismiss(), true);
  document.addEventListener('keydown', () => dismiss(), true);
  window.addEventListener('resize', () => dismiss());
  window.addEventListener('blur', () => dismiss());
})();
