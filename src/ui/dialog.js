const { t, setLanguage } = window.paperLanguage;
const byId = (id) => document.getElementById(id);
const sheet = byId('sheet');
let current;
let fade;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const actions = byId('sheet-actions');
const fields = byId('sheet-fields');
const protectionPanel = byId('sheet-protection');
const protectionSwitch = byId('protection-switch');
const protectionRestore = byId('protection-restore');
const zoomControls = byId('zoom-controls');
const transfers = createDownloadList(byId('recent-transfers'), (id, command) => {
  if (!current?.transfers || !sheet.open) return;
  const response = { open: 1, folder: 2, keep: 4, cancel: 5 }[command];
  if (!response) return;
  sheet.close();
  window.paperDialog.finish(current.token, response, id);
}, true);
window.paperDialog.onTransfers((token, entries) => {
  if (current?.transfers && current.token === token && sheet.open) transfers(entries);
});
byId('all-downloads').addEventListener('click', () => choose(3));
const zoomButtons = ['zoom-out', 'zoom-in', 'zoom-reset'].map(byId);
let numberFormat;
let menuLevels = [];

function menuGlyph(code) {
  const icon = document.createElement('span');
  icon.className = 'glyph';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = code;
  return icon;
}

function choose(response) {
  if (!current || !sheet.open || sheet.inert) return;
  const accepted = !fields.hidden && response !== current.cancelId;
  if (accepted && !fields.reportValidity()) return;
  const values = accepted ? [...fields.querySelectorAll('input')].map(({ value }) => value) : undefined;
  const { token, credentials } = current;
  if (current.fade) sheet.inert = true;
  else sheet.close();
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
window.paperDialog.onHide(async token => {
  if (current?.token !== token) return;
  sheet.inert = true;
  const opacity = Number(getComputedStyle(sheet).opacity);
  fade?.cancel();
  if (opacity && !reducedMotion.matches) {
    fade = sheet.animate({ opacity: [opacity, 0] }, { duration: 80, easing: 'ease-in', fill: 'forwards' });
    await fade.finished.catch(() => {});
  }
  if (current?.token !== token) return;
  sheet.close();
  window.paperDialog.hidden(token);
});
fields.addEventListener('submit', (event) => { event.preventDefault(); choose(current.buttons.length - 1); });
protectionSwitch.addEventListener('click', () => window.paperDialog.finish(current.token, 0));
protectionRestore.addEventListener('click', () => choose(1));
zoomButtons.forEach((button, index) => {
  button.addEventListener('click', () => window.paperDialog.finish(current.token, index));
});

sheet.addEventListener('cancel', (event) => {
  event.preventDefault();
  choose(current.cancelId);
});

sheet.addEventListener('pointerdown', () => sheet.setAttribute('data-pointer-focus', ''));
sheet.addEventListener('keydown', (event) => {
  if (event.key === 'Tab') sheet.removeAttribute('data-pointer-focus');
  if (!current?.menu) return;
  const focused = document.activeElement;
  const row = focused.closest('.extension-menu-row');
  const buttons = [...actions.querySelectorAll('button:enabled')].filter((button) =>
    !button.classList.contains('extension-pin') || button.previousElementSibling.disabled);
  const active = buttons.indexOf(focused.classList.contains('extension-pin') &&
    row?.firstElementChild.matches(':enabled') ? row.firstElementChild : focused);
  const direction = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }[event.key];
  if (direction !== undefined && buttons.length) {
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' || (active < 0 && direction < 0) ? buttons.length - 1 :
      (active + direction + buttons.length) % buttons.length;
    buttons[next].focus();
  } else if (event.key === 'ArrowRight' && row && row.lastElementChild !== focused) {
    event.preventDefault();
    row.lastElementChild.focus();
  } else if (event.key === 'ArrowLeft' && row && focused !== row.firstElementChild &&
      row.firstElementChild.matches(':enabled')) {
    event.preventDefault();
    row.firstElementChild.focus();
  } else if (event.key === 'ArrowRight' && focused.hasAttribute('aria-haspopup')) {
    event.preventDefault();
    focused.click();
  } else if (event.key === 'ArrowLeft' && menuLevels.length > 1) {
    event.preventDefault();
    const { trigger } = menuLevels.pop();
    showMenuLevel(trigger);
  }
});

