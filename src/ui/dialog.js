const byId = (id) => document.getElementById(id);
const sheet = byId('sheet');
let current;
const actions = byId('sheet-actions');
const fields = byId('sheet-fields');
let menuLevels = [];

function menuGlyph(code) {
  const icon = document.createElement('span');
  icon.className = 'glyph';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = code;
  return icon;
}

function choose(response) {
  if (!current || !sheet.open) return;
  const accepted = !fields.hidden && response !== current.cancelId;
  if (accepted && !fields.reportValidity()) return;
  const values = accepted ? [...fields.querySelectorAll('input')].map(({ value }) => value) : undefined;
  const { token, credentials } = current;
  sheet.close();
  if (credentials) clearCredentials(token);
  window.paperDialog.finish(token, response, values);
}

function clearCredentials(token) {
  if (current?.token !== token || !current.credentials) return;
  if (sheet.open) sheet.close();
  fields.replaceChildren();
  current = undefined;
}

window.paperDialog.onClear(clearCredentials);
fields.addEventListener('submit', (event) => { event.preventDefault(); choose(current.buttons.length - 1); });

sheet.addEventListener('cancel', (event) => {
  event.preventDefault();
  choose(current.cancelId);
});

sheet.addEventListener('pointerdown', () => sheet.setAttribute('data-pointer-focus', ''));
sheet.addEventListener('keydown', (event) => {
  if (event.key === 'Tab') sheet.removeAttribute('data-pointer-focus');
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
    back.append(menuGlyph('\uE76B'), document.createTextNode(title));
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
    ending.setAttribute('aria-hidden', 'true');
    if (type === 'checkbox' && checked) ending.append(menuGlyph('\uE73E'));
    if (children) ending.append(menuGlyph('\uE76C'));
    else if (accelerator) ending.append(document.createTextNode(accelerator));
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
  sheet.style.setProperty('--tab-row-height', `${content.top}px`);
  sheet.classList.toggle('menu', Boolean(content.menu));
  sheet.classList.toggle('credential-prompt', Boolean(content.credentials && !content.credentialEditor));
  sheet.classList.toggle('credential-editor', Boolean(content.credentialEditor));
  sheet.removeAttribute('data-pointer-focus');
  fields.hidden = !content.fields?.length;
  if (content.menu) {
    sheet.style.setProperty('--menu-right', `${content.right}px`);
    actions.setAttribute('role', 'menu');
    menuLevels = [{ entries: content.menu, title: content.title }];
    showMenuLevel();
    return;
  }
  actions.removeAttribute('role');
  fields.replaceChildren(...(content.fields || []).map(({ label, value, maxLength, required, password }, index) => {
    const wrapper = document.createElement('div');
    const where = document.createElement('label');
    const input = document.createElement('input');
    input.id = 'sheet-field-' + index;
    where.htmlFor = input.id;
    where.textContent = label;
    input.type = password ? 'password' : 'text';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.value = value || '';
    input.maxLength = maxLength;
    input.required = Boolean(required);
    wrapper.append(where, input);
    if (password) {
      const control = document.createElement('div');
      control.className = 'password-visibility';
      const reveal = document.createElement('button');
      reveal.type = 'button';
      reveal.append(menuGlyph('\uE890'));
      reveal.setAttribute('aria-label', 'Show password');
      reveal.setAttribute('aria-controls', input.id);
      reveal.addEventListener('click', () => {
        const showing = input.type === 'password';
        input.type = showing ? 'text' : 'password';
        reveal.setAttribute('aria-label', showing ? 'Hide password' : 'Show password');
        reveal.toggleAttribute('data-visible', showing);
      });
      input.replaceWith(control);
      control.append(input, reveal);
    }
    return wrapper;
  }));
  if (!fields.hidden) {
    const submit = document.createElement('button');
    submit.type = 'submit';
    submit.hidden = true;
    fields.append(submit);
  }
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
  const initialFocus = content.credentialEditor ? byId('sheet-title') : fields.querySelector('input') || buttons[content.defaultId ?? 0];
  initialFocus?.focus();
});
