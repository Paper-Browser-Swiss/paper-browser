const { t, setLanguage } = window.paperLanguage;
document.documentElement.dataset.platform = window.paper.platform;
const byId = (id) => document.getElementById(id);
const shortcutKey = () => window.paper.platform === 'darwin' ? '⌘' : t('Ctrl') + '+';
const address = byId('address');
const search = byId('search');
const tabs = byId('tabs');
const tabElements = new Map();
let formatCount;
const act = (name, value) => window.paper.action(name, value);
let currentState;
const clock = byId('start-clock');
let clockTimer;
function updateClock() {
  clearTimeout(clockTimer);
  const mode = currentState?.startClock;
  clock.hidden = !mode || byId('home').hidden;
  if (clock.hidden) return;
  const now = new Date();
  const twelve = mode === '12';
  clock.textContent = new Intl.DateTimeFormat(currentState.language, {
    hour: twelve ? 'numeric' : '2-digit', minute: '2-digit', hourCycle: twelve ? 'h12' : 'h23',
  }).format(now);
  clock.dateTime = now.toTimeString().slice(0, 5);
  if (!document.hidden) clockTimer = setTimeout(updateClock, 60_000 - now.getTime() % 60_000);
}
document.addEventListener('visibilitychange', updateClock);
let addressEdited = false;
let addressEditURL;
let displayedPrefix;
function tintAddressPrefix() {
  const prefix = !addressEdited && !currentState?.active.document &&
    /^(?:https?|paper):\/\//i.exec(address.value)?.[0];
  if (displayedPrefix === prefix) return;
  displayedPrefix = prefix;
  if (!prefix) {
    address.style.removeProperty('--prefix-width');
    address.removeAttribute('data-prefix');
    return;
  }
  const measure = document.createElement('canvas').getContext('2d');
  if (!measure) return;
  measure.font = getComputedStyle(address).font;
  address.style.setProperty('--prefix-width', measure.measureText(prefix).width + 'px');
  address.setAttribute('data-prefix', '');
}
document.fonts.ready.then(() => {
  displayedPrefix = undefined;
  tintAddressPrefix();
});
let suggestionState;
let inlineEdit;
let lastSuggestionEdit = 0;
let expandedToolbarButton;
const tabMotion = createTabMotion(tabs, act, () => syncTabs(currentState));

tabs.addEventListener('mousedown', (event) => {
  if (event.button === 1) event.preventDefault();
});

function makeTab(id) {
  const row = document.createElement('div');
  const select = document.createElement('button');
  const close = document.createElement('button');
  const mute = document.createElement('button');
  const closeIcon = document.createElement('span');
  const muteIcon = document.createElement('span');
  const iconSlot = document.createElement('span');
  const symbol = document.createElement('span');
  const favicon = document.createElement('img');
  const name = document.createElement('span');
  row.className = 'tab';
  row.dataset.tabId = id;
  select.type = close.type = mute.type = 'button';
  select.className = 'tab-select';
  close.className = 'tab-close';
  mute.className = 'tab-audio';
  mute.hidden = true;
  closeIcon.className = muteIcon.className = 'glyph';
  closeIcon.setAttribute('aria-hidden', 'true');
  muteIcon.setAttribute('aria-hidden', 'true');
  symbol.className = 'tab-symbol glyph';
  symbol.setAttribute('aria-hidden', 'true');
  favicon.className = 'tab-favicon';
  favicon.alt = '';
  favicon.draggable = false;
  favicon.hidden = true;
  name.className = 'tab-name';
  closeIcon.textContent = '\uE8BB';
  close.append(closeIcon);
  mute.append(muteIcon);
  iconSlot.className = 'tab-icon';
  iconSlot.setAttribute('aria-hidden', 'true');
  iconSlot.append(symbol, favicon);
  select.append(iconSlot, name);
  row.append(select, mute, close);
  row.addEventListener('contextmenu', (event) => { event.preventDefault(); act('tab-menu', id); });
  // An ordinary click completes the focus transfer. Keyboard activation also comes through here.
  select.addEventListener('click', () => act('select', id));
  mute.addEventListener('click', () => act('mute-tab', id));
  close.addEventListener('click', () => act('close', id));
  row.addEventListener('auxclick', (event) => {
    if (event.button !== 1) return;
    event.preventDefault();
    act('close', id);
  });
  tabs.append(row);
  return { row, select, close, mute, muteIcon, name, symbol, favicon };
}

