(() => {
  const byId = (id) => document.getElementById(id);
  const favorites = byId('favorite-list');
  const history = byId('history-list');
  const editor = byId('favorite-editor');
  const urlInput = byId('favorite-url');
  const nameInput = byId('favorite-name');
  const folderInput = byId('favorite-folder');
  const editorError = byId('favorite-error');
  const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  let editedId;
  let saving = false;

  function button(label, className) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = className;
    item.setAttribute('aria-label', label);
    return item;
  }

  function showEditor(entry) {
    window.paper.action('suggest-close');
    editedId = entry?.id;
    byId('favorite-title').textContent = entry ? 'Edit favorite' : 'Add favorite';
    byId('remove-favorite').hidden = !entry;
    urlInput.value = entry?.url || '';
    nameInput.value = entry?.title || '';
    folderInput.value = entry?.folder || '';
    editorError.hidden = true;
    editor.showModal();
    urlInput.focus();
  }

  async function save(change) {
    if (saving) return;
    saving = true;
    try {
      const error = await window.paper.editFavorite(change);
      if (!editor.open) return;
      if (!error) editor.close();
      else {
        editorError.textContent = error;
        editorError.hidden = false;
      }
    } finally {
      saving = false;
    }
  }

  function renderFavorites(items) {
    favorites.hidden = !items.length;
    favorites.replaceChildren(...items.map((entry) => {
      const row = document.createElement('li');
      const open = button('Open ' + entry.title, 'favorite-link');
      const edit = button('Edit ' + entry.title, 'favorite-edit glyph');
      const icon = document.createElement('span');
      const label = document.createElement('span');
      icon.className = 'favorite-initial';
      icon.setAttribute('aria-hidden', 'true');
      if (entry.icon) {
        const image = document.createElement('img');
        image.alt = '';
        image.draggable = false;
        image.src = entry.icon;
        icon.append(image);
      } else {
        icon.textContent = [...entry.title][0]?.toUpperCase() || '•';
      }
      label.textContent = entry.title;
      open.title = entry.url;
      open.append(icon, label);
      edit.textContent = String.fromCodePoint(0xe712);
      edit.title = 'Edit favorite';
      open.addEventListener('click', () => window.paper.action('open-favorite', entry.id));
      edit.addEventListener('click', () => showEditor(entry));
      row.append(open, edit);
      return row;
    }));
  }

  function renderHistory(items, readError) {
    byId('clear-history').disabled = !items.length;
    const empty = byId('history-empty');
    empty.hidden = Boolean(items.length);
    empty.textContent = readError ? 'Paper couldn’t read the saved search history.' : 'No searches yet.';
    history.replaceChildren(...items.map(({ id, query, used }) => {
      const row = document.createElement('li');
      const open = button('Search again for ' + query, 'history-query');
      const remove = button('Remove ' + query + ' from history', 'icon-button glyph');
      const text = document.createElement('bdi');
      const date = document.createElement('time');
      text.textContent = query;
      date.textContent = dateFormat.format(new Date(used));
      open.append(text, date);
      open.addEventListener('click', () => window.paper.action('repeat-search', id));
      remove.textContent = String.fromCodePoint(0xe8bb);
      remove.title = 'Remove search';
      remove.addEventListener('click', () => window.paper.action('remove-search', id));
      row.append(open, remove);
      return row;
    }));
  }

  byId('add-favorite').addEventListener('click', () => showEditor());
  byId('cancel-favorite').addEventListener('click', () => editor.close());
  byId('remove-favorite').addEventListener('click', () => save({ id: editedId, remove: true }));
  byId('favorite-form').addEventListener('submit', (event) => {
    event.preventDefault();
    save({ id: editedId, url: urlInput.value, title: nameInput.value, folder: folderInput.value });
  });

  window.paperLibrary = {
    edit: showEditor,
    render(state, previous) {
      byId('history').hidden = state.panel !== 'history';
      if (state.libraryRevision !== previous?.libraryRevision) renderFavorites(state.favorites);
      if (state.panel === 'history' && (previous?.panel !== 'history' ||
          state.libraryRevision !== previous.libraryRevision)) {
        renderHistory(state.searchHistory, state.libraryError);
      }
      if (state.panel !== 'bookmarks' && (state.panel || state.active.url) && editor.open) editor.close();
      if (state.panel === 'history' && previous?.panel !== 'history') byId('close-history').focus();
    },
  };
})();
