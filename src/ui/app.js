const byId = (id) => document.getElementById(id);
const address = byId('address');
const search = byId('search');
const tabs = byId('tabs');
const tabElements = new Map();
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
  if (state.activeId !== currentState?.activeId || state.active.url !== currentState?.active.url) {
    addressEdited = false;
  }
  currentState = state;
  const { active } = state;
  if (!addressEdited && address.value !== active.url) address.value = active.url;
  const secure = active.url.startsWith('https:') && !active.error;
  const siteSymbol = byId('site-symbol');
  siteSymbol.textContent = String.fromCodePoint(secure ? 0xe72e : active.url ? 0xe774 : 0xe721);
  siteSymbol.title = secure ? 'HTTPS address' : active.url ? 'Website address' : 'Search or enter a website';
  byId('back').disabled = !active.canGoBack;
  byId('forward').disabled = !active.canGoForward;

  const reload = byId('reload');
  const label = active.loading ? 'Stop loading' : 'Reload';
  reload.hidden = !active.url;
  reload.title = active.loading ? label : label + ' (Ctrl+R)';
  reload.setAttribute('aria-label', label);
  reload.firstElementChild.textContent = String.fromCodePoint(active.loading ? 0xe71a : 0xe72c);
  byId('loading').hidden = !active.loading;

  const protection = byId('protection');
  protection.classList.toggle('paused', !active.protected);
  protection.title = active.protected ? 'Paper protection' : 'Ad and tracker blocking paused for this site';
  protection.setAttribute('aria-label', protection.title);
  const badge = byId('blocked-count');
  badge.hidden = !active.blocked || !active.protected;
  badge.textContent = active.blocked > 999 ? '999+' : active.blocked;
  byId('home').hidden = Boolean(active.url);
  byId('error').hidden = !active.error;
  byId('error-message').textContent = active.error;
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

for (const id of ['back', 'forward', 'reload', 'retry']) {
  byId(id).addEventListener('click', () => act(id));
}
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
    address.value = currentState?.active?.url || '';
    address.blur();
  }
});
address.addEventListener('blur', () => {
  addressEdited = false;
  address.value = currentState?.active?.url || '';
  address.scrollLeft = 0;
});
bindSearch(byId('address-form'), address);
bindSearch(byId('search-form'), search);

window.paper.onState(render);
window.paper.onFocusAddress(focusAddress);
window.paper.onAddressError(() => {
  const notice = byId('address-notice');
  notice.hidden = false;
  clearTimeout(addressErrorTimer);
  addressErrorTimer = setTimeout(() => { notice.hidden = true; }, 4500);
});
window.paper.ready();