function syncTabs(state) {
  const liveIds = new Set(state.tabs.map((tab) => tab.id));
  const reconcileOrder = !tabMotion.reordering();
  const changed = tabs.children.length !== state.tabs.length || state.tabs.some(({ id }, index) =>
    !tabElements.has(id) || (reconcileOrder && tabElements.get(id).row !== tabs.children[index]));
  const closing = reconcileOrder && !state.tabHandoff && tabs.children.length === state.tabs.length + 1;
  const previousPositions = changed && !closing && tabMotion.capture();
  let closeAnimation;
  for (const [id, view] of tabElements) {
    if (!liveIds.has(id)) {
      if (closing) closeAnimation = tabMotion.closeGap(view.row);
      view.row.remove();
      tabElements.delete(id);
    }
  }
  const scrollToSelected = state.activeId !== currentState?.activeId ||
    (!closing && state.tabs.length !== currentState?.tabs.length);
  for (const [index, tab] of state.tabs.entries()) {
    if (!tabElements.has(tab.id)) tabElements.set(tab.id, makeTab(tab.id));
    const view = tabElements.get(tab.id);
    const selected = tab.id === state.activeId;
    if (reconcileOrder && tabs.children[index] !== view.row) tabs.insertBefore(view.row, tabs.children[index] || null);
    view.row.classList.toggle('active', selected);
    view.select.setAttribute('aria-pressed', String(selected));
    view.select.setAttribute('aria-busy', String(Boolean(tab.loading)));
    if (view.name.textContent !== tab.title || state.language !== currentState?.language) {
      view.close.title = t('Close tab');
      view.name.textContent = tab.title;
      view.close.setAttribute('aria-label', t('Close') + ' ' + tab.title);
    }
    const icon = tab.paperPage ? '' : '\uE774';
    view.symbol.classList.toggle('paper-tab-icon', tab.paperPage);
    if (view.symbol.textContent !== icon) view.symbol.textContent = icon;
    const siteIcon = tab.paperPage ? undefined : tab.favicon;
    view.symbol.hidden = Boolean(siteIcon);
    view.favicon.hidden = !siteIcon;
    if (siteIcon && view.favicon.getAttribute('src') !== siteIcon) view.favicon.src = siteIcon;
    if (!siteIcon && view.favicon.hasAttribute('src')) view.favicon.removeAttribute('src');
    view.mute.hidden = !tab.showAudio && !tab.muted;
    view.mute.title = t(tab.muted ? 'Unmute tab' : 'Mute tab');
    view.mute.setAttribute('aria-label', view.mute.title);
    view.muteIcon.textContent = tab.muted ? '\uE74F' : '\uE767';
    view.muteIcon.dataset.icon = tab.muted ? 'muted' : 'volume';
  }
  if (state.tabHandoff) tabMotion.receiveTab(state.tabHandoff, previousPositions);
  else if (previousPositions) tabMotion.animateFrom(previousPositions);
  if (scrollToSelected && reconcileOrder && !state.tabHandoff) {
    const selected = tabElements.get(state.activeId).row;
    const reveal = () => {
      if (selected.classList.contains('active') && !tabMotion.reordering()) {
        selected.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    };
    // Scrolling to the incoming tab while it is still on the right shifts the entire strip.
    if (closeAnimation) closeAnimation.onfinish = reveal;
    else reveal();
  }
}

let preloadTimer;
document.addEventListener('pointerover', (event) => {
  if (!currentState?.preloadPages || event.buttons || event.pointerType !== 'mouse') return;
  const item = event.target.closest('.favorite-link, .bookmark-item');
  if (!item || item.contains(event.relatedTarget)) return;
  clearTimeout(preloadTimer);
  preloadTimer = setTimeout(() => {
    if (currentState?.preloadPages && item.isConnected && item.matches(':hover')) {
      act('preload-favorite', item.dataset.bookmarkId);
    }
  }, 350);
});
document.addEventListener('pointerdown', () => clearTimeout(preloadTimer));

const pinned = byId('pinned-extensions');
pinned.addEventListener('wheel', (event) => {
  if (event.ctrlKey || event.shiftKey || event.deltaX || pinned.scrollWidth <= pinned.clientWidth) return;
  event.preventDefault();
  pinned.scrollLeft += event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 32 : 1);
}, { passive: false });

