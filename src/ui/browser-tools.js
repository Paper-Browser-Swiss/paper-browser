(() => {
  const byId = (id) => document.getElementById(id);
  const act = (name, value) => window.paper.action(name, value);
  const fields = [...document.querySelectorAll('[data-setting]')];
  const panelNames = ['downloads', 'bookmarks', 'extensions', 'autofill'];
  const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const bar = byId('bookmark-bar');
  const bookmarkSlot = byId('bookmark-slot');
  let state;

  new ResizeObserver(([entry]) => act('bookmark-bar-height', Math.round(entry.contentRect.height))).observe(bookmarkSlot);

  function bookmarkIcon(entry) {
    const icon = document.createElement(entry.icon ? 'img' : 'span');
    icon.className = 'bookmark-site-icon';
    icon.setAttribute('aria-hidden', 'true');
    if (entry.icon) {
      icon.alt = '';
      icon.draggable = false;
      icon.src = entry.icon;
    } else {
      icon.classList.add('glyph');
      icon.textContent = '\uE774';
    }
    return icon;
  }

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
    manager.replaceChildren();
    for (const [folder, entries] of [...groups].sort(([left], [right]) => left.localeCompare(right))) {
      const heading = document.createElement('h2');
      heading.textContent = folder || 'Unfiled';
      const list = document.createElement('ul');
      list.className = 'history-list';
      list.append(...entries.map((entry) => {
        const item = row(entry.title, entry.url, button('Open', () => act('open-favorite', entry.id)),
          button('Edit', () => window.paperLibrary.edit(entry)));
        item.prepend(bookmarkIcon(entry));
        return item;
      }));
      manager.append(heading, list);
    }
  }

  function showDownloads() {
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

  const find = byId('find-text');
  const count = byId('find-count');
  const findText = (direction) => act('find-text', { text: find.value, direction });
  find.addEventListener('input', () => { if (!find.value) count.textContent = ''; findText(); });
  byId('find-bar').addEventListener('submit', (event) => { event.preventDefault(); findText('next'); });
  byId('find-previous').addEventListener('click', () => findText('previous'));
  byId('find-close').addEventListener('click', () => act('find-close'));
  find.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.shiftKey) { event.preventDefault(); findText('previous'); }
  });
  window.paper.onFocusFind(() => { find.focus(); find.select(); });
  window.paper.onFindResult(({ activeMatchOrdinal, matches }) => { count.textContent = `${activeMatchOrdinal} / ${matches}`; });
  byId('history-filter').addEventListener('input', showHistory);
  byId('bookmark-add').addEventListener('click', () => window.paperLibrary.edit());
  byId('autofill-profile').addEventListener('submit', (event) => {
    event.preventDefault();
    act('save-profile', Object.fromEntries(new FormData(event.target)));
    event.target.reset();
  });
  for (const control of document.querySelectorAll('[data-action], [data-close-panel]')) control.addEventListener('click', () => {
    if (control.dataset.closePanel) act('close-panel', control.dataset.closePanel);
    else act(control.dataset.action);
  });
  for (const control of fields) control.addEventListener('change', () => {
    if (control.type === 'radio' && !control.checked) return;
    act('setting', { name: control.dataset.setting, value: control.type === 'checkbox' ? control.checked : control.value.trim() });
  });
  window.paper.onState((next) => {
    const previous = state;
    state = next;
    for (const panel of panelNames) if (byId(panel)) byId(panel).hidden = state.panel !== panel;
    byId('private-label').hidden = !state.privateMode;
    byId('menu').title = state.privateMode ? 'Paper menu · Private browsing' : 'Paper menu';
    byId('add-favorite').hidden = state.privateMode;
    byId('browser-options').hidden = state.privateMode;
    byId('appearance-options').hidden = state.privateMode;
    byId('manage-passwords').disabled = state.privateMode;
    byId('find-bar').hidden = !state.find;
    if (!state.find) count.textContent = '';
    if (state.options) for (const control of fields) {
      if (control.type === 'checkbox') control.checked = Boolean(state.options[control.dataset.setting]);
      else if (control.type === 'radio') control.checked = control.value === state.options[control.dataset.setting];
      else if (document.activeElement !== control) control.value = state.options[control.dataset.setting] || '';
    }
    const toggleBar = byId('bookmark-toolbar-toggle');
    toggleBar.textContent = state.toolbarBookmarks ? 'Hide bookmarks bar' : 'Show bookmarks bar';
    toggleBar.setAttribute('aria-pressed', String(state.toolbarBookmarks));
    const showBookmarksBar = Boolean(state.toolbarBookmarks && state.favorites.length);
    if (showBookmarksBar && (state.libraryRevision !== previous?.libraryRevision || !previous?.toolbarBookmarks)) {
      bar.replaceChildren(...state.favorites.slice(0, 30).map((entry) => {
        const link = button('', () => act('open-favorite', entry.id));
        const label = document.createElement('span');
        label.textContent = entry.title;
        link.title = entry.url;
        link.append(bookmarkIcon(entry), label);
        return link;
      }));
    }
    bar.inert = !showBookmarksBar;
    bookmarkSlot.classList.toggle('open', showBookmarksBar);
    if (state.panel === 'history' && (previous?.panel !== 'history' || previous.libraryRevision !== state.libraryRevision)) showHistory();
    if (state.panel === 'bookmarks' && (previous?.panel !== 'bookmarks' || previous.libraryRevision !== state.libraryRevision)) showBookmarks();
    if (state.panel === 'downloads') showDownloads();
    if (state.panel === 'extensions') byId('extension-list').replaceChildren(...state.extensions.map(({ id, name, version }) =>
      row(name, version, button('Remove', () => act('remove-extension', id)))));
  });
})();
