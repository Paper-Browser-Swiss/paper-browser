(() => {
  const { t } = window.paperLanguage;
  const byId = (id) => document.getElementById(id);
  document.body.insertAdjacentHTML('beforeend', `
    <dialog class="favorite-editor" id="favorite-editor" aria-labelledby="favorite-title" closedby="any">
      <form id="favorite-form">
        <h2 id="favorite-title">Add favorite</h2>
        <p id="favorite-auto" hidden>Added automatically. Save to keep this favorite permanently.</p>
        <label for="favorite-url">Website address</label>
        <input id="favorite-url" type="text" autocomplete="off" required maxlength="16384">
        <label for="favorite-name">Name <span>(optional)</span></label>
        <input id="favorite-name" type="text" autocomplete="off" maxlength="160">
        <label for="favorite-folder">Folder <span>(optional)</span></label>
        <input id="favorite-folder" type="text" autocomplete="off" maxlength="120">
        <p id="favorite-error" role="status" hidden></p>
        <div class="favorite-actions">
          <button type="button" id="remove-favorite" class="settings-button" hidden>Remove</button>
          <button type="button" id="cancel-favorite" class="settings-button">Cancel</button>
          <button type="submit" class="settings-button">Save favorite</button>
        </div>
      </form>
    </dialog>
  `);
  const favorites = byId('favorite-list');
  const history = byId('history-list');
  const editor = byId('favorite-editor');
  const urlInput = byId('favorite-url');
  const nameInput = byId('favorite-name');
  const folderInput = byId('favorite-folder');
  folderInput.hidden = Boolean(favorites);
  folderInput.labels[0].hidden = Boolean(favorites);
  function editorLabels() {
    byId('favorite-title').textContent = favorites ? t(editedId ? 'Edit favorite' : 'Add favorite') :
      t(editedId ? 'Edit bookmark' : 'Add bookmark');
    editor.querySelector('[type=submit]').textContent = t(favorites ? 'Save favorite' : 'Save bookmark');
  }
  const editorError = byId('favorite-error');
  let dateFormat;
  let editedId;
  let saving = false;

  function middleClickBookmark(event) {
    if (event.button !== 1) return;
    const target = event.target.closest('button, [data-bookmark-id]');
    const id = target?.dataset.bookmarkId;
    if (!id) return;
    // Suppress Windows autoscroll on press. Open once, when the button is released.
    event.preventDefault();
    if (event.type === 'auxclick') window.paper.action('open-favorite-in-tab', id);
  }
  document.addEventListener('mousedown', middleClickBookmark);
  document.addEventListener('auxclick', middleClickBookmark);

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

  function button(label, className, glyph) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = className;
    item.setAttribute('aria-label', label);
    if (glyph) {
      const icon = document.createElement('span');
      icon.className = 'glyph';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = glyph;
      item.append(icon);
    }
    return item;
  }

  function dismissEditor() {
    if (!editor.open) return;
    editor.close();
    byId('favorite-form').reset();
    editedId = undefined;
  }

  function showEditor(entry) {
    window.paper.action('suggest-close');
    editedId = entry?.id;
    byId('favorite-auto').hidden = !(favorites && entry?.automatic);
    editorLabels();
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
        editorError.textContent = t(error);
        editorError.hidden = false;
      }
    } finally {
      saving = false;
    }
  }

  function favoriteTile(entry) {
    const row = document.createElement('li');
    const open = button(t('Open') + ' ' + entry.title, 'favorite-link');
    const edit = button(t('Edit') + ' ' + entry.title, 'favorite-edit', '\uE70F');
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
      const initial = document.createElement('span');
      initial.textContent = [...entry.title][0]?.toUpperCase() || '•';
      icon.append(initial);
    }
    label.textContent = entry.title;
    open.dataset.bookmarkId = entry.id;
    open.title = entry.automatic ? t('Automatic favorite') + ' · ' + entry.url : entry.url;
    open.append(icon, label);
    edit.title = t('Edit favorite');
    open.addEventListener('click', () => window.paper.action('open-favorite', entry.id));
    edit.addEventListener('click', () => showEditor(entry));
    row.append(open, edit);
    return row;
  }

  let moreFavorites;
  function renderFavorites(items) {
    moreFavorites?.disconnect();
    moreFavorites = undefined;
    favorites.hidden = !items.length;
    favorites.replaceChildren();
    const appendBatch = () => {
      const start = favorites.childElementCount;
      favorites.append(...items.slice(start, start + 60).map(favoriteTile));
      if (favorites.childElementCount < items.length) moreFavorites.observe(favorites.lastElementChild);
      else moreFavorites = undefined;
    };
    if (items.length > 60) {
      moreFavorites = new IntersectionObserver(([entry], observer) => {
        if (!entry.isIntersecting || observer !== moreFavorites) return;
        observer.disconnect();
        appendBatch();
      }, { root: byId('home'), rootMargin: '400px' });
    }
    appendBatch();
  }

  function renderHistory(items, readError, visits) {
    byId('clear-history').disabled = !items.length && !visits.length;
    const empty = byId('history-empty');
    empty.hidden = Boolean(items.length);
    empty.textContent = t(readError ? 'Paper couldn’t read the saved search history.' : 'No searches yet.');
    history.replaceChildren(...items.map(({ id, query, used }) => {
      const row = document.createElement('li');
      const open = button(t('Search again for') + ' ' + query, 'history-query');
      const remove = button(t('Remove {query} from history', { query }), 'icon-button', '\uE8BB');
      const text = document.createElement('bdi');
      const date = document.createElement('time');
      text.textContent = query;
      date.textContent = dateFormat.format(new Date(used));
      open.append(text, date);
      open.addEventListener('click', () => window.paper.action('repeat-search', id));
      remove.title = t('Remove search');
      remove.addEventListener('click', () => window.paper.action('remove-search', id));
      row.append(open, remove);
      return row;
    }));
  }

  byId('add-favorite')?.addEventListener('click', () => showEditor());
  byId('cancel-favorite').addEventListener('click', () => editor.close());
  byId('remove-favorite').addEventListener('click', () => save({ id: editedId, remove: true }));
  byId('favorite-form').addEventListener('submit', (event) => {
    event.preventDefault();
    save({ id: editedId, url: urlInput.value, title: nameInput.value, folder: folderInput.value });
  });

  window.paperLibrary = {
    edit: showEditor,
    dismissEditor,
    bookmarkIcon,
    render(state, previous) {
      if (state.language !== previous?.language) {
        dateFormat = new Intl.DateTimeFormat(state.language, { dateStyle: 'medium', timeStyle: 'short' });
        if (editor.open) editorLabels();
      }
      if (favorites) {
        favorites.closest('.favorites').hidden = !state.showFavorites;
        if (!state.showFavorites) dismissEditor();
        if (!state.showFavorites && previous?.showFavorites) renderFavorites([]);
        if (state.showFavorites && !state.panel && !state.active.url && state.favorites) renderFavorites(state.favorites);
      }
      if (history && state.panel === 'history' && (previous?.panel !== 'history' ||
          state.language !== previous.language || state.libraryRevision !== previous.libraryRevision)) {
        renderHistory(state.searchHistory, state.libraryError, state.visitHistory);
      }
      if (previous?.activeId !== state.activeId || (state.panel !== 'bookmarks' && (state.panel || state.active.url))) {
        dismissEditor();
      }
    },
  };
})();
