// Isolated frame world. No page API, polling or collection during normal browsing.
const { ipcRenderer } = require('electron');

if (location.protocol === 'http:' || location.protocol === 'https:') {
  const youtube = /(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname);
  const advert = player => youtube && player.closest('.ad-showing, .ad-interrupting');
  const players = () => [...document.querySelectorAll('video, audio')];
  const identity = player => {
    // Object URLs are regenerated for Media Source players such as YouTube.
    const source = URL.parse(player.currentSrc);
    return source && ['http:', 'https:'].includes(source.protocol)
      ? (source.origin + source.pathname).slice(0, 2048) : '';
  };

  ipcRenderer.on('paper:capture-update', () => {
    const saved = [];
    for (const [index, player] of players().entries()) {
      if (player.srcObject || player.ended || player.error || advert(player) || !player.readyState ||
          !Number.isFinite(player.duration) || !(player.duration > 0) ||
          (player.paused && player.currentTime === 0 && !player.played.length)) continue;
      saved.push({ index, kind: player.localName, source: identity(player), duration: player.duration,
        time: player.currentTime, playing: !player.paused, rate: player.playbackRate,
        muted: player.muted, volume: player.volume });
      if (saved.length === 32) break;
    }
    // Also support apps that scroll inside a panel instead of scrolling the window.
    // Only match by a stable, unique element ID. Never read field values.
    const panels = [];
    for (const node of document.querySelectorAll('main[id], div[id], section[id], article[id], [role="main"][id]')) {
      if (node === document.scrollingElement || node.id.length > 128 || (!node.scrollTop && !node.scrollLeft) ||
          node.isContentEditable || document.getElementById(node.id) !== node) continue;
      panels.push({ id: node.id, x: node.scrollLeft, y: node.scrollTop });
      if (panels.length === 12) break;
    }
    ipcRenderer.send('paper:update-state', { players: saved, panels,
      scroll: scrollX || scrollY ? { x: scrollX, y: scrollY } : undefined });
  });

  ipcRenderer.once('paper:restore-update', (_event, state) => {
    if (state.address !== location.href) return;
    let { scroll, panels = [], players: pending = [] } = state;
    const applied = new WeakSet();
    const settling = new Map();
    const input = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    const stop = () => {
      clearInterval(timer);
      clearTimeout(deadline);
      for (const type of input) window.removeEventListener(type, cancel, true);
      window.removeEventListener('pagehide', stop);
      window.removeEventListener('canplay', retry, true);
      window.removeEventListener('volumechange', retry, true);
      window.removeEventListener('play', retry, true);
      document.removeEventListener('visibilitychange', retry);
      settling.clear();
    };
    function cancel(event) { if (event.isTrusted) stop(); }
    function position(node, { x, y }) {
      if (!node) return false;
      node.scrollTo({ left: x, top: y, behavior: 'instant' });
      return Math.abs((node === window ? scrollX : node.scrollLeft) - x) <= 1 &&
        Math.abs((node === window ? scrollY : node.scrollTop) - y) <= 1;
    }
    function resume(saved, list) {
      const candidate = list[saved.index];
      if (candidate && candidate.localName === saved.kind && !candidate.srcObject && !candidate.readyState &&
          candidate.preload === 'none' && saved.source && !advert(candidate)) candidate.preload = 'metadata';
      const matches = player => player && !applied.has(player) && !player.srcObject && !advert(player) &&
        player.localName === saved.kind && !player.error && player.readyState >= 1 &&
        Math.abs(player.duration - saved.duration) < 1 && identity(player) === saved.source;
      const player = matches(candidate) ? candidate : saved.source && list.find(matches);
      if (!player) return false;
      try {
        if (!saved.playing && !player.paused) player.pause();
        player.muted = saved.muted;
        player.volume = saved.volume;
        player.playbackRate = saved.rate;
        player.currentTime = saved.time;
        if (saved.playing && player.paused) player.play().catch(() => {});
        // Some players (notably YouTube) apply their own volume and autoplay
        // preferences just after metadata. Yield immediately to user input.
        settling.set(player, { saved, until: performance.now() + 1800 });
        applied.add(player);
        return true;
      } catch { return false; }
    }
    function retry() {
      if (state.address !== location.href) return stop();
      for (const [player, entry] of settling) {
        const { saved } = entry;
        if (!player.isConnected || player.ended || player.error || advert(player) ||
            identity(player) !== saved.source || Math.abs(player.duration - saved.duration) >= 1) {
          settling.delete(player);
          continue;
        }
        if (saved.muted && !player.muted) player.muted = true;
        if (!saved.playing && !player.paused) player.pause();
        if (player.volume !== saved.volume) player.volume = saved.volume;
        if (player.playbackRate !== saved.rate) player.playbackRate = saved.rate;
        if (performance.now() >= entry.until) {
          // Chromium may defer a silent video until its tab becomes visible.
          if (saved.playing && player.paused) {
            if (document.hidden) continue;
            player.play().catch(() => {});
          }
          if (!player.seeking && (player.currentTime < saved.time - 1 ||
              (!saved.playing && Math.abs(player.currentTime - saved.time) > 0.03))) player.currentTime = saved.time;
          settling.delete(player);
        }
      }
      if (scroll && position(window, scroll)) scroll = undefined;
      panels = panels.filter(panel => !position(document.getElementById(panel.id), panel));
      if (pending.length) {
        const list = players();
        pending = pending.filter(saved => !resume(saved, list));
      }
      if (!scroll && !pending.length && !panels.length && !settling.size) stop();
    }
    // Players, embeds and large layouts often arrive well after DOMContentLoaded.
    const timer = setInterval(retry, 300);
    const deadline = setTimeout(stop, 30_000);
    for (const type of input) window.addEventListener(type, cancel, { capture: true, passive: true });
    window.addEventListener('pagehide', stop);
    window.addEventListener('canplay', retry, true);
    window.addEventListener('volumechange', retry, true);
    window.addEventListener('play', retry, true);
    document.addEventListener('visibilitychange', retry);
    retry();
  });
}
