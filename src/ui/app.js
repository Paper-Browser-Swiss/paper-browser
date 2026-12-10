const byId = (id) => document.getElementById(id);
const address = byId('address');
const search = byId('search');
const tabs = byId('tabs');
const tabElements = new Map();
const searchEngine = byId('search-engine');
const passwordPanel = byId('saved-passwords');
const passwordList = byId('password-list');
const passwordStatus = byId('passwords-status');
const managePasswords = byId('manage-passwords');
const act = (name, value) => window.paper.action(name, value);
let currentState;
let addressEdited = false;
let addressErrorTimer;
let suggestionState;
let inlineEdit;
let lastSuggestionEdit = 0;

function makeTab(id) {
  const row = document.createElement('div');
  const select = document.createElement('button');
  const close = document.createElement('button');
  const mute = document.createElement('button');
  const symbol = document.createElement('span');
  const favicon = document.createElement('img');
  const name = document.createElement('span');
  row.className = 'tab';
  select.type = close.type = mute.type = 'button';
  select.className = 'tab-select';
  close.className = 'tab-close glyph';
  mute.className = 'tab-audio glyph';
  mute.hidden = true;
  symbol.className = 'glyph';
  symbol.setAttribute('aria-hidden', 'true');
  favicon.className = 'tab-favicon';
  favicon.alt = '';
  favicon.draggable = false;
  favicon.hidden = true;
  name.className = 'tab-name';
  close.textContent = String.fromCodePoint(0xe8bb);
  close.title = 'Close tab';
  select.append(symbol, favicon, name);
  row.append(select, mute, close);
  row.draggable = true;
  row.addEventListener('dragstart', (event) => event.dataTransfer.setData('application/x-paper-tab', currentState.windowId + ':' + id));
  row.addEventListener('dragover', (event) => { if (event.dataTransfer.types.includes('application/x-paper-tab')) event.preventDefault(); });
  row.addEventListener('drop', (event) => {
    const [owner, source] = event.dataTransfer.getData('application/x-paper-tab').split(':').map(Number);
    if (currentState.windowId !== owner || !source) return;
    event.preventDefault();
    act('reorder', { id: source, before: id });
  });
  row.addEventListener('contextmenu', (event) => { event.preventDefault(); act('tab-menu', id); });
  select.addEventListener('click', () => act('select', id));
  mute.addEventListener('click', () => act('mute-tab', id));
  close.addEventListener('click', () => act('close', id));
  row.addEventListener('auxclick', (event) => {
    if (event.button !== 1) return;
    event.preventDefault();
    act('close', id);
  });
  tabs.append(row);
  return { row, select, close, mute, name, symbol, favicon };
}

