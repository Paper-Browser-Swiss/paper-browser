function tabDropSlot(x) {
  const strip = document.getElementById('tabs');
  const track = strip.getBoundingClientRect();
  const rows = [...strip.children].map((row) => ({ id: Number(row.dataset.tabId), box: row.getBoundingClientRect() }));
  const before = rows.find(({ box }) => x < box.left + box.width / 2);
  const edge = before?.box.left ?? rows.at(-1)?.box.right ?? track.left;
  return { before: before?.id ?? null, x: Math.min(Math.max(edge, track.left), Math.max(track.left + 2, track.right - 2)) };
}

function createTabMotion(strip, send, restore) {
  const springs = new Map();
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const tabbar = strip.closest('.tabbar');
  let frame;
  let lastFrame;
  let drag;
  const marker = document.getElementById('tab-drop-marker');
  window.paper.onTabDropPreview((x) => {
    marker.hidden = x === null;
    if (x !== null) marker.style.left = tabDropSlot(x).x + 'px';
  });

  const place = (row, offset) => { row.style.translate = offset ? `${offset}px` : ''; };
  const left = (row) => strip.getBoundingClientRect().left + row.offsetLeft - strip.scrollLeft;
  const capture = () => new Map([...strip.children].map((row) => [row, row.getBoundingClientRect().left]));

  function step(now) {
    const elapsed = Math.min((now - (lastFrame ?? now - 16)) / 1000, .032);
    lastFrame = now;
    for (const [row, spring] of springs) {
      for (let remaining = elapsed; remaining > 0;) {
        const dt = Math.min(remaining, .008);
        spring.velocity -= (430 * spring.offset + 36 * spring.velocity) * dt;
        spring.offset += spring.velocity * dt;
        remaining -= dt;
      }
      if (!row.isConnected || reducedMotion.matches || (Math.abs(spring.offset) < .2 && Math.abs(spring.velocity) < 4)) {
        place(row, 0);
        springs.delete(row);
      } else place(row, spring.offset);
    }
    frame = springs.size ? requestAnimationFrame(step) : undefined;
    if (!frame) lastFrame = undefined;
  }

  function settle(row, offset, velocity = 0) {
    if (reducedMotion.matches || (Math.abs(offset) <= .2 && Math.abs(velocity) < 4)) {
      springs.delete(row);
      place(row, 0);
      return;
    }
    springs.set(row, { offset, velocity });
    place(row, offset);
    frame ||= requestAnimationFrame(step);
  }

  function animateFrom(previous) {
    for (const [row, oldLeft] of previous) {
      if (row.parentElement !== strip || (row === drag?.row && drag.active)) continue;
      settle(row, oldLeft - left(row), springs.get(row)?.velocity);
    }
  }

  function finish(cancel = false) {
    const current = drag;
    if (!current) return;
    drag = undefined;
    const { row, active, windowDrag, id, lastTime, velocity, offset } = current;
    row.classList.remove('dragging', 'detaching');
    if (windowDrag) {
      place(row, 0);
      send('tab-window-drag-end', { id, focus: !cancel });
    } else if (active && row.isConnected) {
      settle(row, offset, !cancel && performance.now() - lastTime < 65 ? velocity : 0);
      if (cancel) restore();
      else {
        const before = row.nextElementSibling?.dataset.tabId;
        send('reorder', { id, before: before ? Number(before) : null });
      }
    }
  }

  strip.addEventListener('pointerdown', (event) => {
    const select = event.target.closest('.tab-select');
    if (!select || drag || event.button !== 0 || !event.isPrimary) return;
    const row = select.closest('.tab');
    const box = row.getBoundingClientRect();
    drag = { row, id: Number(row.dataset.tabId), pointer: event.pointerId, x: event.clientX, y: event.clientY,
      grabX: event.clientX - box.left, grabY: event.clientY - box.top, lastTime: performance.now(),
      lastX: event.clientX, velocity: 0, offset: 0 };
    select.setPointerCapture(event.pointerId);
  });

  strip.addEventListener('pointermove', (event) => {
    if (!drag || drag.pointer !== event.pointerId) return;
    if (!(event.buttons & 1)) return finish(true);
    if (drag.windowDrag) return;
    const { row, x, y, grabX, grabY, id } = drag;
    if (!drag.active) {
      if (Math.hypot(event.clientX - x, event.clientY - y) < 6) return;
      const onlyTab = strip.children.length === 1;
      if (onlyTab && event.pointerType !== 'mouse') return;
      drag.active = true;
      springs.delete(row);
      strip.setPointerCapture(event.pointerId);
      if (onlyTab) {
        drag.windowDrag = true;
        place(row, 0);
        send('tab-window-drag', { id, grabX: x, grabY: y, moveWindow: true });
        return;
      }
      row.classList.add('dragging');
    }
    const bounds = tabbar.getBoundingClientRect();
    if (event.pointerType === 'mouse' && (event.clientY < bounds.top - 24 || event.clientY > bounds.bottom + 22 ||
        event.clientX < bounds.left - 32 || event.clientX > bounds.right + 32)) {
      drag.windowDrag = true;
      row.classList.add('detaching');
      send('tab-window-drag', { id, grabX, grabY });
      return;
    }
    const track = strip.getBoundingClientRect();
    if (strip.scrollWidth > strip.clientWidth) {
      if (event.clientX < track.left + 22) strip.scrollLeft -= 12;
      else if (event.clientX > track.right - 22) strip.scrollLeft += 12;
    }
    const desired = event.clientX - grabX;
    const center = desired + row.offsetWidth / 2;
    const before = [...strip.children].find((other) => other !== row && center < left(other) + other.offsetWidth / 2) || null;
    if (before !== row.nextElementSibling) {
      const previous = capture();
      strip.insertBefore(row, before);
      animateFrom(previous);
    }
    const now = performance.now();
    const delta = Math.max(now - drag.lastTime, 8);
    const velocity = (event.clientX - drag.lastX) * 1000 / delta;
    drag.velocity = Math.max(-1200, Math.min(1200, drag.velocity * .4 + velocity * .6));
    drag.lastTime = now;
    drag.lastX = event.clientX;
    drag.offset = Math.max(track.left, Math.min(track.right - row.offsetWidth, desired)) - left(row);
    place(row, drag.offset);
  });

  strip.addEventListener('pointerup', (event) => { if (drag?.pointer === event.pointerId) finish(); });
  strip.addEventListener('pointercancel', (event) => { if (drag?.pointer === event.pointerId) finish(true); });
  strip.addEventListener('lostpointercapture', (event) => {
    if (drag?.pointer === event.pointerId && (!drag.active || event.target === strip)) finish(true);
  });
  window.addEventListener('blur', () => finish(true));
  window.paper.onTabWindowDragFailed(() => finish(true));
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && drag?.active) {
      event.preventDefault();
      finish(true);
    }
  });

  return { capture, animateFrom, reordering: () => drag?.active && !drag.windowDrag };
}
