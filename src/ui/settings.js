(() => {
  if (!window.paper.windowsIntegration) {
    document.querySelectorAll('[data-windows]').forEach((control) => control.remove());
  }
  if (!window.paper.updatesSupported) {
    document.querySelectorAll('[data-updates]').forEach(control => control.remove());
    document.querySelector('[data-action="update-check"]').textContent = 'View releases';
  }
  const { t, setLanguage } = window.paperLanguage;
  const byId = (id) => document.getElementById(id);
  const act = (name, value) => window.paper.action(name, value);
  const sections = [...document.querySelectorAll('.settings-pane:not(#settings-results)')];
  const navigation = [...document.querySelectorAll('[data-section]')];
  const compactSections = byId('compact-sections');
  compactSections.addEventListener('change', () => {
    navigation.find(link => link.dataset.section === compactSections.value)?.click();
  });
  const fields = [...document.querySelectorAll('[data-setting]')];
  const searchEngine = byId('search-engine');
  const passwordList = byId('password-list');
  const passwordStatus = byId('passwords-status');
  const passwordFilter = byId('password-filter');
  let savedLogins;
  const profile = byId('autofill-profile');
  const refreshFilters = document.querySelector('[data-action="filter-update"]');
  const importFilters = document.querySelector('[data-action="filter-import"]');
  const checkUpdate = document.querySelector('[data-action="update-check"]');
  let savingProfile = false;
  let profileSource;
  let profileDraft;
  let profileLoad = 0;
  let dateFormat;
  let state;
  const siteControls = new Map();
  const permissionLabels = { ask: 'Ask', allow: 'Allow', block: 'Block', interaction: 'After interaction' };
  const settingsSearch = createSettingsSearch(sections, navigation, (section) => act('settings-section', section));

  function button(label, callback) {
    const element = document.createElement('button');
    element.className = 'settings-button';
    element.type = 'button';
    element.textContent = t(label);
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

  const expandedExtensions = new Set();
  function extensionDetails({ id, name, access, fromStore, busy, privateAllowed, privateSupport }) {
    const details = document.createElement('div');
    details.className = 'extension-details';
    details.id = 'extension-' + id;
    const toggle = button('Details', () => setExpanded(details.hidden));
    toggle.dataset.extensionAction = id + '-details';
    toggle.setAttribute('aria-label', t('Details') + ' · ' + name);
    toggle.setAttribute('aria-controls', details.id);
    function setExpanded(open) {
      if (open) expandedExtensions.add(id);
      else expandedExtensions.delete(id);
      toggle.setAttribute('aria-expanded', String(open));
      details.hidden = !open;
    }
    setExpanded(expandedExtensions.has(id));
    const permissions = document.createElement('dl');
    for (const [label, entries] of [['Permissions', access.permissions], ['Requested sites', access.sites],
      ['Optional access', access.optional]]) {
      const title = document.createElement('dt');
      title.textContent = t(label);
      const values = document.createElement('dd');
      if (!entries.length) values.textContent = t('None listed');
      for (const entry of entries) {
        const tag = document.createElement('bdi');
        tag.textContent = entry;
        values.append(tag);
      }
      permissions.append(title, values);
    }
    const note = document.createElement('p');
    note.textContent = t('These are the permissions the extension requests. Some may be optional or unsupported.');
    const actions = document.createElement('div');
    actions.className = 'extension-actions';
    const source = document.createElement('span');
    source.textContent = fromStore ? 'Chrome Web Store' : t('Unpacked extension');
    actions.append(source);
    if (fromStore) {
      const listing = button('View in store', () => act('extension-listing', id));
      listing.dataset.extensionAction = id + '-listing';
      actions.append(listing);
    }
    const update = button(busy ? 'Working' : fromStore ? 'Check for update' : 'Reload', () => act('update-extension', id));
    update.dataset.extensionAction = id + '-update';
    update.setAttribute('aria-busy', String(busy));
    update.disabled = busy;
    actions.append(update);
    const privacy = document.createElement('label');
    privacy.className = 'setting-line extension-private';
    const caption = document.createElement('span');
    caption.textContent = t('Allow in private tabs');
    const hint = document.createElement('small');
    hint.textContent = t(privateSupport === 'forbidden' ? 'This extension does not allow private browsing.' :
      privateSupport !== 'content' ? 'This extension has no compatible page scripts or styles.' :
        'Only page scripts and styles run. Background features and extension APIs are unavailable. Reload open pages after changes.');
    caption.append(hint);
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('role', 'switch');
    input.setAttribute('aria-label', t('Allow in private tabs') + ' · ' + name);
    input.dataset.extensionAction = id + '-private';
    input.disabled = busy || privateSupport !== 'content';
    input.checked = privateAllowed;
    input.addEventListener('change', () => {
      input.checked = privateAllowed;
      act('private-extension', id);
    });
    privacy.append(caption, input);
    details.append(permissions, note, privacy, actions);
    return { toggle, details };
  }

  const historyBatch = 200;
  let historyLimit = historyBatch;
  function showHistory() {
    const more = byId('more-history');
    more.hidden = true;
    const query = byId('history-filter').value.trim().toLowerCase();
    const pages = [];
    for (const entry of state.visitHistory) {
      if (query && !(entry.title + ' ' + entry.url).toLowerCase().includes(query)) continue;
      if (pages.length === historyLimit) {
        more.hidden = false;
        break;
      }
      pages.push(entry);
    }
    byId('visited-pages').replaceChildren(...pages.map(({ id, title, url, used }) => {
      const item = row(title, dateFormat.format(used) + ' · ' + url, button('Open', () => act('history-page', id)));
      const origin = new URL(url).origin;
      item.prepend(window.paperLibrary.bookmarkIcon({ icon: state.historyIcons[origin] }));
      return item;
    }));
  }

  function showBookmarks() {
    const groups = new Map();
    for (const entry of state.bookmarks) {
      const folder = entry.folder || '';
      if (!groups.has(folder)) groups.set(folder, []);
      groups.get(folder).push(entry);
    }
    const manager = byId('bookmark-manager');
    byId('bookmarks-empty').hidden = Boolean(state.bookmarks.length);
    manager.replaceChildren();
    for (const [folder, entries] of [...groups].sort(([left], [right]) => left.localeCompare(right))) {
      const heading = document.createElement('h2');
      heading.textContent = folder || t('Unfiled');
      const list = document.createElement('ul');
      list.className = 'history-list';
      list.append(...entries.map((entry) => {
        const open = button('Open', () => act('open-favorite', entry.id));
        open.dataset.bookmarkId = entry.id;
        const item = row(entry.title, entry.url, open, button('Edit', () => window.paperLibrary.edit(entry)));
        item.dataset.bookmarkId = entry.id;
        item.prepend(window.paperLibrary.bookmarkIcon(entry));
        return item;
      }));
      manager.append(heading, list);
    }
  }

  const downloadFilter = byId('download-filter');
  window.paper.onDownloads(downloads => {
    if (state?.panel !== 'downloads') return;
    state.downloads = downloads;
    showDownloads();
  });
  const renderDownloads = createDownloadList(byId('download-list'), (id, command) => act('download-action', { id, command }));
  downloadFilter.addEventListener('input', showDownloads);
  byId('clear-downloads').addEventListener('click', () => act('download-action', { command: 'clear' }));
  function showDownloads() {
    const term = downloadFilter.value.trim().toLowerCase();
    const matches = state.downloads.filter(entry => entry.filename.toLowerCase().includes(term));
    const empty = byId('downloads-empty');
    empty.hidden = matches.length > 0;
    empty.textContent = t(term ? 'No matching downloads.' : 'No downloads yet.');
    byId('clear-downloads').disabled = !state.downloads.some(entry => !entry.active);
    renderDownloads(matches);
  }

  function showSiteSettings(site, previous) {
    if (site.origin !== previous?.origin) {
      byId('site-title').textContent = new URL(site.origin).host;
      byId('site-origin').textContent = site.origin;
      siteControls.clear();
      const rows = site.rules.map(({ id, label, allow }) => {
        const line = document.createElement('label');
        const caption = document.createElement('span');
        const select = document.createElement('select');
        line.className = 'setting-line';
        caption.textContent = t(label);
        select.dataset.permission = id;
        select.append(new Option('', 'default'));
        if (allow) select.append(new Option(t('Allow'), 'allow'));
        select.append(new Option(t('Block'), 'block'));
        select.addEventListener('pointerenter', (event) => select.toggleAttribute('data-pointer-hover', event.pointerType !== 'touch'));
        select.addEventListener('pointerleave', () => select.removeAttribute('data-pointer-hover'));
        select.addEventListener('change', () => act('site-permission', { origin: site.origin, id, value: select.value }));
        line.append(caption, select);
        siteControls.set(id, select);
        return line;
      });
      byId('site-permissions').replaceChildren(...rows);
    }
    for (const { id, value, fallback } of site.rules) {
      const select = siteControls.get(id);
      select.options[0].textContent = t('Default') + ' (' + t(permissionLabels[fallback]) + ')';
      select.value = value;
    }
    byId('site-reset').disabled = !site.changed;
  }

  function showPasswords(open) {
    savedLogins = undefined;
    passwordFilter.value = '';
    passwordList.replaceChildren();
    passwordList.hidden = true;
    passwordStatus.hidden = !open;
    passwordStatus.textContent = open ? t('Loading saved logins') : '';
    if (open) act('show-passwords');
  }

  function renderPasswords() {
    if (state?.panel !== 'passwords' || !savedLogins) return;
    const { logins, error } = savedLogins;
    const query = passwordFilter.value.trim().toLowerCase();
    const matches = logins.filter(({ origin, username }) => origin.toLowerCase().includes(query) ||
      username.toLowerCase().includes(query));
    passwordStatus.textContent = t(error) || t(!logins.length ? 'Saved logins will appear here.' :
      matches.length ? '' : 'No saved logins match your filter.');
    passwordStatus.hidden = !passwordStatus.textContent;
    passwordList.hidden = !matches.length;
    const focused = passwordList.contains(document.activeElement) && document.activeElement.dataset.loginAction;
    passwordList.replaceChildren(...matches.map(({ id, origin, username, icon }) => {
      const host = new URL(origin).host;
      const account = document.createElement('bdi');
      account.textContent = username || t('Password only');
      const controls = document.createElement('div');
      controls.className = 'login-controls';
      for (const [label, action] of [['View & edit', 'edit-password'], ['Remove', 'remove-password']]) {
        const control = button(label, () => act(action, id));
        control.setAttribute('aria-label', t(label) + ' · ' + t('saved login for') + ' ' + host + ' · ' + account.textContent);
        control.dataset.loginAction = id + '-' + action;
        controls.append(control);
      }
      const item = row(host, '', controls);
      item.querySelector('strong').title = origin;
      item.querySelector('small').append(account);
      const art = document.createElement('span');
      art.className = 'login-site';
      art.append(window.paperLibrary.bookmarkIcon({ icon }));
      item.prepend(art);
      return item;
    }));
    if (focused) {
      const control = [...passwordList.querySelectorAll('button')].find(({ dataset }) => dataset.loginAction === focused);
      (control || passwordFilter).focus({ preventScroll: true });
    }
  }

  for (const link of navigation) {
    link.draggable = false;
    link.addEventListener('click', (event) => {
      event.preventDefault();
      settingsSearch.clear();
      act('settings-section', link.dataset.section);
    });
  }
  function openProjectLink(event) {
    if (event.type === 'auxclick' && event.button !== 1) return;
    event.preventDefault();
    const actions = { 'paper-website': 'open-website', 'paper-repository': 'open-repository', 'paper-license': 'open-license',
      'paper-privacy': 'open-privacy', 'report-issue': 'report-issue' };
    act(actions[event.currentTarget.id]);
  }
  for (const link of document.querySelectorAll('.project-links a')) {
    link.addEventListener('click', openProjectLink);
    link.addEventListener('auxclick', openProjectLink);
  }
  for (const button of document.querySelectorAll('[data-action]')) {
    button.addEventListener('click', () => act(button.dataset.action));
  }
  // Hovering a label can also match :hover on its associated select in Chromium.
  for (const select of document.querySelectorAll('.setting-line > select')) {
    select.addEventListener('pointerenter', (event) => select.toggleAttribute('data-pointer-hover', event.pointerType !== 'touch'));
    select.addEventListener('pointerleave', () => select.removeAttribute('data-pointer-hover'));
  }
  for (const control of fields) control.addEventListener('change', () => {
    if (control.type === 'radio' && !control.checked) return;
    act('setting', { name: control.dataset.setting, value: control.type === 'checkbox' ? control.checked : control.value.trim() });
  });
  byId('close-settings').addEventListener('click', () => act('close-panel', state?.panel));
  byId('history-filter').addEventListener('input', () => {
    historyLimit = historyBatch;
    showHistory();
  });
  byId('more-history').addEventListener('click', () => {
    historyLimit += historyBatch;
    showHistory();
    byId('visited-pages').children[historyLimit - historyBatch]?.querySelector('button')?.focus();
  });
  byId('bookmark-add').addEventListener('click', () => window.paperLibrary.edit());
  byId('open-site-settings').addEventListener('click', () => act('settings-section', 'sites'));
  byId('site-lookup').addEventListener('submit', (event) => {
    event.preventDefault();
    act('site-settings', byId('site-address').value);
  });
  searchEngine.addEventListener('change', () => act('search-engine', searchEngine.value));
  passwordFilter.addEventListener('input', renderPasswords);
  function profileChanges(values) {
    return Object.fromEntries(Object.entries(values)
      .filter(([name, value]) => value !== (profileSource?.[name] || '')));
  }

  async function writeProfile(action) {
    if (savingProfile || (action === 'save' && !profileSource)) return;
    savingProfile = true;
    profile.setAttribute('aria-busy', 'true');
    const generation = profileLoad;
    const values = Object.fromEntries(new FormData(profile));
    const edits = action === 'save' ? profileChanges(values) : undefined;
    try {
      const result = await window.paper.writeAutofillProfile(action, edits);
      if (result && generation === profileLoad) {
        profileSource = result.profile;
        for (const input of profile.querySelectorAll('input[name]')) {
          if (input.value === values[input.name]) input.value = profileSource[input.name] || '';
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

  async function readProfile() {
    const generation = ++profileLoad;
    profileSource = undefined;
    profile.reset();
    const result = await window.paper.writeAutofillProfile('read');
    if (!result || generation !== profileLoad) return;
    profileSource = result.profile;
    const edits = profileDraft?.tab === state.activeId ? profileDraft.values : {};
    profileDraft = undefined;
    for (const input of profile.querySelectorAll('input[name]')) {
      if (input.value === '') input.value = edits[input.name] ?? profileSource[input.name] ?? '';
    }
  }

  function clearProfileFields() {
    profileLoad++;
    profileSource = undefined;
    profile.reset();
  }

  window.paper.onClearSearch(settingsSearch.clear);
  window.paper.onFocusAbout(() => {
    settingsSearch.clear();
    byId('settings-content').scrollTop = 0;
    byId('about-title').focus({ preventScroll: true });
  });

  window.paper.onProfileCleared(() => {
    profileDraft = undefined;
    clearProfileFields();
    if (state?.panel === 'autofill') profileSource = {};
  });

  window.paper.onHidden(() => {
    window.paperLibrary.dismissEditor();
    if (state?.panel === 'autofill') {
      if (profileSource || !profileDraft) {
        profileDraft = { tab: state.activeId, values: profileChanges(Object.fromEntries(new FormData(profile))) };
      }
      clearProfileFields();
    }
    if (state?.panel === 'passwords') showPasswords(false);
    if (!state) return;
    state = { ...state, panel: '' };
  });

  window.paper.onState((next) => {
    const previous = state;
    state = next.panel === previous?.panel ? { ...previous, ...next } : next;
    if ((state.panel === 'history' && !state.visitHistory) || (state.panel === 'bookmarks' && !state.bookmarks)) {
      state = previous;
      return;
    }
    const changedLanguage = setLanguage(state.language);
    if (changedLanguage) {
      dateFormat = new Intl.DateTimeFormat(state.language, { dateStyle: 'medium', timeStyle: 'short' });
      document.title = byId(state.panel)?.querySelector('h1')?.textContent + ' · Paper';
      if (savedLogins) renderPasswords();
    }
    document.documentElement.dataset.theme = state.theme;
    document.documentElement.toggleAttribute('data-private', state.privateMode);
    document.documentElement.toggleAttribute('data-energy-saver', state.savingEnergy);
    if (!previous || changedLanguage) {
      searchEngine.replaceChildren(...state.searchEngines.map(({ id, label }) => new Option(t(label), id)));
      searchEngine.disabled = state.privateMode;
      document.querySelectorAll('[data-regular]').forEach((entry) => { entry.hidden = state.privateMode; });
      document.querySelectorAll('[data-private-only]').forEach((entry) => { entry.hidden = !state.privateMode; });
    }
    if (!previous || changedLanguage) {
      const links = navigation.filter(link => !link.hidden);
      compactSections.replaceChildren(...links.map(link => {
        const label = [...link.childNodes].filter(node => node.nodeType === Node.TEXT_NODE)
          .map(node => node.textContent).join('').trim();
        return new Option(label, link.dataset.section);
      }));
    }
    compactSections.value = state.panel === 'site' ? 'sites' : state.panel;
    if (state.panel === 'site') showSiteSettings(state.site, changedLanguage ? undefined : previous?.site);
    if (state.panel === 'sites' && (changedLanguage || JSON.stringify(state.managedOrigins) !== JSON.stringify(previous?.managedOrigins))) {
      byId('sites-empty').hidden = Boolean(state.managedOrigins.length);
      byId('sites-list').replaceChildren(...state.managedOrigins.map((origin) =>
        row(new URL(origin).host, origin, button('Settings', () => act('site-settings', origin)))));
    }
    if (state.settingsURL !== previous?.settingsURL || state.panel !== previous?.panel) {
      for (const link of navigation) {
        if (state.panel === link.dataset.section || (state.panel === 'site' && link.dataset.section === 'sites')) {
          link.setAttribute('aria-current', 'page');
        }
        else link.removeAttribute('aria-current');
      }
      if (location.href !== state.settingsURL) history.replaceState(null, '', state.settingsURL);
      const heading = byId(state.panel)?.querySelector('h1');
      if (heading) {
        document.title = heading.textContent + ' · Paper';
        byId('settings-content').scrollTop = 0;
        heading.focus({ preventScroll: true });
      }
      if (state.panel === 'passwords' || previous?.panel === 'passwords') showPasswords(state.panel === 'passwords');
      if (state.panel === 'autofill') void readProfile();
      else {
        profileDraft = undefined;
        clearProfileFields();
      }
    }
    searchEngine.value = state.searchEngine;
    byId('search-engine-help').textContent = t(state.searchEngine === 'custom' && !state.options?.customSearch
      ? 'Add a custom URL to use this engine. Searches use Google in the meantime.'
      : 'Used by the address bar and start page.');
    if (state.options) for (const control of fields) {
      const value = state.options[control.dataset.setting];
      if (control.type === 'checkbox') control.checked = Boolean(value);
      else if (control.type === 'radio') control.checked = control.value === value;
      else if (control.tagName === 'SELECT' || document.activeElement !== control) control.value = value || '';
    }
    if (state.panel === 'performance') {
      byId('energy-status').textContent = t(state.savingEnergy ? 'Active on battery. Animations and background activity are reduced.' :
        'Reduce animations and background activity while on battery.');
      byId('graphics-status').textContent = t(state.graphics.status);
      byId('graphics-restart').hidden = !state.graphics.restart;
    }
    const filtering = Boolean(state.pendingFilter);
    refreshFilters.disabled = importFilters.disabled = filtering;
    refreshFilters.setAttribute('aria-busy', String(state.pendingFilter === 'filter-update'));
    importFilters.setAttribute('aria-busy', String(state.pendingFilter === 'filter-import'));
    checkUpdate.disabled = state.checkingUpdate;
    checkUpdate.setAttribute('aria-busy', String(state.checkingUpdate));
    if (state.panel === 'appearance') {
      const { themeMode } = state.options;
      for (const input of document.querySelectorAll('input[name="theme"]')) {
        input.nextElementSibling.dataset.swatch = input.value === 'default' ? themeMode :
          input.value + (themeMode === 'dark' ? '-dark' : '');
      }
      const chooseHTML = byId('import-home');
      const restoreHome = byId('reset-home');
      restoreHome.hidden = !state.customStart;
      chooseHTML.disabled = restoreHome.disabled = state.importingHome;
      chooseHTML.setAttribute('aria-busy', String(state.importingHome));
      restoreHome.setAttribute('aria-busy', String(state.importingHome));
      const homeStatus = t(state.customStart ? 'Using a local copy. External resources are blocked.' :
        'Use a self-contained HTML file for Home and new tabs.');
      if (byId('home-status').textContent !== homeStatus) byId('home-status').textContent = homeStatus;
      const preview = byId('wallpaper-preview');
      const choose = byId('choose-wallpaper');
      const reset = byId('reset-wallpaper');
      preview.hidden = !state.wallpaperURL;
      if (state.wallpaperURL && preview.getAttribute('src') !== state.wallpaperURL) preview.src = state.wallpaperURL;
      if (!state.wallpaperURL) preview.removeAttribute('src');
      reset.hidden = !state.wallpaperURL;
      choose.disabled = reset.disabled = state.wallpaperBusy;
      choose.setAttribute('aria-busy', String(state.wallpaperBusy));
      reset.setAttribute('aria-busy', String(state.wallpaperBusy));
      const status = t(state.wallpaperBusy ? 'Updating wallpaper' : state.wallpaperURL ? 'Custom image' : 'Theme background');
      if (byId('wallpaper-status').textContent !== status) byId('wallpaper-status').textContent = status;
    }
    const toggleBar = byId('bookmark-toolbar-toggle');
    toggleBar.textContent = t(state.toolbarBookmarks ? 'Hide bookmarks bar' : 'Show bookmarks bar');
    toggleBar.setAttribute('aria-pressed', String(state.toolbarBookmarks));
    if (state.panel === 'history' && (changedLanguage || previous?.panel !== 'history' || previous.libraryRevision !== state.libraryRevision)) showHistory();
    if (state.panel === 'bookmarks' && (changedLanguage || previous?.panel !== 'bookmarks' || previous.bookmarksRevision !== state.bookmarksRevision)) showBookmarks();
    if (state.panel === 'downloads') showDownloads();
    if (state.panel === 'extensions' && (changedLanguage || previous?.panel !== 'extensions' ||
        JSON.stringify(previous.extensions) !== JSON.stringify(state.extensions))) {
      byId('extensions-empty').hidden = Boolean(state.extensions.length);
      const list = byId('extension-list');
      const focusedAction = list.contains(document.activeElement) && document.activeElement.dataset.extensionAction;
      list.replaceChildren(...state.extensions.map(extension => {
        const { id, name, version, icon, pinned, hasPopup, hasOptions } = extension;
        const controls = document.createElement('div');
        controls.className = 'extension-controls';
        const add = (label, action) => {
          const control = button(label, () => act(action, id));
          control.setAttribute('aria-label', t(label) + ' ' + name);
          control.dataset.extensionAction = id + '-' + action;
          controls.append(control);
          return control;
        };
        if (hasPopup) add('Open', 'open-extension');
        if (hasOptions) add('Options', 'extension-options');
        add(pinned ? 'Unpin' : 'Pin', 'pin-extension');
        const { toggle, details } = extensionDetails(extension);
        controls.append(toggle);
        add('Remove', 'remove-extension').disabled = extension.busy;
        const art = document.createElement('span');
        art.className = 'extension-art';
        art.append(createExtensionIcon(icon, name));
        const item = row(name, 'Version ' + version, controls);
        item.prepend(art);
        item.append(details);
        return item;
      }));
      if (focusedAction) [...list.querySelectorAll('[data-extension-action]')].find((control) =>
        control.dataset.extensionAction === focusedAction)?.focus();
    }
    if (state.panel === 'about') {
      const { chromium, electron } = state.about;
      byId('paper-version').textContent = `Version ${state.version} · Chromium ${chromium} · Electron ${electron}`;
      byId('paper-website').href = state.about.website;
      byId('paper-repository').href = state.about.repository;
      byId('paper-license').href = state.about.license;
      byId('paper-privacy').href = state.about.privacy;
      byId('report-issue').href = state.about.issues;
      byId('paper-beta-note').hidden = !state.version.includes('-beta.');
    }
    window.paperLibrary.render(state, previous);
    settingsSearch.update(state);
    if (!previous && state.restoredScroll > 0) byId('settings-content').scrollTop = state.restoredScroll;
  });
  window.paper.onSavedPasswords((result) => {
    if (state?.panel !== 'passwords') return;
    savedLogins = { ...result, logins: result.logins.toSorted((left, right) =>
      left.origin.localeCompare(right.origin) || left.username.localeCompare(right.username)) };
    renderPasswords();
  });
  window.paper.ready();
})();