function render(state) {
  document.documentElement.toggleAttribute('data-energy-saver', state.savingEnergy);
  if (document.documentElement.dataset.theme !== state.theme) document.documentElement.dataset.theme = state.theme;
  const previous = currentState;
  if (!previous && !state.tabs) return;
  const languageChanged = setLanguage(state.language);
  if (languageChanged && transferStatus) updateTransfers(transferStatus);
  if (languageChanged) {
    formatCount = new Intl.NumberFormat(state.language);
    byId('new-tab').title = t('New tab') + ' (' + shortcutKey() + 'T)';
  }
  const tabsChanged = Boolean(state.tabs);
  state.tabs ??= previous?.tabs || [];
  if (languageChanged || tabsChanged || state.activeId !== previous?.activeId) syncTabs(state);
  if (state.activeId !== previous?.activeId || state.panel !== previous?.panel ||
      (state.active.url !== previous?.active.url && document.activeElement !== address) ||
      state.active.addressRevision !== previous?.active.addressRevision) {
    addressEdited = false;
    lastSuggestionEdit++;
    renderSuggestions(null);
  }
  if (previous?.activeId !== state.activeId || state.active.url || state.panel) search.value = '';
  currentState = state;
  const home = byId('home');
  if (previous?.wallpaperURL !== state.wallpaperURL) {
    if (state.wallpaperURL) home.style.setProperty('--custom-wallpaper', `url("${state.wallpaperURL}")`);
    else home.style.removeProperty('--custom-wallpaper');
  }
  const { active } = state;
  byId('extension-menu').hidden = !state.hasExtensions;
  const pinnedItems = state.pinnedExtensions || [];
  if (JSON.stringify(pinnedItems) !== JSON.stringify(previous?.pinnedExtensions)) {
    const focused = pinned.contains(document.activeElement) && document.activeElement.dataset.extensionId;
    pinned.replaceChildren(...pinnedItems.map(({ id, name, icon, hasPopup, hasOptions }) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'icon-button';
      button.dataset.extensionId = id;
      button.title = name;
      button.setAttribute('aria-label', name);
      if (hasPopup || hasOptions) {
        button.setAttribute('aria-haspopup', 'dialog');
        button.setAttribute('aria-expanded', String(expandedToolbarButton === id));
      }
      button.disabled = !hasPopup && !hasOptions;
      button.append(createExtensionIcon(icon, name));
      button.addEventListener('click', () => act('pinned-extension', { id, right: innerWidth - button.getBoundingClientRect().right }));
      return button;
    }));
    pinned.hidden = !pinnedItems.length;
    if (previous && pinnedItems.length > previous.pinnedExtensions.length) {
      pinned.scrollLeft = pinned.scrollWidth;
    }
    if (focused) pinned.querySelector(`[data-extension-id="${focused}"]`)?.focus();
  }
  const shownURL = state.settingsURL || active.document || active.url;
  if (!addressEdited && address.value !== shownURL) address.value = shownURL;
  tintAddressPrefix();
  if (languageChanged || state.searchEngine !== previous?.searchEngine) {
    const engine = state.searchEngines.find(({ id }) => id === state.searchEngine && id !== 'custom');
    address.placeholder = engine ? t('Search {engine} or type a URL', { engine: engine.label }) : t('Search or type a URL');
  }
  const connection = byId('connection');
  const siteControls = /^https?:\/\//i.test(shownURL) && !active.document;
  connection.disabled = !siteControls;
  connection.firstElementChild.hidden = siteControls;
  connection.lastElementChild.hidden = !siteControls;
  connection.firstElementChild.textContent = String.fromCodePoint(state.settingsURL ? 0xe713 : shownURL ? 0xe774 : 0xe721);
  connection.firstElementChild.dataset.icon = shownURL ? '' : 'search';
  const zoom = byId('page-zoom');
  zoom.hidden = active.zoom === 100;
  zoom.toggleAttribute('data-zoom-out', active.zoom < 100);
  zoom.title = `${t('Page zoom')} (${active.zoom}%)`;
  zoom.setAttribute('aria-label', zoom.title);
  if (active.zoom !== previous?.active.zoom) document.documentElement.style.setProperty('--page-zoom', active.zoom / 100);
  byId('back').disabled = !active.canGoBack;
  byId('forward').disabled = !active.canGoForward;

  const reload = byId('reload');
  const label = t(active.loading ? 'Stop loading' : 'Reload');
  reload.disabled = !shownURL;
  reload.title = active.loading ? label : label + ' (' + shortcutKey() + 'R)';
  reload.setAttribute('aria-label', label);
  reload.firstElementChild.textContent = String.fromCodePoint(active.loading ? 0xe71a : 0xe72c);
  reload.firstElementChild.dataset.icon = active.loading ? '' : 'reload';
  byId('loading').hidden = Boolean(state.panel) || !active.loading;

  const bookmark = byId('bookmark');
  const bookmarkLabel = t(active.bookmarked ? 'Remove bookmark' : 'Bookmark this page');
  bookmark.hidden = Boolean(state.panel || state.privateMode || !active.committed || !active.url || active.document ||
    active.error || active.source);
  bookmark.title = bookmarkLabel;
  bookmark.setAttribute('aria-label', bookmarkLabel);
  bookmark.setAttribute('aria-pressed', String(Boolean(active.bookmarked)));
  bookmark.firstElementChild.textContent = String.fromCodePoint(active.bookmarked ? 0xe735 : 0xe734);

  const protection = byId('protection');
  protection.hidden = Boolean(state.panel);
  protection.classList.toggle('paused', !active.protected);
  protection.title = t(active.protected ? 'Paper protection' : 'Ad and tracker blocking paused for this site');
  protection.setAttribute('aria-label', protection.title);
  const badge = byId('blocked-count');
  badge.hidden = !active.blocked || !active.protected;
  badge.textContent = active.blocked > 999 ? '999+' : active.blocked;
  const hideHome = Boolean(state.panel || active.url || state.customStart);
  const updateTime = home.hidden !== hideHome || state.startClock !== previous?.startClock || languageChanged;
  home.hidden = hideHome;
  if (updateTime) updateClock();
  const blockedCount = state.blockedRequests;
  byId('start-blocked').hidden = blockedCount === null;
  if (blockedCount !== null && blockedCount !== previous?.blockedRequests) {
    byId('start-blocked-total').textContent = formatCount.format(blockedCount);
    byId('start-blocked-label').textContent = t(blockedCount === 1 ? 'ad or tracker blocked' : 'ads and trackers blocked');
  }
  byId('error').hidden = Boolean(state.panel) || !active.error;
  byId('error-message').textContent = t(active.error);
  window.paperLibrary.render(state, previous);
}

