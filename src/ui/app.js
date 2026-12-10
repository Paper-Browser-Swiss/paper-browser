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

function makeTab(id) {
  const row = document.createElement('div');
  const select = document.createElement('button');
  const close = document.createElement('button');
  const symbol = document.createElement('span');
  const name = document.createElement('span');
  row.className = 'tab';
  select.type = close.type = 'button';
  select.className = 'tab-select';
  close.className = 'tab-close glyph';
  symbol.className = 'glyph';
  symbol.setAttribute('aria-hidden', 'true');
  name.className = 'tab-name';
  close.textContent = String.fromCodePoint(0xe8bb);
  close.title = 'Close tab';
  select.append(symbol, name);
  row.append(select, close);
  select.addEventListener('click', () => act('select', id));
  close.addEventListener('click', () => act('close', id));
  row.addEventListener('auxclick', (event) => {
    if (event.button !== 1) return;
    event.preventDefault();
    act('close', id);
  });
  tabs.append(row);
  return { row, select, close, name, symbol };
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
  for (const tab of state.tabs) {
    if (!tabElements.has(tab.id)) tabElements.set(tab.id, makeTab(tab.id));
    const view = tabElements.get(tab.id);
    const selected = tab.id === state.activeId;
    view.row.classList.toggle('active', selected);
    view.select.setAttribute('aria-pressed', String(selected));
    if (view.name.textContent !== tab.title) {
      view.name.textContent = tab.title;
      view.select.title = tab.title;
      view.close.setAttribute('aria-label', 'Close ' + tab.title);
    }
    const icon = String.fromCodePoint(tab.hasPage ? 0xe774 : 0xe8a5);
    if (view.symbol.textContent !== icon) view.symbol.textContent = icon;
  }
  if (scrollToSelected) {
    tabElements.get(state.activeId).row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

function render(state) {
  syncTabs(state);
  const openingSettings = state.settingsOpen && !currentState?.settingsOpen;
  if (state.activeId !== currentState?.activeId || state.active.url !== currentState?.active.url ||
      state.settingsOpen !== currentState?.settingsOpen) {
    addressEdited = false;
  }
  if (!currentState) {
    searchEngine.replaceChildren(...state.searchEngines.map(({ id, label }) => new Option(label, id)));
  }
  currentState = state;
  const { active } = state;
  const shownURL = state.settingsOpen ? '' : active.url;
  if (!addressEdited && address.value !== shownURL) address.value = shownURL;
  const secure = shownURL.startsWith('https:') && active.committed && !active.error;
  const connection = byId('connection');
  connection.disabled = !shownURL;
  const connectionLabel = secure ? 'Connection information and certificate' : 'Connection information';
  connection.title = connectionLabel;
  connection.setAttribute('aria-label', connectionLabel);
  connection.firstElementChild.textContent = String.fromCodePoint(secure ? 0xe72e : shownURL ? 0xe774 : 0xe721);
  byId('back').disabled = !state.settingsOpen && !active.canGoBack;
  byId('forward').disabled = state.settingsOpen || !active.canGoForward;

  const reload = byId('reload');
  const label = active.loading ? 'Stop loading' : 'Reload';
  reload.hidden = !shownURL;
  reload.title = active.loading ? label : label + ' (Ctrl+R)';
  reload.setAttribute('aria-label', label);
  reload.firstElementChild.textContent = String.fromCodePoint(active.loading ? 0xe71a : 0xe72c);
  byId('loading').hidden = state.settingsOpen || !active.loading;

  const protection = byId('protection');
  protection.hidden = state.settingsOpen;
  protection.classList.toggle('paused', !active.protected);
  protection.title = active.protected ? 'Paper protection' : 'Ad and tracker blocking paused for this site';
  protection.setAttribute('aria-label', protection.title);
  const badge = byId('blocked-count');
  badge.hidden = !active.blocked || !active.protected;
  badge.textContent = active.blocked > 999 ? '999+' : active.blocked;
  byId('settings').hidden = !state.settingsOpen;
  if (!state.settingsOpen && !passwordPanel.hidden) showPasswords(false);
  searchEngine.value = state.searchEngine;
  byId('home').hidden = state.settingsOpen || Boolean(active.url);
  byId('error').hidden = state.settingsOpen || !active.error;
  byId('error-message').textContent = active.error;
  if (openingSettings) searchEngine.focus();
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
  if (passwordPanel.hidden || !currentState?.settingsOpen) return;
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

function focusAddress() {
  address.focus();
  address.select();
}

function bindSearch(form, input) {
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const value = input.value.trim();
    if (!value) return;
    addressEdited = false;
    act('navigate', value);
    input.blur();
  });
}

for (const id of ['back', 'forward', 'reload', 'retry', 'connection', 'close-settings', 'clear-data']) {
  byId(id).addEventListener('click', () => act(id));
}
searchEngine.addEventListener('change', () => act('search-engine', searchEngine.value));
managePasswords.addEventListener('click', () => showPasswords(passwordPanel.hidden));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && currentState?.settingsOpen && event.target !== address) act('close-settings');
});
byId('new-tab').addEventListener('click', () => act('new'));
for (const id of ['protection', 'menu']) {
  byId(id).addEventListener('click', () => {
    act(id, byId(id).getBoundingClientRect().left);
  });
}

address.addEventListener('input', () => {
  addressEdited = true;
  byId('address-notice').hidden = true;
});
address.addEventListener('focus', () => address.select());
address.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    addressEdited = false;
    address.value = currentState?.settingsOpen ? '' : currentState?.active?.url || '';
    address.blur();
  }
});
address.addEventListener('blur', () => {
  addressEdited = false;
  address.value = currentState?.settingsOpen ? '' : currentState?.active?.url || '';
  address.scrollLeft = 0;
});
bindSearch(byId('address-form'), address);
bindSearch(byId('search-form'), search);

window.paper.onState(render);
window.paper.onSavedPasswords(renderPasswords);
window.paper.onFocusAddress(focusAddress);
window.paper.onAddressError(() => {
  const notice = byId('address-notice');
  notice.hidden = false;
  clearTimeout(addressErrorTimer);
  addressErrorTimer = setTimeout(() => { notice.hidden = true; }, 4500);
});
window.paper.ready();
