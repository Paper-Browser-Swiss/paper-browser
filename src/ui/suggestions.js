const list = document.getElementById('suggestions');
let currentToken;
let currentButtons = [];

window.suggestions.onItems(({ token, items, selected, theme }) => {
  document.documentElement.dataset.theme = theme;
  if (token !== currentToken) {
    currentToken = token;
    currentButtons = items.map(({ kind, label, hint }, index) => {
      const row = document.createElement('li');
      const button = document.createElement('button');
      const icon = document.createElement('span');
      const name = document.createElement('span');
      const source = document.createElement('span');
      button.type = 'button';
      icon.className = 'glyph';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = String.fromCodePoint({ favorite: 0xe734, search: 0xe823, site: 0xe774, password: 0xe8d7 }[kind] || 0xe721);
      icon.dataset.icon = { favorite: 'star', search: 'history', site: '' }[kind] ?? 'search';
      name.textContent = label;
      name.className = 'label';
      source.textContent = hint;
      source.className = 'hint';
      button.append(icon, name, source);
      button.addEventListener('mousedown', (event) => event.preventDefault());
      button.addEventListener('click', () => window.suggestions.pick(token, index));
      row.append(button);
      return button;
    });
    list.replaceChildren(...currentButtons.map((button) => button.parentElement));
  }
  for (const [index, button] of currentButtons.entries()) button.classList.toggle('active', index === selected);
  currentButtons[selected]?.scrollIntoView({ block: 'nearest' });
});