function selectedCompletion(input) {
  return inlineEdit?.input === input && input.value === inlineEdit.value &&
    input.selectionStart === inlineEdit.term.length && input.selectionEnd === inlineEdit.value.length
    ? inlineEdit : null;
}

function discardCompletion(input) {
  const selected = selectedCompletion(input);
  if (selected) input.value = selected.term;
  if (inlineEdit?.input === input) inlineEdit = undefined;
}

function renderSuggestions(state) {
  if (state) {
    const input = byId(state.field);
    let selected = selectedCompletion(input);
    if (state.edit !== lastSuggestionEdit || document.activeElement !== input ||
        (selected?.term || input.value) !== state.term) return;
    if (selected && state.completion !== selected.value) {
      discardCompletion(input);
      selected = null;
    }
    if (!selected && state.selected < 0 && state.completion &&
        input.selectionStart === input.value.length && input.selectionEnd === input.value.length) {
      input.value = state.completion;
      input.setSelectionRange(state.term.length, input.value.length, 'backward');
      inlineEdit = { input, term: state.term, value: input.value };
    }
  } else if (inlineEdit) discardCompletion(inlineEdit.input);
  suggestionState = state;
  for (const input of [address, search]) {
    input.setAttribute('aria-expanded', String(state?.field === input.id));
  }
  const announcement = byId('suggestion-announcement');
  announcement.textContent = state ? (state.label || state.count + ' ' + t('suggestions available')) : '';
}