function syncTabs(state) {
  const liveIds = new Set(state.tabs.map((tab) => tab.id));
  for (const [id, view] of tabElements) {
    if (!liveIds.has(id)) {
      view.row.remove();
      tabElements.delete(id);
    }
  }
  const scrollToSelected = state.activeId !== currentState?.activeId ||
    state.tabs.length !== currentState?.tabs.length;
  for (const [index, tab] of state.tabs.entries()) {
    if (!tabElements.has(tab.id)) tabElements.set(tab.id, makeTab(tab.id));
    const view = tabElements.get(tab.id);
    const selected = tab.id === state.activeId;
    if (tabs.children[index] !== view.row) tabs.insertBefore(view.row, tabs.children[index] || null);
    view.row.classList.toggle('active', selected);
    view.select.setAttribute('aria-pressed', String(selected));
    if (view.name.textContent !== tab.title) {
      view.name.textContent = tab.title;
      view.select.title = tab.title;
      view.close.setAttribute('aria-label', 'Close ' + tab.title);
    }
    const icon = String.fromCodePoint(tab.hasPage ? 0xe774 : 0xe8a5);
    if (view.symbol.textContent !== icon) view.symbol.textContent = icon;
    view.symbol.hidden = Boolean(tab.favicon);
    view.favicon.hidden = !tab.favicon;
    if (tab.favicon && view.favicon.getAttribute('src') !== tab.favicon) view.favicon.src = tab.favicon;
    if (!tab.favicon && view.favicon.hasAttribute('src')) view.favicon.removeAttribute('src');
    view.mute.hidden = !tab.audible && !tab.muted;
    view.mute.title = tab.muted ? 'Unmute tab' : 'Mute tab';
    view.mute.setAttribute('aria-label', view.mute.title);
    view.mute.textContent = String.fromCodePoint(tab.muted ? 0xe74f : 0xe767);
  }
  if (scrollToSelected) {
    tabElements.get(state.activeId).row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

function render(state) {
  if (document.documentElement.dataset.theme !== state.theme) document.documentElement.dataset.theme = state.theme;
  syncTabs(state);
  const previous = currentState;
  const openingSettings = state.panel === 'settings' && previous?.panel !== 'settings';
  if (state.activeId !== previous?.activeId || state.panel !== previous?.panel ||
      state.active.addressRevision !== previous?.active.addressRevision) {
    addressEdited = false;
    lastSuggestionEdit++;
    renderSuggestions(null);
    byId('address-notice').hidden = true;
  }
  if (!currentState) {
    searchEngine.replaceChildren(...state.searchEngines.map(({ id, label }) => new Option(label, id)));
  }
  currentState = state;
  const { active } = state;
  const shownURL = state.panel ? '' : active.document || active.url;
  if (!addressEdited && address.value !== shownURL) address.value = shownURL;
  const secure = shownURL.startsWith('https:') && active.committed && !active.error;
  const connection = byId('connection');
  connection.disabled = !shownURL || Boolean(active.document);
  const connectionLabel = secure ? 'Connection information and certificate' : 'Connection information';
  connection.title = connectionLabel;
  connection.setAttribute('aria-label', connectionLabel);
  connection.firstElementChild.textContent = String.fromCodePoint(secure ? 0xe72e : shownURL ? 0xe774 : 0xe721);
  byId('back').disabled = !state.panel && !active.canGoBack;
  byId('forward').disabled = Boolean(state.panel) || !active.canGoForward;

  const reload = byId('reload');
  const label = active.loading ? 'Stop loading' : 'Reload';
  reload.hidden = !shownURL;
  reload.title = active.loading ? label : label + ' (Ctrl+R)';
  reload.setAttribute('aria-label', label);
  reload.firstElementChild.textContent = String.fromCodePoint(active.loading ? 0xe71a : 0xe72c);
  byId('loading').hidden = Boolean(state.panel) || !active.loading;

  const bookmark = byId('bookmark');
  const bookmarkLabel = active.bookmarked ? 'Remove bookmark' : 'Bookmark this page';
  bookmark.hidden = Boolean(state.panel || state.privateMode || !active.committed || !active.url || active.document || active.error);
  bookmark.title = bookmarkLabel;
  bookmark.setAttribute('aria-label', bookmarkLabel);
  bookmark.setAttribute('aria-pressed', String(Boolean(active.bookmarked)));
  bookmark.firstElementChild.textContent = String.fromCodePoint(active.bookmarked ? 0xe735 : 0xe734);
  byId('install-store-extension').hidden = !active.storeInstallable;

  const protection = byId('protection');
  protection.hidden = Boolean(state.panel);
  protection.classList.toggle('paused', !active.protected);
  protection.title = active.protected ? 'Paper protection' : 'Ad and tracker blocking paused for this site';
  protection.setAttribute('aria-label', protection.title);
  const badge = byId('blocked-count');
  badge.hidden = !active.blocked || !active.protected;
  badge.textContent = active.blocked > 999 ? '999+' : active.blocked;
  byId('settings').hidden = state.panel !== 'settings';
  if (state.panel !== 'settings' && !passwordPanel.hidden) showPasswords(false);
  searchEngine.value = state.searchEngine;
  byId('home').hidden = Boolean(state.panel || active.url);
  byId('error').hidden = Boolean(state.panel) || !active.error;
  byId('error-message').textContent = active.error;
  if (openingSettings) searchEngine.focus();
  window.paperLibrary.render(state, previous);
}

function showPasswords(open) {
  managePasswords.setAttribute('aria-expanded', String(open));
  passwordPanel.hidden = !open;
  passwordList.replaceChildren();
  passwordStatus.hidden = false;
  passwordStatus.textContent = open ? 'Loading saved logins…' : '';
  if (open) act('show-passwords');
}

function renderPasswords({ logins, error }) {
  if (passwordPanel.hidden || currentState?.panel !== 'settings') return;
  passwordStatus.textContent = error || (logins.length ? '' : 'No saved logins. Use the Passwords menu on a sign-in page to save one.');
  passwordStatus.hidden = !passwordStatus.textContent;
  passwordList.replaceChildren();
  for (const { id, origin, username } of logins) {
    const row = document.createElement('li');
    const identity = document.createElement('div');
    const site = document.createElement('strong');
    const account = document.createElement('bdi');
    const remove = document.createElement('button');
    site.textContent = origin;
    account.textContent = username || 'Password only';
    identity.append(site, account);
    remove.type = 'button';
    remove.className = 'settings-button';
    remove.textContent = 'Remove';
    remove.setAttribute('aria-label', 'Remove saved login for ' + origin);
    remove.addEventListener('click', () => act('remove-password', id));
    row.append(identity, remove);
    passwordList.append(row);
  }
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
    const selected = selectedCompletion(input);
    if (state.edit !== lastSuggestionEdit || document.activeElement !== input ||
        (selected?.term || input.value) !== state.term) return;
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
  announcement.textContent = state ? (state.label || state.count + ' suggestions available') : '';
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
  if (input === address) {
    input.addEventListener('click', suggestRecent);
    window.paper.onFocusAddress((showRecent) => {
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
  input.addEventListener('blur', () => {
    completionRequested = false;
    discardCompletion(input);
    const edit = lastSuggestionEdit;
    setTimeout(() => {
      if (edit === lastSuggestionEdit && document.activeElement !== input) act('suggest-close', field);
    }, 180);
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
    } else if (input === address && input.value === '' && event.key === 'ArrowDown') {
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
      address.value = currentState?.panel ? '' : currentState?.active.url || '';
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

for (const id of ['back', 'forward', 'reload', 'retry', 'connection', 'close-settings', 'clear-data',
  'close-history', 'clear-history']) {
  byId(id).addEventListener('click', () => act(id));
}
searchEngine.addEventListener('change', () => act('search-engine', searchEngine.value));
byId('bookmark').addEventListener('click', () => act('toggle-bookmark'));
managePasswords.addEventListener('click', () => showPasswords(passwordPanel.hidden));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && currentState?.panel && event.target !== address) act('close-' + currentState.panel);
});
byId('new-tab').addEventListener('click', () => act('new'));
for (const id of ['protection', 'menu']) {
  byId(id).addEventListener('click', () => {
    act(id, window.innerWidth - byId(id).getBoundingClientRect().right);
  });
}

address.addEventListener('input', () => {
  addressEdited = true;
  byId('address-notice').hidden = true;
});
address.addEventListener('focus', () => { if (!addressEdited) address.select(); });
address.addEventListener('blur', () => { if (!addressEdited) address.scrollLeft = 0; });
bindSearch(byId('address-form'), address, address.closest('.address'));
bindSearch(byId('search-form'), search);

window.paper.onState(render);
window.paper.onSavedPasswords(renderPasswords);
window.paper.onSuggestions(renderSuggestions);
function showNotice(message) {
  const notice = byId('address-notice');
  notice.textContent = message;
  notice.hidden = false;
  clearTimeout(addressErrorTimer);
  addressErrorTimer = setTimeout(() => { notice.hidden = true; }, 4500);
}
window.paper.onAddressError(() => showNotice('Enter an HTTP or HTTPS web address, or a search query.'));
window.paper.onNotice(showNotice);
window.paper.ready();
