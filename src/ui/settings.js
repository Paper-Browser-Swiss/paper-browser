(() => {
  const byId = (id) => document.getElementById(id);
  const act = (name, value) => window.paper.action(name, value);
  const sections = [...document.querySelectorAll('.settings-pane:not(#settings-results)')];
  const navigation = [...document.querySelectorAll('[data-section]')];
  const fields = [...document.querySelectorAll('[data-setting]')];
  const searchEngine = byId('search-engine');
  const passwordPanel = byId('saved-passwords');
  const passwordList = byId('password-list');
  const passwordStatus = byId('passwords-status');
  const managePasswords = byId('manage-passwords');
  const profile = byId('autofill-profile');
  let savingProfile = false;
  const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  let state;
  const settingsSearch = createSettingsSearch(sections, navigation, (section) => act('settings-section', section));

  // Chromium matches :focus-visible on text inputs even when clicked.
  document.addEventListener('pointerdown', () => {
    document.body.setAttribute('data-pointer-focus', '');
  }, { capture: true, passive: true });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Tab' || (event.key.startsWith('Arrow') && event.target.matches?.('select, input[type="radio"]'))) {
      document.body.removeAttribute('data-pointer-focus');
    }
  }, { capture: true });

  function button(label, callback) {
    const element = document.createElement('button');
    element.className = 'settings-button';
    element.type = 'button';
    element.textContent = label;
    element.addEventListener('click', callback);
    return element;
  }

  function row(label, detail, ...actions) {
    const item = document.createElement('li');
    const text = document.createElement('div');
    const title = document.createElement('strong');
    const meta = document.createElement('small');
    title.textContent = label;
    meta.textContent = detail;
    text.append(title, meta);
    item.append(text, ...actions);
    item.className = 'tool-row';
    return item;
  }

  function showHistory() {
    const query = byId('history-filter').value.trim().toLowerCase();
    const pages = (state?.visitHistory || []).filter(({ title, url }) => (title + ' ' + url).toLowerCase().includes(query));
    byId('visited-pages').replaceChildren(...pages.slice(0, 200).map(({ id, title, url, used }) =>
      row(title, dateFormat.format(used) + ' · ' + url, button('Open', () => act('history-page', id)))));
  }

  function showBookmarks() {
    const groups = new Map();
    for (const entry of state.favorites) {
      const folder = entry.folder || '';
      if (!groups.has(folder)) groups.set(folder, []);
      groups.get(folder).push(entry);
    }
    const manager = byId('bookmark-manager');
    byId('bookmarks-empty').hidden = Boolean(state.favorites.length);
    manager.replaceChildren();
    for (const [folder, entries] of [...groups].sort(([left], [right]) => left.localeCompare(right))) {
      const heading = document.createElement('h2');
      heading.textContent = folder || 'Unfiled';
      const list = document.createElement('ul');
      list.className = 'history-list';
      list.append(...entries.map((entry) => {
        const item = row(entry.title, entry.url, button('Open', () => act('open-favorite', entry.id)),
          button('Edit', () => window.paperLibrary.edit(entry)));
        item.prepend(window.paperLibrary.bookmarkIcon(entry));
        return item;
      }));
      manager.append(heading, list);
    }
  }

  function showDownloads() {
    byId('downloads-empty').hidden = Boolean(state.downloads.length);
    byId('download-list').replaceChildren(...state.downloads.map((entry) => {
      const actions = [];
      const action = (label, command) => button(label, () => act('download-action', { id: entry.id, command }));
      if (entry.saved) actions.push(action('Show in folder', 'folder'));
      if (entry.state === 'progressing' && !entry.paused) actions.push(action('Pause', 'pause'));
      if ((entry.paused || entry.state === 'interrupted') && entry.canResume) actions.push(action('Resume', 'resume'));
      if (entry.state === 'progressing') actions.push(action('Cancel', 'cancel'));
      let detail = entry.paused ? 'Paused' : entry.state;
      if (entry.state === 'progressing') detail = entry.total ? `${Math.floor(entry.received * 100 / entry.total)}% · ${detail}` :
        `${(entry.received / 1048576).toFixed(1)} MB · ${detail}`;
      return row(entry.filename, detail, ...actions);
    }));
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
    if (passwordPanel.hidden || state?.panel !== 'passwords') return;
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

  for (const link of navigation) link.addEventListener('click', (event) => {
    event.preventDefault();
    settingsSearch.clear();
    act('settings-section', link.dataset.section);
  });
  for (const button of document.querySelectorAll('[data-action]')) {
    button.addEventListener('click', () => act(button.dataset.action));
  }
  for (const control of fields) control.addEventListener('change', () => {
    if (control.type === 'radio' && !control.checked) return;
    act('setting', { name: control.dataset.setting, value: control.type === 'checkbox' ? control.checked : control.value.trim() });
  });
  byId('close-settings').addEventListener('click', () => act('close-panel', state?.panel));
  byId('history-filter').addEventListener('input', showHistory);
  byId('bookmark-add').addEventListener('click', () => window.paperLibrary.edit());
  searchEngine.addEventListener('change', () => act('search-engine', searchEngine.value));
  managePasswords.addEventListener('click', () => showPasswords(passwordPanel.hidden));
  async function writeProfile(action) {
    if (savingProfile) return;
    savingProfile = true;
    profile.setAttribute('aria-busy', 'true');
    const values = Object.fromEntries(new FormData(profile));
    try {
      if (await window.paper.writeAutofillProfile(action, action === 'save' ? values : undefined)) {
        for (const input of profile.querySelectorAll('input[name]')) {
          if (input.value === values[input.name]) input.value = '';
        }
      }
    } finally {
      savingProfile = false;
      profile.removeAttribute('aria-busy');
    }
  }

  profile.addEventListener('submit', (event) => {
    event.preventDefault();
    void writeProfile('save');
  });
  byId('clear-profile').addEventListener('click', () => { void writeProfile('clear'); });

  window.paper.onState((next) => {
    const previous = state;
    state = next;
    document.documentElement.dataset.theme = state.theme;
    if (!previous) {
      searchEngine.replaceChildren(...state.searchEngines.map(({ id, label }) => new Option(label, id)));
      searchEngine.disabled = state.privateMode;
      document.querySelectorAll('[data-regular]').forEach((entry) => { entry.hidden = state.privateMode; });
      document.querySelectorAll('[data-private-only]').forEach((entry) => { entry.hidden = !state.privateMode; });
    }
    if (state.panel !== previous?.panel) {
      for (const link of navigation) {
        if (state.panel === link.dataset.section) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
      if (location.href !== state.settingsURL) history.replaceState(null, '', state.settingsURL);
      const heading = byId(state.panel)?.querySelector('h1');
      if (heading) {
        document.title = heading.textContent + ' · Paper';
        byId('settings-content').scrollTop = 0;
        heading.focus({ preventScroll: true });
      }
      if (state.panel !== 'passwords' && !passwordPanel.hidden) showPasswords(false);
      if (state.panel !== 'autofill') profile.reset();
    }
    searchEngine.value = state.searchEngine;
    byId('search-engine-help').textContent = state.searchEngine === 'custom' && !state.options?.customSearch
      ? 'Add a custom URL to use this engine. Searches use Google in the meantime.'
      : 'Used by the address bar and start page.';
    if (state.options) for (const control of fields) {
      const value = state.options[control.dataset.setting];
      if (control.type === 'checkbox') control.checked = Boolean(value);
      else if (control.type === 'radio') control.checked = control.value === value;
      else if (document.activeElement !== control) control.value = value || '';
    }
    const toggleBar = byId('bookmark-toolbar-toggle');
    toggleBar.textContent = state.toolbarBookmarks ? 'Hide bookmarks bar' : 'Show bookmarks bar';
    toggleBar.setAttribute('aria-pressed', String(state.toolbarBookmarks));
    if (state.panel === 'history' && (previous?.panel !== 'history' || previous.libraryRevision !== state.libraryRevision)) showHistory();
    if (state.panel === 'bookmarks' && (previous?.panel !== 'bookmarks' || previous.libraryRevision !== state.libraryRevision)) showBookmarks();
    if (state.panel === 'downloads') showDownloads();
    if (state.panel === 'extensions' && (previous?.panel !== 'extensions' ||
        JSON.stringify(previous.extensions) !== JSON.stringify(state.extensions))) {
      byId('extensions-empty').hidden = Boolean(state.extensions.length);
      byId('extension-list').replaceChildren(...state.extensions.map(({ id, name, version, hasPopup, hasOptions }) => {
        const actions = [];
        if (hasPopup) actions.push(button('Open', () => act('open-extension', id)));
        if (hasOptions) actions.push(button('Options', () => act('extension-options', id)));
        actions.push(button('Remove', () => act('remove-extension', id)));
        return row(name, version, ...actions);
      }));
    }
    byId('paper-version').textContent = 'Version ' + state.version;
    byId('paper-beta-note').hidden = !state.version.includes('-beta.');
    window.paperLibrary.render(state, previous);
    settingsSearch.update(state);
  });
  window.paper.onSavedPasswords(renderPasswords);
  window.paper.ready();
})();
