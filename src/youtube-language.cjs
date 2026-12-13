function useOriginalYouTubeLanguage(allowTitleLookups) {
  const youtubeHosts = ['youtube.com', 'www.youtube.com', 'm.youtube.com'];
  if (location.hostname === 'music.youtube.com') return;

  const validId = (id) => typeof id === 'string' && /^[\w-]{11}$/.test(id) ? id : '';
  function videoId(url) {
    if (url.pathname === '/watch') return validId(url.searchParams.get('v'));
    return validId(/^\/(?:shorts|live|embed)\/([^/]+)\/?$/.exec(url.pathname)?.[1]);
  }

  function isOriginal(track) {
    if (track?.isOriginal === true) return true;
    const data = typeof track?.id === 'string' && track.id.split(';')[1];
    if (!data || data.length > 1024) return false;
    try {
      return atob(data.replaceAll('-', '+').replaceAll('_', '/')).includes('acont\x12\x08original');
    } catch { return false; }
  }

  const selectedVideos = new WeakMap();
  const playerSelector = '#movie_player, #shorts-player, #c4-player';
  function selectOriginalAudio(player) {
    if (!player || player.classList.contains('ad-showing')) return;
    try {
      const id = validId(player.getVideoData?.()?.video_id);
      const expected = videoId(new URL(location.href));
      if (!id || (expected && id !== expected) || selectedVideos.get(player) === id) return;
      const current = player.getAudioTrack?.();
      const tracks = player.getAvailableAudioTracks?.();
      if (!current || !Array.isArray(tracks)) return;
      if (isOriginal(current)) {
        selectedVideos.set(player, id);
        return;
      }
      const original = tracks.find(isOriginal);
      if (!original || typeof player.setAudioTrack !== 'function') return;
      if (original.id !== current.id) player.setAudioTrack(original);
      selectedVideos.set(player, id);
    } catch { /* The player can be replaced during a navigation. */ }
  }

  const checkPlayers = () => document.querySelectorAll(playerSelector).forEach(selectOriginalAudio);
  let audioRetry;
  function checkNewVideo() {
    clearTimeout(audioRetry);
    let checks = 0;
    const check = () => {
      checkPlayers();
      if (++checks < 8) audioRetry = setTimeout(check, 180 + checks * 70);
    };
    check();
  }
  for (const event of ['yt-navigate-finish', 'yt-page-data-updated', 'yt-player-updated']) {
    document.addEventListener(event, checkNewVideo);
  }
  for (const event of ['loadedmetadata', 'playing']) {
    document.addEventListener(event, ({ target }) => {
      if (target.tagName === 'VIDEO') selectOriginalAudio(target.closest(playerSelector));
    }, true);
  }
  checkNewVideo();

  if (!allowTitleLookups || !youtubeHosts.includes(location.hostname)) return;
  const titleOrigin = location.hostname === 'm.youtube.com' && !location.port ? 'https://www.youtube.com' : location.origin;
  const titles = new Map();
  let pending = 0;
  function originalTitle(id) {
    if (!id || titles.has(id) || pending >= 3) return titles.get(id);
    if (titles.size >= 256) titles.delete(titles.keys().next().value);
    titles.set(id, '');
    pending++;
    const endpoint = new URL('/oembed', titleOrigin);
    endpoint.search = new URLSearchParams({ format: 'json', url: 'https://www.youtube.com/watch?v=' + id }).toString();
    void fetch(endpoint.href, { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
      signal: AbortSignal.timeout(5000) }).then(async (response) => {
      if (!response.ok) return;
      const { title } = await response.json();
      if (typeof title === 'string' && title.trim() && title.length <= 512) titles.set(id, title);
    }).catch(() => {}).finally(() => {
      pending--;
      scheduleTitles();
    });
  }

  const cardSelector = [
    'a#video-title[href]', 'a#video-title-link[href]', 'a.yt-lockup-metadata-view-model__title[href]',
    'a.yt-lockup-metadata-view-model-wiz__title[href]', 'a.ytLockupMetadataViewModelTitle[href]',
    'a.ytLockupMetadataViewModelWizTitle[href]', 'a.shortsLockupViewModelHostEndpoint[href]',
  ].join(',');
  const watchTitleSelector = 'ytd-watch-metadata h1 yt-formatted-string, #watch-headline-title, ' +
    'ytm-slim-video-metadata-renderer h1, ytd-reel-video-renderer[is-active] #video-title';
  // YouTube retains references to the nodes it renders. Replacing textContent
  // on a container detaches those nodes and can break the next video transition.
  function setTitleText(label, title) {
    if (label.textContent === title) return true;
    const text = label.firstChild;
    if (!text) label.append(document.createTextNode(title));
    else if (text.nodeType === Node.TEXT_NODE && !text.nextSibling) text.data = title;
    else return false; // Leave rich titles with links, emoji or badges intact.
    return true;
  }

  function updateHeading(heading, id, title) {
    // The URL often changes a second before the watch page changes videos.
    // In particular a cached recommendation must not rewrite the outgoing h1.
    const owner = heading.closest('ytd-watch-flexy, ytd-reel-video-renderer');
    if (owner && owner.getAttribute('video-id') !== id) return;
    const label = heading.querySelector('yt-formatted-string, .ytAttributedStringHost') || heading;
    if (title) setTitleText(label, title);
    // A late YouTube render can leave a populated formatted string hidden.
    if (label.localName === 'yt-formatted-string' && label.textContent.trim() &&
        (label.textContent === title || label.textContent === label.title)) label.removeAttribute('is-empty');
  }
  const visible = new Set();
  let titleUpdate;
  function scheduleTitles() {
    titleUpdate ??= setTimeout(() => {
      titleUpdate = undefined;
      const url = new URL(location.href);
      const id = videoId(url);
      const currentTitle = originalTitle(id);
      if (currentTitle) {
        const pageTitle = currentTitle + ' - YouTube';
        if (document.title !== pageTitle) document.title = pageTitle;
      }
      if (id) for (const heading of document.querySelectorAll(watchTitleSelector)) updateHeading(heading, id, currentTitle);
      for (const link of visible) {
        if (!link.isConnected) { visible.delete(link); continue; }
        const target = new URL(link.href, location.href);
        if (target.protocol !== 'https:' || !youtubeHosts.includes(target.hostname)) continue;
        const label = link.querySelector('yt-formatted-string, .yt-core-attributed-string, .ytAttributedStringHost, .shortsLockupViewModelHostMetadataTitle') || link;
        if (label === link && link.classList.contains('shortsLockupViewModelHostEndpoint')) continue;
        const title = originalTitle(videoId(target));
        if (!title) continue;
        const translated = label.textContent;
        if (translated !== title) {
          if (!setTitleText(label, title)) continue;
          const accessible = link.getAttribute('aria-label');
          if (translated && accessible?.includes(translated)) link.setAttribute('aria-label', accessible.replace(translated, title));
        }
        if (link.hasAttribute('title') && link.title !== title) link.title = title;
      }
    }, 160);
  }

  const seen = new WeakSet();
  const cards = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) visible.add(target);
      else visible.delete(target);
    }
    scheduleTitles();
  });
  function observeCard(link) {
    if (seen.has(link)) return;
    seen.add(link);
    cards.observe(link);
  }
  function forgetCard(link) {
    if (link.isConnected || !seen.delete(link)) return;
    cards.unobserve(link);
    visible.delete(link);
  }
  document.querySelectorAll(cardSelector).forEach(observeCard);
  new MutationObserver((changes) => {
    for (const { target, addedNodes, removedNodes } of changes) {
      if (target.matches?.(cardSelector)) observeCard(target);
      for (const node of addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        if (node.matches(cardSelector)) observeCard(node);
        node.querySelectorAll(cardSelector).forEach(observeCard);
      }
      for (const node of removedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE || node.isConnected) continue;
        forgetCard(node);
        node.querySelectorAll(cardSelector).forEach(forgetCard);
      }
    }
    scheduleTitles();
  }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true,
    attributeFilter: ['href', 'video-id', 'is-empty'] });
  document.addEventListener('yt-navigate-finish', scheduleTitles);
  scheduleTitles();
}

module.exports = { useOriginalYouTubeLanguage };
