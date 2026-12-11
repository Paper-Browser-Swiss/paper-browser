(() => {
  const byId = (id) => document.getElementById(id);
  const act = (name, value) => window.paper.action(name, value);
  const bar = byId('bookmark-bar');
  const bookmarkSlot = byId('bookmark-slot');
  let state;

  new ResizeObserver(([entry]) => act('bookmark-bar-height', Math.round(entry.contentRect.height))).observe(bookmarkSlot);

  function button(label, callback) {
    const element = document.createElement('button');
    element.className = 'settings-button';
    element.type = 'button';
    element.textContent = label;
    element.addEventListener('click', callback);
    return element;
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
  window.paper.onState((next) => {
    const previous = state;
    state = next;
    byId('private-label').hidden = !state.privateMode;
    byId('menu').title = state.privateMode ? 'Paper menu · Private browsing' : 'Paper menu';
    byId('add-favorite').hidden = state.privateMode;
    byId('find-bar').hidden = !state.find;
    if (!state.find) count.textContent = '';
    const showBookmarksBar = Boolean(state.toolbarBookmarks && state.favorites.length);
    if (showBookmarksBar && (state.libraryRevision !== previous?.libraryRevision || !previous?.toolbarBookmarks)) {
      bar.replaceChildren(...state.favorites.slice(0, 30).map((entry) => {
        const link = button('', () => act('open-favorite', entry.id));
        link.addEventListener('contextmenu', (event) => {
          event.preventDefault();
          act('bookmark-menu', entry.id);
        });
        const label = document.createElement('span');
        label.textContent = entry.title;
        link.title = entry.url;
        link.append(window.paperLibrary.bookmarkIcon(entry), label);
        return link;
      }));
    }
    bar.inert = !showBookmarksBar;
    bookmarkSlot.classList.toggle('open', showBookmarksBar);
  });
})();