function bindSearch(form, input, anchor = form) {
  const field = input.id;
  let completionRequested = false;
  const query = () => ({ field, term: selectedCompletion(input)?.term || input.value });
  function suggest(complete = false) {
    completionRequested = complete;
    const { x, top, bottom, width } = anchor.getBoundingClientRect();
    act('suggest', { ...query(), edit: ++lastSuggestionEdit, complete, anchor: { x, top, bottom, width } });
  }
  const suggestRecent = () => {
    if (input.value === '' && (suggestionState?.field !== field || suggestionState.term !== '')) suggest();
  };
  input.addEventListener('focus', () => {
    lastSuggestionEdit++;
    if (input.value || suggestionState?.field === field) suggest();
  });
  input.addEventListener('click', suggestRecent);
  if (input === address) {
    window.paper.onFocusAddress((showRecent) => {
      if (showRecent) document.body.removeAttribute('data-pointer-focus');
      input.focus();
      if (showRecent || !addressEdited) input.select();
      if (showRecent) suggestRecent();
    });
  }
  input.addEventListener('input', (event) => {
    if (inlineEdit?.input === input) inlineEdit = undefined;
    renderSuggestions(null);
    if (!event.isComposing) {
      const atEnd = input.selectionStart === input.value.length && input.selectionEnd === input.value.length;
      suggest(event.inputType === 'insertText' && atEnd);
    }
  });
  input.addEventListener('compositionend', () => suggest());
  function dismiss() {
    lastSuggestionEdit++;
    completionRequested = false;
    discardCompletion(input);
    if (suggestionState?.field === field) renderSuggestions(null);
    act('suggest-close', field);
  }
  document.addEventListener('pointerdown', (event) => {
    if (event.target !== input && (suggestionState?.field === field || document.activeElement === input)) dismiss();
  }, true);
  input.addEventListener('blur', (event) => {
    if (event.relatedTarget) dismiss();
    else {
      const edit = lastSuggestionEdit;
      queueMicrotask(() => {
        if (edit === lastSuggestionEdit && document.hasFocus() && document.activeElement !== input) dismiss();
      });
    }
  });
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      form.requestSubmit();
      return;
    }
    const selected = selectedCompletion(input);
    const hasSuggestions = suggestionState?.field === field && suggestionState.term === query().term;
    if (hasSuggestions && suggestionState.selected >= 0 && event.key === 'Delete' && event.shiftKey &&
        !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault();
      if (!event.repeat) {
        discardCompletion(input);
        act('suggest-dismiss', { ...query(), edit: suggestionState.edit });
      }
      return;
    }
    if (selected && !event.shiftKey && !event.ctrlKey && !event.altKey && ['Tab', 'ArrowRight', 'End'].includes(event.key)) {
      event.preventDefault();
      input.setSelectionRange(input.value.length, input.value.length);
      inlineEdit = undefined;
      completionRequested = false;
      act('suggest-close', field);
      renderSuggestions(null);
    } else if (hasSuggestions && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      suggestionState.selected = suggestionState.selected === -1 && direction < 0 ? suggestionState.count - 1 :
        (suggestionState.selected + direction + suggestionState.count) % suggestionState.count;
      act('suggest-step', { ...query(), direction });
    } else if (input.value === '' && event.key === 'ArrowDown') {
      event.preventDefault();
      suggestRecent();
    } else if (event.key === 'Escape' && hasSuggestions) {
      event.preventDefault();
      event.stopPropagation();
      completionRequested = false;
      act('suggest-close', field);
      renderSuggestions(null);
    } else if (event.key === 'Escape' && input === address) {
      addressEdited = false;
      address.value = currentState?.settingsURL || currentState?.active.document || currentState?.active.url || '';
      tintAddressPrefix();
      address.blur();
    }
  });
  const followField = () => {
    if (suggestionState?.field === field && document.activeElement === input) suggest(Boolean(selectedCompletion(input)));
  };
  window.addEventListener('resize', followField);
  if (input === search) byId('home').addEventListener('scroll', followField);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const value = input.value.trim();
    const selected = selectedCompletion(input);
    const currentQuery = query();
    const choosingSuggestion = suggestionState?.field === field && suggestionState.term === currentQuery.term &&
      (suggestionState.selected >= 0 || selected);
    if (!value && !choosingSuggestion) return;
    addressEdited = false;
    if (choosingSuggestion) {
      act('suggest-accept', { ...currentQuery, edit: suggestionState.edit, useCompletion: Boolean(selected), fallback: value });
    } else if (!suggestionState && completionRequested && input.selectionStart === input.value.length &&
        input.selectionEnd === input.value.length) {
      act('suggest-accept', { ...currentQuery, edit: lastSuggestionEdit, useCompletion: true, fallback: value });
    } else {
      act('navigate', value);
    }
    completionRequested = false;
    inlineEdit = undefined;
    input.blur();
    renderSuggestions(null);
  });
}

