const TAB_SWAP_OVERLAP = 0.55;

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
  let tabbarBounds;
  const preview = () => external ?? (drag?.active && !drag.windowDrag ? drag : undefined);
  const schedule = () => { frame ??= requestAnimationFrame(step); };
  const measureRight = () => {
    tabbarBounds = tabbar.getBoundingClientRect();
    return tabbarBounds.right - parseFloat(getComputedStyle(tabbar).paddingRight);
  };
  const controls = navigator.windowControlsOverlay;
  const invalidateLayout = () => {
    const current = preview();
    if (current) {
      current.layout = undefined;
      schedule();
    }
  };
  const reportDragRight = () => {
    stripRight = measureRight();
    send('tab-strip-right', stripRight);
    invalidateLayout();
  };
  new ResizeObserver(reportDragRight).observe(tabbar);
  new ResizeObserver(invalidateLayout).observe(strip);
  controls?.addEventListener('geometrychange', reportDragRight);

  function openDragSpace() {
    if (tabbar.classList.contains('dragging-tabs')) return;
    tabbar.classList.toggle('overflowing-tabs', strip.scrollWidth > strip.clientWidth);
    tabbar.classList.add('dragging-tabs');
  }

  function closeDragSpace() {
    if (!preview() && !springs.size) {
      tabbar.classList.remove('dragging-tabs', 'overflowing-tabs');
    }
  }

  const place = (row, offset) => { row.style.translate = offset ? `${offset}px` : ''; };
  const translation = (row) => Number.parseFloat(row.style.translate) || 0;
  const capture = () => new Map([...strip.children].map((row) => [row, row.getBoundingClientRect().left]));

  function step(now) {
    const elapsed = Math.min((now - (lastFrame ?? now - 16)) / 1000, .032);
    lastFrame = now;
    const current = preview();
    if (current?.pointerX !== undefined && (current.pending || current.scrolling || !current.layout)) slide(current, elapsed);
    for (const [row, spring] of springs) {
      for (let remaining = elapsed; remaining > 0;) {
        const dt = Math.min(remaining, .008);
        spring.velocity -= (430 * (spring.offset - spring.target) + 36 * spring.velocity) * dt;
        spring.offset += spring.velocity * dt;
        remaining -= dt;
      }
      if (!row.isConnected || reducedMotion.matches || (Math.abs(spring.offset - spring.target) < .2 && Math.abs(spring.velocity) < 4)) {
        place(row, row.isConnected ? spring.target : 0);
        springs.delete(row);
      } else place(row, spring.offset);
    }
    frame = springs.size || current?.scrolling ? requestAnimationFrame(step) : undefined;
    if (!frame) {
      lastFrame = undefined;
      closeDragSpace();
    }
  }

  function settle(row, offset, velocity = 0, target = 0) {
    if (reducedMotion.matches || (Math.abs(offset - target) <= .2 && Math.abs(velocity) < 4)) {
      springs.delete(row);
      place(row, target);
      return;
    }
    springs.set(row, { offset, velocity, target });
    place(row, offset);
    schedule();
  }

  function animateFrom(previous, releasedRow, velocity = 0) {
    invalidateLayout();
    const changes = [];
    for (const [row, oldLeft] of previous) {
      if (row.parentElement !== strip || row === external?.row || (row === drag?.row && drag.active)) continue;
      const left = row.getBoundingClientRect().left - translation(row);
      changes.push({ row, offset: oldLeft - left });
    }
    for (const { row, offset } of changes) settle(row, offset, row === releasedRow ? velocity : springs.get(row)?.velocity);
  }

  function settlePreview(current, commit, velocity = 0) {
    const { row, before } = current;
    const previous = capture();
    if (commit && row.parentElement === strip && before !== undefined &&
        (before === null || before.parentElement === strip) && before !== row.nextElementSibling) {
      strip.insertBefore(row, before);
    }
    animateFrom(previous, row, velocity);
    return row.nextElementSibling ? Number(row.nextElementSibling.dataset.tabId) : null;
  }

  function finish(cancel = false, escape = false) {
    const current = drag;
    if (!current) return;
    const { row, active, windowDrag, id, lastTime, velocity } = current;
    if (active && !windowDrag && !cancel && current.pointerX !== undefined) slide(current, 0);
    drag = undefined;
    row.classList.remove('dragging', 'detaching');
    if (windowDrag) {
      place(row, 0);
      send('tab-window-drag-end', { id, focus: !cancel, escape });
    } else if (active && row.isConnected) {
      const releaseVelocity = !cancel && performance.now() - lastTime < 65 ? velocity : 0;
      const before = settlePreview(current, !cancel, releaseVelocity);
      if (cancel) restore();
      else send('reorder', { id, before });
    }
    closeDragSpace();
  }

  function measureTabs(row) {
    const track = strip.getBoundingClientRect();
    const start = track.left - strip.scrollLeft;
    const tabs = [...strip.children].map((tab) => {
      const box = tab.getBoundingClientRect();
      return { tab, left: box.left - start - translation(tab), width: box.width };
    });
    const from = tabs.findIndex(({ tab }) => tab === row);
    if (from < 0) return;
    const moving = tabs[from];
    const last = tabs.at(-1);
    const maxScroll = Math.max(0, Math.ceil(last.left + last.width - track.width));
    // Remove the dragged tab from the slot calculation. The preview gap can then move independently of DOM order.
    const neighbors = tabs.filter(({ tab }) => tab !== row).map((other, index) =>
      ({ ...other, gapOffset: index >= from ? -moving.width : 0 }));
    return { from, moving, neighbors, trackLeft: track.left, maxScroll };
  }

  function slide(current, elapsed) {
    current.pending = false;
    current.scrolling = false;
    const { row, pointerX: x, grabX } = current;
    const layout = current.layout ??= measureTabs(row);
    if (!layout) return;
    const { from, moving, neighbors, trackLeft, maxScroll } = layout;
    const right = stripRight ?? measureRight();
    let scroll = strip.scrollLeft;
    if (elapsed && tabbar.classList.contains('overflowing-tabs')) {
      const direction = x < trackLeft + 22 ? -1 : x > right - 22 ? 1 : 0;
      const nextScroll = Math.min(maxScroll, Math.max(0, scroll + direction * 720 * elapsed));
      if (nextScroll !== scroll) {
        strip.scrollLeft = nextScroll;
        current.scrolling = strip.scrollLeft !== scroll;
        scroll = strip.scrollLeft;
      }
    }
    const width = moving.width;
    const draggedLeft = Math.max(trackLeft, Math.min(right - width, x - grabX));
    const draggedRight = draggedLeft + width;
    const start = trackLeft - scroll;
    const previousSlot = current.before === null ? neighbors.length : neighbors.findIndex(({ tab }) => tab === current.before);
    const gap = previousSlot < 0 ? from : previousSlot;
    const insertion = neighbors.findIndex((other, index) => {
      const left = start + other.left + other.gapOffset + (index >= gap ? width : 0);
      const overlap = Math.min(width, other.width) * TAB_SWAP_OVERLAP;
      return index >= gap ? draggedRight < left + overlap : draggedLeft <= left + other.width - overlap;
    });
    const slot = insertion < 0 ? neighbors.length : insertion;
    current.before = neighbors[slot]?.tab ?? null;
    for (const [index, other] of neighbors.entries()) {
      const target = other.gapOffset + (index >= slot ? width : 0);
      const spring = springs.get(other.tab);
      const offset = spring?.offset ?? translation(other.tab);
      if ((spring?.target ?? offset) !== target) settle(other.tab, offset, spring?.velocity, target);
    }
    place(row, draggedLeft - start - moving.left);
  }

  function queueSlide(current, x) {
    current.pointerX = x;
    current.pending = true;
    schedule();
  }

  function endExternalDrag(id) {
    if (id !== undefined) completedExternalId = Math.max(completedExternalId, id);
    if (!external || (id !== undefined && id !== Number(external.row.dataset.tabId))) return;
    const current = external;
    if (id !== undefined && current.pointerX !== undefined) slide(current, 0);
    external = undefined;
    current.row.classList.remove('dragging');
    const before = settlePreview(current, id !== undefined);
    closeDragSpace();
    return before;
  }

  window.paper.onDraggedTabPosition((position) => {
    if (!position) return endExternalDrag();
    if (position.id <= completedExternalId) return;
    const row = strip.querySelector(`[data-tab-id="${position.id}"]`);
    if (!row) return;
    if (external?.row !== row) {
      endExternalDrag();
      external = { row, grabX: position.grabX };
      springs.delete(row);
      openDragSpace();
      row.classList.add('dragging');
    }
    queueSlide(external, position.x);
  });

  strip.addEventListener('pointerdown', (event) => {
    const select = event.target.closest('.tab-select');
    if (!select || drag || external || event.button !== 0 || !event.isPrimary) return;
    const row = select.closest('.tab');
    const box = row.getBoundingClientRect();
    drag = { row, id: Number(row.dataset.tabId), pointer: event.pointerId, x: event.clientX, y: event.clientY,
      grabX: event.clientX - box.left, grabY: event.clientY - box.top, lastTime: performance.now(),
      lastX: event.clientX, velocity: 0 };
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
    const bounds = tabbarBounds ?? tabbar.getBoundingClientRect();
    if (event.pointerType === 'mouse' && (event.clientY < bounds.top - 24 || event.clientY > bounds.bottom + 22 ||
        event.clientX < bounds.left - 32 || event.clientX > bounds.right + 32)) {
      drag.windowDrag = true;
      row.classList.add('detaching');
      animateFrom(capture());
      closeDragSpace();
      send('tab-window-drag', { id, grabX, grabY });
      return;
    }
    queueSlide(drag, event.clientX);
    const now = performance.now();
    const delta = Math.max(now - drag.lastTime, 8);
    const velocity = (event.clientX - drag.lastX) * 1000 / delta;
    drag.velocity = Math.max(-1200, Math.min(1200, drag.velocity * .4 + velocity * .6));
    drag.lastTime = now;
    drag.lastX = event.clientX;
  });

  strip.addEventListener('pointerup', (event) => {
    if (drag?.pointer !== event.pointerId) return;
    drag.pointerX = event.clientX;
    finish();
  });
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