function showMenuLevel(focusLabel, focusAction, enterSubmenu = false) {
  const { entries, title } = menuLevels.at(-1);
  byId('sheet-title').textContent = title;
  actions.replaceChildren();
  if (menuLevels.length > 1) {
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'menu-back';
    back.append(menuGlyph('\uE76B'), document.createTextNode(title));
    back.setAttribute('aria-label', t('Back from') + ' ' + title);
    back.addEventListener('click', (event) => {
      const { trigger } = menuLevels.pop();
      showMenuLevel(event.detail === 0 ? trigger : undefined);
    });
    actions.append(back);
  }
  for (const { label, type, enabled, accelerator, checked, children, action, pin, icon, formats } of entries) {
    if (formats) {
      const row = document.createElement('div');
      row.className = 'image-formats';
      const title = document.createElement('span');
      title.textContent = label;
      row.append(title);
      for (const format of formats) {
        const button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('role', 'menuitem');
        button.setAttribute('aria-label', label + ' ' + format.label);
        button.textContent = format.label;
        button.addEventListener('click', () => choose(format.action));
        row.append(button);
      }
      actions.append(row);
      continue;
    }
    if (type === 'separator') {
      actions.append(document.createElement('hr'));
      continue;
    }
    const item = document.createElement('button');
    item.type = 'button';
    item.disabled = !enabled;
    if (type === 'update') item.className = 'menu-update';
    item.dataset.label = label.replaceAll('&&', '&');
    if (Number.isInteger(action)) item.dataset.menuAction = String(action);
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
    item.addEventListener('click', (event) => {
      if (children) {
        menuLevels.push({ entries: children, title: item.dataset.label, trigger: item.dataset.label });
        showMenuLevel(undefined, undefined, event.detail === 0 && item.matches(':focus-visible'));
      } else if (Number.isInteger(action)) choose(action);
    });
    if (pin) {
      const row = document.createElement('div');
      row.className = 'extension-menu-row';
      row.setAttribute('role', 'presentation');
      item.classList.add('extension-menu-main');
      item.title = item.dataset.label;
      text.className = 'extension-menu-name';
      item.replaceChildren(createExtensionIcon(icon, item.dataset.label), text);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'extension-pin';
      button.dataset.menuAction = String(pin.action);
      button.title = t(pin.checked ? 'Unpin' : 'Pin') + ' ' + item.dataset.label;
      button.setAttribute('role', 'menuitemcheckbox');
      button.setAttribute('aria-label', t('Pin') + ' ' + item.dataset.label);
      button.setAttribute('aria-checked', String(pin.checked));
      button.append(menuGlyph(pin.checked ? '\uE841' : '\uE718'));
      button.addEventListener('click', () => window.paperDialog.finish(current.token, pin.action));
      row.append(item, button);
      actions.append(row);
    } else actions.append(item);
  }
  // Keep the menu itself focused until the user chooses a row with the keyboard.
  actions.tabIndex = -1;
  actions.autofocus = true;
  if (!sheet.open) sheet.showModal();
  const buttons = [...actions.querySelectorAll('button:enabled')];
  const target = focusAction ? buttons.find(({ dataset }) => dataset.menuAction === focusAction) :
    focusLabel ? buttons.find(({ dataset }) => dataset.label === focusLabel) : undefined;
  (target || (enterSubmenu && buttons.find(button => button.dataset.label)) || actions)
    .focus({ preventScroll: Boolean(focusAction) });
}

function renderProtection(protection, isNew) {
  byId('protection-site').textContent = protection.site;
  byId('protection-site').hidden = !protection.site;
  protectionSwitch.disabled = !protection.site;
  protectionSwitch.setAttribute('aria-checked', String(protection.enabled));
  const summary = !protection.site ? t('Open a website to manage its protection.') : protection.enabled
    ? numberFormat.format(protection.blocked) + ' ' + t(protection.blocked === 1 ? 'request blocked on this page' : 'requests blocked on this page')
    : t('Blocking is paused for this site.');
  const summaryField = byId('protection-summary');
  if (summaryField.textContent !== summary) summaryField.textContent = summary;
  byId('protection-actions').hidden = !protection.canRestore;
  if (!sheet.open) sheet.showModal();
  if (isNew) byId('sheet-title').focus();
}

function renderZoom(content, isNew) {
  sheet.style.setProperty('--zoom-right', `${content.right}px`);
  const label = byId('zoom-percent');
  const percent = `${content.zoom.percent}%`;
  if (label.value !== percent) label.value = percent;
  const focused = document.activeElement;
  zoomButtons[0].disabled = content.zoom.percent <= content.minPercent;
  zoomButtons[1].disabled = content.zoom.percent >= content.maxPercent;
  if (isNew && content.pointer) sheet.setAttribute('data-pointer-focus', '');
  if (!sheet.open) sheet.showModal();
  if (isNew || (zoomControls.contains(focused) && focused.disabled)) {
    zoomButtons.find((button) => !button.disabled).focus();
  }
}

