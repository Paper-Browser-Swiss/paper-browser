const byId = (id) => document.getElementById(id);
const sheet = byId('sheet');
let current;

function choose(response) {
  if (!current || !sheet.open) return;
  sheet.close();
  window.paperDialog.finish(current.token, response);
}

sheet.addEventListener('cancel', (event) => {
  event.preventDefault();
  choose(current.cancelId);
});

window.paperDialog.onContent((content) => {
  current = content;
  document.documentElement.dataset.theme = content.theme;
  byId('sheet-title').textContent = content.title;
  byId('sheet-message').textContent = content.message || '';
  byId('sheet-message').hidden = !content.message;
  const detail = byId('sheet-detail');
  detail.textContent = content.detail || '';
  detail.hidden = !content.detail;
  const rows = byId('sheet-rows');
  rows.hidden = !content.rows?.length;
  rows.replaceChildren(...(content.rows || []).flatMap(([name, value]) => {
    const label = document.createElement('dt');
    const description = document.createElement('dd');
    label.textContent = name;
    description.textContent = value;
    return [label, description];
  }));
  const buttons = content.buttons.map((label, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    if (index === content.buttons.length - 1) button.className = 'primary';
    button.addEventListener('click', () => choose(index));
    return button;
  });
  byId('sheet-actions').replaceChildren(...buttons);
  if (!sheet.open) sheet.showModal();
  buttons[content.defaultId ?? 0]?.focus();
});
