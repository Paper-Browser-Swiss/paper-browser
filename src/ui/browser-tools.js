(() => {
  const byId = (id) => document.getElementById(id);
  const act = (name, value) => window.paper.action(name, value);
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
  window.paper.onState((state) => {
    byId('private-label').hidden = !state.privateMode;
    byId('private-badge').hidden = !state.privateMode;
    document.documentElement.toggleAttribute('data-private', state.privateMode);
    const menu = byId('menu');
    const name = window.paperLanguage.t(state.privateMode ? 'Paper menu · Private browsing' : 'Paper menu');
    menu.classList.toggle('update-available', state.updateAvailable);
    byId('menu-update').hidden = !state.updateAvailable;
    menu.title = state.updateAvailable ? name + ' · ' + window.paperLanguage.t('Update Paper') : name;
    menu.setAttribute('aria-label', menu.title);
    byId('add-favorite').hidden = state.privateMode;
    byId('find-bar').hidden = !state.find;
    if (!state.find) count.textContent = '';
  });
})();
