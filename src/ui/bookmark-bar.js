(() => {
  const bar = document.getElementById('bookmark-bar');
  const slot = document.getElementById('bookmark-slot');
  const marker = document.getElementById('bookmark-drop-marker');
  const send = (name, value) => window.paper.action(name, value);
  let bookmarks = [];
  bar.addEventListener('wheel', (event) => {
    if (event.ctrlKey || event.shiftKey || event.deltaX || bar.scrollWidth <= bar.clientWidth) return;
    event.preventDefault();
    bar.scrollLeft += event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 24 : 1);
  }, { passive: false });
  let drag;
  let frame;
  let suppressClick = false;

  new ResizeObserver(([entry]) => send('bookmark-bar-height', Math.round(entry.contentRect.height))).observe(slot);

  function move(item, anchor, before) {
    send('reorder-bookmark', { id: item.dataset.bookmarkId, anchor: anchor.dataset.bookmarkId, before });
  }

  function dropTarget() {
    const bounds = bar.getBoundingClientRect();
    if (drag.x < bounds.left || drag.x >= bounds.right || drag.y < bounds.top || drag.y >= bounds.bottom) return;
    const others = [...bar.children].filter((item) => item !== drag.item);
    const before = others.find((item) => {
      const box = item.getBoundingClientRect();
      return drag.x < box.left + box.width / 2;
    });
    const anchor = before || others.at(-1);
    const edge = anchor.getBoundingClientRect();
    const x = (before ? edge.left : edge.right) - bounds.left;
    return { anchor, before: Boolean(before), x: Math.max(2, Math.min(bounds.width - 2, x + (before ? -2 : 2))) };
  }

  function preview() {
    frame = undefined;
    const bounds = bar.getBoundingClientRect();
    let target = dropTarget();
    if (target) {
      const step = drag.x < bounds.left + 20 ? -10 : drag.x > bounds.right - 20 ? 10 : 0;
      const previous = bar.scrollLeft;
      bar.scrollLeft += step;
      if (bar.scrollLeft !== previous) {
        target = dropTarget();
        frame = requestAnimationFrame(preview);
      }
    }
    const offset = Math.max(bounds.left, Math.min(bounds.right - drag.item.offsetWidth, drag.x - drag.grab));
    const left = bounds.left + drag.item.offsetLeft - bar.scrollLeft;
    drag.item.style.translate = (offset - left) + 'px';
    marker.hidden = !target;
    if (target) marker.style.left = target.x + 'px';
  }

  function finish(target) {
    if (!drag) return;
    const { item, pointer, active } = drag;
    drag = undefined;
    if (!active) return;
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    marker.hidden = true;
    bar.classList.remove('reordering');
    item.classList.remove('dragging');
    item.style.translate = '';
    if (bar.hasPointerCapture(pointer)) bar.releasePointerCapture(pointer);
    suppressClick = true;
    if (target) move(item, target.anchor, target.before);
  }

  bar.addEventListener('pointerdown', (event) => {
    suppressClick = false;
    const item = event.target.closest('.bookmark-item');
    if (drag || !item || bar.children.length < 2 || !event.isPrimary || event.button !== 0) return;
    drag = { item, pointer: event.pointerId, startX: event.clientX, grab: event.clientX - item.getBoundingClientRect().left };
  });
  bar.addEventListener('pointermove', (event) => {
    if (drag?.pointer !== event.pointerId) return;
    if (!(event.buttons & 1)) return finish();
    if (!drag.active) {
      if (Math.abs(event.clientX - drag.startX) < 6) return;
      drag.active = true;
      bar.setPointerCapture(event.pointerId);
      bar.classList.add('reordering');
      drag.item.classList.add('dragging');
    }
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (frame === undefined) preview();
  });
  bar.addEventListener('pointerleave', () => { if (!drag?.active) finish(); });
  bar.addEventListener('pointercancel', (event) => { if (drag?.pointer === event.pointerId) finish(); });
  bar.addEventListener('lostpointercapture', (event) => {
    if (drag?.pointer === event.pointerId && event.target === bar) finish();
  });
  bar.addEventListener('pointerup', (event) => {
    if (drag?.pointer !== event.pointerId) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    finish(drag.active ? dropTarget() : undefined);
  });
  bar.addEventListener('click', (event) => {
    if (suppressClick && event.detail) {
      suppressClick = false;
      event.stopImmediatePropagation();
    }
  }, true);
  window.addEventListener('blur', () => finish());
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && drag?.active) {
      event.preventDefault();
      finish();
    }
  });
  bar.addEventListener('keydown', (event) => {
    const item = event.target.closest('.bookmark-item');
    if (!item || !event.shiftKey || event.ctrlKey || event.altKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    const before = event.key === 'ArrowLeft';
    const anchor = before ? item.previousElementSibling : item.nextElementSibling;
    if (!anchor) return;
    event.preventDefault();
    move(item, anchor, before);
  });

  function bookmarkButton(entry) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'bookmark-item';
    item.dataset.bookmarkId = entry.id;
    item.title = entry.title + '\n' + entry.url;
    item.addEventListener('click', () => send('open-favorite', entry.id));
    item.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      if (!drag?.active) send('bookmark-menu', entry.id);
    });
    const label = document.createElement('span');
    label.className = 'bookmark-label';
    label.dir = 'auto';
    label.textContent = entry.title;
    item.append(window.paperLibrary.bookmarkIcon(entry), label);
    return item;
  }

  let visibleItems = [];
  window.paper.onState((state) => {
    if (state.bookmarks) visibleItems = state.bookmarks;
    const shown = Boolean(state.toolbarBookmarks && visibleItems.length);
    if (!shown) finish();
    bar.inert = !shown;
    slot.classList.toggle('open', shown);
    if (!shown) return;
    const next = visibleItems;
    if (next.length === bookmarks.length && next.every(({ id, title, url, icon }, index) => {
      const old = bookmarks[index];
      return id === old.id && title === old.title && url === old.url && icon === old.icon;
    })) return;
    finish();
    const focused = document.activeElement?.dataset.bookmarkId;
    const scroll = bar.scrollLeft;
    bookmarks = next;
    bar.replaceChildren(...next.map(bookmarkButton));
    bar.scrollLeft = scroll;
    if (focused) [...bar.children].find((item) => item.dataset.bookmarkId === focused)?.focus();
  });
})();