window.paperDialog.onContent((content) => {
  if (setLanguage(content.language)) numberFormat = new Intl.NumberFormat(content.language);
  const isNew = content.token !== current?.token;
  if (isNew) {
    fade?.cancel();
    sheet.inert = false;
    if (content.fade && !reducedMotion.matches) {
      fade = sheet.animate({ opacity: [0, 1] }, { duration: 105, easing: 'ease-out' });
    }
  }
  const focusAction = !isNew && document.activeElement?.matches(':focus-visible') && document.activeElement.dataset.menuAction;
  current = content;
  document.documentElement.dataset.theme = content.theme;
  sheet.style.setProperty('--tab-row-height', `${content.top}px`);
  sheet.classList.toggle('menu', Boolean(content.menu || content.protection || content.transfers));
  sheet.classList.toggle('downloads-panel', Boolean(content.transfers));
  byId('transfer-panel').hidden = !content.transfers;
  sheet.classList.toggle('page-menu', Boolean(content.point));
  if (!content.menu) {
    actions.removeAttribute('role');
    actions.removeAttribute('tabindex');
    actions.autofocus = false;
  }
  sheet.classList.toggle('protection-panel', Boolean(content.protection));
  sheet.classList.toggle('site-panel', Boolean(content.siteInfo));
  sheet.classList.toggle('zoom-panel', Boolean(content.zoom));
  byId('site-information').hidden = !content.siteInfo;
  byId('certificate-heading').hidden = !content.siteInfo || !content.rows?.length;
  if (content.siteInfo) {
    const { left, connection, origin, overrides, protection } = content.siteInfo;
    sheet.style.setProperty('--site-left', `${left}px`);
    byId('site-connection').textContent = t(connection);
    byId('site-address-info').textContent = origin;
    byId('site-permissions-info').textContent = `${t('Ads and trackers')}: ${t(protection)} · ${overrides} ${t('permission overrides')}`;
  }
  sheet.classList.toggle('credential-prompt', Boolean(content.credentials && !content.credentialEditor));
  sheet.classList.toggle('credential-editor', Boolean(content.credentialEditor));
  if (isNew) sheet.removeAttribute('data-pointer-focus');
  fields.hidden = !content.fields?.length;
  protectionPanel.hidden = !content.protection;
  zoomControls.hidden = !content.zoom;
  actions.hidden = Boolean(content.protection || content.zoom || content.transfers);
  if (content.transfers) {
    const heading = byId('sheet-title');
    heading.textContent = t(content.title);
    byId('all-downloads').hidden = content.privateMode;
    sheet.style.setProperty('--menu-right', content.right + 'px');
    transfers(content.transfers);
    if (isNew) byId('recent-transfers').scrollTop = 0;
    if (!sheet.open) sheet.showModal();
    if (isNew) heading.focus({ preventScroll: true });
    return;
  }
  if (content.zoom) {
    byId('sheet-title').textContent = t(content.title);
    renderZoom(content, isNew);
    return;
  }
  if (content.protection) {
    sheet.style.setProperty('--menu-right', `${content.right}px`);
    byId('sheet-title').textContent = t(content.title);
    renderProtection(content.protection, isNew);
    return;
  }
  if (content.menu) {
    sheet.style.setProperty('--menu-right', `${content.right}px`);
    actions.setAttribute('role', 'menu');
    menuLevels = [{ entries: content.menu, title: t(content.title) }];
    showMenuLevel(undefined, focusAction);
    if (content.point) {
      const { x, y } = content.point;
      sheet.style.setProperty('--page-x', Math.max(8, Math.min(x, innerWidth - sheet.offsetWidth - 8)) + 'px');
      sheet.style.setProperty('--page-y', Math.max(8, Math.min(y, innerHeight - sheet.offsetHeight - 8)) + 'px');
    }
    return;
  }
  fields.replaceChildren(...(content.fields || []).map(({ label, value, maxLength, required, password }, index) => {
    const wrapper = document.createElement('div');
    const where = document.createElement('label');
    const input = document.createElement('input');
    input.id = 'sheet-field-' + index;
    where.htmlFor = input.id;
    where.textContent = t(label);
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
      reveal.setAttribute('aria-label', t('Show password'));
      reveal.setAttribute('aria-controls', input.id);
      reveal.addEventListener('click', () => {
        const showing = input.type === 'password';
        input.type = showing ? 'text' : 'password';
        reveal.setAttribute('aria-label', t(showing ? 'Hide password' : 'Show password'));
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
  byId('sheet-title').textContent = t(content.title);
  byId('sheet-message').textContent = (content.literalMessage ? content.message : t(content.message)) || '';
  byId('sheet-message').hidden = !content.message;
  const detail = byId('sheet-detail');
  detail.textContent = t(content.detail) || '';
  detail.hidden = !content.detail;
  const rows = byId('sheet-rows');
  rows.hidden = !content.rows?.length;
  rows.replaceChildren(...(content.rows || []).flatMap(([name, value]) => {
    const label = document.createElement('dt');
    const description = document.createElement('dd');
    label.textContent = t(name);
    description.textContent = value === 'Unavailable' ? t(value) : value;
    return [label, description];
  }));
  const buttons = content.buttons.map((label, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = content.literalChoices && index > 0 ? label : t(label);
    if (index === content.buttons.length - 1) button.className = 'primary';
    button.addEventListener('click', () => choose(index));
    return button;
  });
  actions.replaceChildren(...buttons);
  if (!sheet.open) sheet.showModal();
  const initialFocus = content.credentialEditor || content.siteInfo ? byId('sheet-title') :
    fields.querySelector('input') || buttons[content.defaultId ?? 0];
  initialFocus?.focus();
});