for (const id of ['back', 'forward', 'reload', 'retry']) {
  byId(id).addEventListener('click', () => act(id));
}
byId('connection').addEventListener('click', (event) => act('connection', event.currentTarget.getBoundingClientRect().left));
byId('page-zoom').addEventListener('click', (event) => act('zoom-menu', {
  right: innerWidth - event.currentTarget.getBoundingClientRect().right, pointer: event.detail > 0,
}));
byId('bookmark').addEventListener('click', () => act('toggle-bookmark'));
byId('new-tab').addEventListener('click', () => act('new'));
let transferStatus;
function updateTransfers(status) {
  transferStatus = status;
  const button = byId('download-menu');
  const { visible, active, paused, percent } = status;
  button.hidden = !visible;
  button.classList.toggle('needs-review', status.review > 0);
  button.classList.toggle('receiving', active > 0);
  button.classList.toggle('unknown', active > 0 && percent === null && !paused);
  button.classList.toggle('paused', paused);
  byId('transfer-arc').setAttribute('stroke-dashoffset', String(100 - (percent ?? 28)));
  button.title = t('Downloads') + (active ? ' · ' + t(paused ? 'Paused' : 'Downloading') + ' (' + active + ')' +
    (percent === null ? '' : ' · ' + percent + '%') : '');
  if (status.review) button.title = t('Potentially dangerous download') + ' (' + status.review + ')';
  button.setAttribute('aria-label', button.title);
}
window.paper.onTransferProgress(updateTransfers);
for (const id of ['protection', 'extension-menu', 'download-menu', 'menu']) {
  byId(id).addEventListener('click', () => {
    act(id, window.innerWidth - byId(id).getBoundingClientRect().right);
  });
}

address.addEventListener('input', () => {
  if (!addressEdited) addressEditURL = currentState?.active.url;
  addressEdited = true;
  tintAddressPrefix();
});
address.addEventListener('focus', () => { if (!addressEdited) address.select(); });
address.addEventListener('blur', () => {
  if (!addressEdited) address.scrollLeft = 0;
  tintAddressPrefix();
});
window.paper.onClearInputs(() => {
  addressEdited = false;
  inlineEdit = undefined;
  lastSuggestionEdit++;
  renderSuggestions(null);
  address.value = search.value = byId('find-text').value = '';
  byId('favorite-editor')?.close();
  byId('favorite-form')?.reset();
});
window.paper.onBlurAddress(() => {
  // The page and toolbar have separate documents, so page clicks can leave a DOM selection behind.
  if (document.activeElement !== address) return;
  discardCompletion(address);
  if (addressEdited && addressEditURL !== currentState.active.url) {
    addressEdited = false;
    address.value = currentState.settingsURL || currentState.active.document || currentState.active.url || '';
    tintAddressPrefix();
  }
  address.setSelectionRange(0, 0);
  address.blur();
});
bindSearch(byId('address-form'), address, address.closest('.address'));
bindSearch(byId('search-form'), search);

window.paper.onState(render);
function setToolbarPopup(owner) {
  expandedToolbarButton = owner;
  byId('toolbar-popup-dismiss').hidden = !owner;
  for (const button of document.querySelectorAll('.toolbar button[aria-haspopup]')) {
    button.setAttribute('aria-expanded', String((button.dataset.extensionId || button.id) === owner));
  }
}
setToolbarPopup(null);
window.paper.onToolbarPopup(setToolbarPopup);
for (const type of ['click', 'auxclick', 'contextmenu']) {
  document.addEventListener(type, (event) => {
    if (!expandedToolbarButton || !event.target.closest('#toolbar-popup-dismiss, .toolbar button[aria-expanded="true"]')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    act('dismiss-toolbar-popup');
  }, true);
}
window.paper.onSuggestions(renderSuggestions);
window.paper.ready();
