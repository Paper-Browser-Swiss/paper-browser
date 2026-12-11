const TAB_SWAP_OVERLAP = 0.7;

function tabDropSlot(x) {
  const strip = document.getElementById('tabs');
  const start = strip.getBoundingClientRect().left - strip.scrollLeft;
  const before = [...strip.children].find((row) => x < start + row.offsetLeft + row.offsetWidth / 2);
  return before ? Number(before.dataset.tabId) : null;
}

function createTabMotion(strip, send, restore) {
  const springs = new Map();
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const tabbar = strip.closest('.tabbar');
  let frame;
  let lastFrame;
  let drag;
  let external;
  let completedExternalId = 0;
  let stripRight;
  const measureRight = () => tabbar.getBoundingClientRect().right - parseFloat(getComputedStyle(tabbar).paddingRight);
  const controls = navigator.windowControlsOverlay;
  const reportDragRight = () => {
    stripRight = measureRight();
    send('tab-strip-right', stripRight);
  };
  new ResizeObserver(reportDragRight).observe(tabbar);
  controls?.addEventListener('geometrychange', reportDragRight);

  function openDragSpace() {
    if (tabbar.classList.contains('dragging-tabs')) return;
    tabbar.classList.toggle('overflowing-tabs', strip.scrollWidth > strip.clientWidth);
    tabbar.classList.add('dragging-tabs');
  }

  function closeDragSpace() {
    if (!external && !(drag?.active && !drag.windowDrag) && !springs.size) {
      tabbar.classList.remove('dragging-tabs', 'overflowing-tabs');
    }
  }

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
    if (!frame) {
      lastFrame = undefined;
      closeDragSpace();
    }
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
    const start = strip.getBoundingClientRect().left - strip.scrollLeft;
    const changes = [];
    for (const [row, oldLeft] of previous) {
      if (row.parentElement !== strip || row === external?.row || (row === drag?.row && drag.active)) continue;
      changes.push({ row, offset: oldLeft - start - row.offsetLeft });
    }
    for (const { row, offset } of changes) settle(row, offset, springs.get(row)?.velocity);
  }

  function finish(cancel = false, escape = false) {
    const current = drag;
    if (!current) return;
    drag = undefined;
    const { row, active, windowDrag, id, lastTime, velocity, offset } = current;
    row.classList.remove('dragging', 'detaching');
    if (windowDrag) {
      place(row, 0);
      send('tab-window-drag-end', { id, focus: !cancel, escape });
    } else if (active && row.isConnected) {
      settle(row, offset, !cancel && performance.now() - lastTime < 65 ? velocity : 0);
      if (cancel) restore();
      else {
        const before = row.nextElementSibling?.dataset.tabId;
        send('reorder', { id, before: before ? Number(before) : null });
      }
    }
    closeDragSpace();
  }

  function slide(current, x) {
    const { row, grabX } = current;
    const track = strip.getBoundingClientRect();
    const right = stripRight ?? measureRight();
    if (tabbar.classList.contains('overflowing-tabs')) {
      if (x < track.left + 22) strip.scrollLeft -= 12;
      else if (x > right - 22) strip.scrollLeft += 12;
    }
    const width = row.offsetWidth;
    const draggedLeft = Math.max(track.left, Math.min(right - width, x - grabX));
    const draggedRight = draggedLeft + width;
    const start = track.left - strip.scrollLeft;
    let before = null;
    let afterDraggedTab = false;
    for (const other of strip.children) {
      if (other === row) {
        afterDraggedTab = true;
        continue;
      }
      const otherLeft = start + other.offsetLeft;
      const otherWidth = other.offsetWidth;
      const overlap = Math.min(width, otherWidth) * TAB_SWAP_OVERLAP;
      const staysBefore = afterDraggedTab ? draggedRight < otherLeft + overlap :
        draggedLeft <= otherLeft + otherWidth - overlap;
      if (staysBefore) {
        before = other;
        break;
      }
    }
    const previous = before !== row.nextElementSibling && capture();
    if (previous) strip.insertBefore(row, before);
    current.offset = draggedLeft - left(row);
    if (previous) animateFrom(previous);
    place(row, current.offset);
  }

  function endExternalDrag(id) {
    if (id !== undefined) completedExternalId = Math.max(completedExternalId, id);
    if (!external || (id !== undefined && id !== Number(external.row.dataset.tabId))) return;
    const { row, offset } = external;
    external = undefined;
    row.classList.remove('dragging');
    if (row.isConnected) settle(row, offset);
    closeDragSpace();
    return row.nextElementSibling ? Number(row.nextElementSibling.dataset.tabId) : null;
  }

  window.paper.onDraggedTabPosition((position) => {
    if (!position) return endExternalDrag();
    if (position.id <= completedExternalId) return;
    const row = strip.querySelector(`[data-tab-id="${position.id}"]`);
    if (!row) return;
    if (external?.row !== row) {
      endExternalDrag();
      external = { row, grabX: position.grabX, offset: 0 };
      springs.delete(row);
      openDragSpace();
      row.classList.add('dragging');
    }
    slide(external, position.x);
  });

  strip.addEventListener('pointerdown', (event) => {
    const select = event.target.closest('.tab-select');
    if (!select || drag || external || event.button !== 0 || !event.isPrimary) return;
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
      openDragSpace();
      row.classList.add('dragging');
    }
    const bounds = tabbar.getBoundingClientRect();
    if (event.pointerType === 'mouse' && (event.clientY < bounds.top - 24 || event.clientY > bounds.bottom + 22 ||
        event.clientX < bounds.left - 32 || event.clientX > bounds.right + 32)) {
      drag.windowDrag = true;
      row.classList.add('detaching');
      closeDragSpace();
      send('tab-window-drag', { id, grabX, grabY });
      return;
    }
    slide(drag, event.clientX);
    const now = performance.now();
    const delta = Math.max(now - drag.lastTime, 8);
    const velocity = (event.clientX - drag.lastX) * 1000 / delta;
    drag.velocity = Math.max(-1200, Math.min(1200, drag.velocity * .4 + velocity * .6));
    drag.lastTime = now;
    drag.lastX = event.clientX;
  });

  strip.addEventListener('pointerup', (event) => { if (drag?.pointer === event.pointerId) finish(); });
  strip.addEventListener('pointercancel', (event) => { if (drag?.pointer === event.pointerId) finish(true); });
  strip.addEventListener('lostpointercapture', (event) => {
    if (drag?.pointer === event.pointerId && (!drag.active || event.target === strip)) finish(true);
  });
  window.addEventListener('blur', () => finish(true));
  window.paper.onTabWindowDragEnded(() => finish(true));
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && drag?.active) {
      event.preventDefault();
      finish(true, true);
    }
  });

  return { capture, animateFrom, endExternalDrag, reordering: () => external || (drag?.active && !drag.windowDrag) };
}
