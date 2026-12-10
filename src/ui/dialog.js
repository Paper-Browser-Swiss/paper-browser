const byId = (id) => document.getElementById(id);
const sheet = byId('sheet');
let current;
const actions = byId('sheet-actions');
let menuLevels = [];

function choose(response) {
  if (!current || !sheet.open) return;
  sheet.close();
  window.paperDialog.finish(current.token, response);
}

sheet.addEventListener('cancel', (event) => {
  event.preventDefault();
  if (menuLevels.length > 1) {
    const { trigger } = menuLevels.pop();
    showMenuLevel(trigger);
  } else choose(current.cancelId);
});

sheet.addEventListener('click', (event) => {
  if (current?.menu && event.target === sheet) {
    const rect = sheet.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX >= rect.right ||
        event.clientY < rect.top || event.clientY >= rect.bottom) choose(current.cancelId);
  }
});

sheet.addEventListener('keydown', (event) => {
  if (!current?.menu) return;
  const buttons = [...actions.querySelectorAll('button:enabled')];
  const active = buttons.indexOf(document.activeElement);
  const direction = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }[event.key];
  if (direction !== undefined && buttons.length) {
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 :
      (active + direction + buttons.length) % buttons.length;
    buttons[next].focus();
  } else if (event.key === 'ArrowRight' && buttons[active]?.hasAttribute('aria-haspopup')) {
    event.preventDefault();
    buttons[active].click();
  } else if (event.key === 'ArrowLeft' && menuLevels.length > 1) {
    event.preventDefault();
    const { trigger } = menuLevels.pop();
    showMenuLevel(trigger);
  }
});

function showMenuLevel(focusLabel) {
  const { entries, title } = menuLevels.at(-1);
  byId('sheet-title').textContent = title;
  actions.replaceChildren();
  if (menuLevels.length > 1) {
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'menu-back';
    back.textContent = '‹  ' + title;
    back.setAttribute('aria-label', 'Back from ' + title);
    back.addEventListener('click', () => showMenuLevel(menuLevels.pop().trigger));
    actions.append(back);
  }
  for (const { label, type, enabled, accelerator, checked, children, action } of entries) {
    if (type === 'separator') {
      actions.append(document.createElement('hr'));
      continue;
    }
    const item = document.createElement('button');
    item.type = 'button';
    item.disabled = !enabled;
    item.dataset.label = label.replaceAll('&&', '&');
    const text = document.createElement('span');
    text.textContent = item.dataset.label;
    const ending = document.createElement('small');
    ending.textContent = children ? '›' : accelerator || '';
    ending.setAttribute('aria-hidden', 'true');
    item.append(text, ending);
    if (type === 'checkbox') {
      item.setAttribute('role', 'menuitemcheckbox');
      item.setAttribute('aria-checked', String(checked));
    } else item.setAttribute('role', 'menuitem');
    if (children) item.setAttribute('aria-haspopup', 'menu');
    item.addEventListener('click', () => {
      if (children) {
        menuLevels.push({ entries: children, title: item.dataset.label, trigger: item.dataset.label });
        showMenuLevel();
      } else if (Number.isInteger(action)) choose(action);
    });
    actions.append(item);
  }
  if (!sheet.open) sheet.showModal();
  const buttons = [...actions.querySelectorAll('button:enabled')];
  (buttons.find(({ dataset }) => dataset.label === focusLabel) || buttons[0])?.focus();
}

window.paperDialog.onContent((content) => {
  current = content;
  document.documentElement.dataset.theme = content.theme;
  sheet.classList.toggle('menu', Boolean(content.menu));
  if (content.menu) {
    sheet.style.setProperty('--menu-right', `${content.right}px`);
    actions.setAttribute('role', 'menu');
    menuLevels = [{ entries: content.menu, title: content.title }];
    showMenuLevel();
    return;
  }
  actions.removeAttribute('role');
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
  actions.replaceChildren(...buttons);
  if (!sheet.open) sheet.showModal();
  buttons[content.defaultId ?? 0]?.focus();
});
