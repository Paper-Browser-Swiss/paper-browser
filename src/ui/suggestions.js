const { t, setLanguage } = window.paperLanguage;
const list = document.getElementById('suggestions');
let currentToken;
let currentButtons = [];

function highlight(node, pattern) {
  const text = node.textContent;
  let end = 0;
  const pieces = [];
  for (const match of text.matchAll(pattern)) {
    if (match.index >= 512) break;
    const bold = document.createElement('strong');
    bold.textContent = match[0];
    pieces.push(text.slice(end, match.index), bold);
    end = match.index + match[0].length;
  }
  if (end) node.replaceChildren(...pieces, text.slice(end));
}

window.suggestions.onItems(({ token, items, selected, field, terms, theme, language }) => {
  setLanguage(language);
  document.documentElement.dataset.theme = theme;
  if (token !== currentToken) {
    currentToken = token;
    const pattern = terms.length && items.some(item => item.kind === 'page') &&
      new RegExp(terms.sort((a, b) => b.length - a.length).map(RegExp.escape).join('|'), 'giu');
    currentButtons = items.map(({ kind, label, hint, icon: favicon }, index) => {
      const row = document.createElement('li');
      const button = document.createElement('button');
      const icon = document.createElement('span');
      const name = document.createElement('span');
      const source = document.createElement('span');
      button.type = 'button';
      button.className = 'suggestion-choice';
      icon.className = 'glyph';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = String.fromCodePoint({ favorite: 0xe734, search: 0xe823, page: 0xe823, site: 0xe774, password: 0xe8d7 }[kind] || 0xe721);
      icon.dataset.icon = { favorite: 'star', search: 'history', page: 'history', site: '' }[kind] ?? 'search';
      if (kind === 'page') {
        row.className = 'history-page';
        button.setAttribute('aria-label', t('History') + ' · ' + label + ' · ' + hint);
        if (favicon) {
          const image = document.createElement('img');
          image.alt = '';
          image.draggable = false;
          image.onload = () => { icon.replaceChildren(image); delete icon.dataset.icon; };
          image.src = favicon;
        }
      }
      name.textContent = label;
      name.className = 'label';
      source.textContent = kind === 'favorite' || kind === 'page' ? hint : t(hint);
      source.className = 'hint';
      if (kind === 'page' && pattern) {
        highlight(name, pattern);
        highlight(source, pattern);
      }
      button.append(icon, name, source);
      button.addEventListener('click', () => window.suggestions.pick(token, index));
      row.append(button);
      if (field === 'address' || kind === 'page') {
        const dismiss = document.createElement('button');
        const close = document.createElement('span');
        dismiss.type = 'button';
        dismiss.className = 'suggestion-dismiss';
        dismiss.title = t('Remove suggestion');
        dismiss.setAttribute('aria-label', t('Remove suggestion for') + ' ' + label);
        close.className = 'glyph';
        close.setAttribute('aria-hidden', 'true');
        close.dataset.icon = 'close';
        close.textContent = '\uE8BB';
        dismiss.append(close);
        dismiss.addEventListener('click', () => window.suggestions.dismiss(token, index));
        row.append(dismiss);
      }
      row.addEventListener('mousedown', (event) => event.preventDefault());
      return button;
    });
    list.replaceChildren(...currentButtons.map((button) => button.parentElement));
  }
  for (const [index, button] of currentButtons.entries()) button.classList.toggle('active', index === selected);
  currentButtons[selected]?.scrollIntoView({ block: 'nearest' });
});
