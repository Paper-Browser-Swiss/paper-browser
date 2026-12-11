const { ipcRenderer } = require('electron');

const formProperty = (form, property) =>
  Object.getOwnPropertyDescriptor(HTMLFormElement.prototype, property).get.call(form);
const getAttribute = (element, name) => Element.prototype.getAttribute.call(element, name);
const autocomplete = (input, name) => input.autocomplete.toLowerCase().split(/\s+/).includes(name);
const setInputValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
const setSelectValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
const setTextAreaValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
const birthdayParts = ['bday-year', 'bday-month', 'bday-day'];

function visibleInput(input) {
  if (!input.isConnected || input.matches(':disabled') || input.closest('[inert]') || input.readOnly ||
      !input.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) {
    return false;
  }
  const bounds = input.getBoundingClientRect();
  return bounds.width > 0 && bounds.height > 0 && bounds.right > 0 && bounds.bottom > 0 &&
    bounds.left < innerWidth && bounds.top < innerHeight;
}

function safeDestination(action, method, target, origin) {
  const destination = URL.parse(action, document.baseURI);
  return destination?.protocol === 'https:' && destination.origin === origin &&
    !destination.username && !destination.password &&
    method.toLowerCase() === 'post' && ['', '_self'].includes(target.toLowerCase());
}

function supportedForm(form, origin) {
  if (!form || !form.isConnected) return false;
  const action = formProperty(form, 'action');
  const method = formProperty(form, 'method');
  const target = formProperty(form, 'target') || document.querySelector('base[target]')?.target || '';
  if (!safeDestination(action, method, target, origin)) return false;

  // A submit control can override where or how its parent form sends data.
  return [...document.querySelectorAll('button, input[type="submit"], input[type="image"]')].every((control) =>
    control.form !== form || !['submit', 'image'].includes(control.type) || control.matches(':disabled') ||
    safeDestination(getAttribute(control, 'formaction') ?? action,
      getAttribute(control, 'formmethod') ?? method, getAttribute(control, 'formtarget') ?? target, origin));
}

function loginFields(origin) {
  const candidates = [...document.querySelectorAll('input[type="password"]')].filter((input) =>
    visibleInput(input) && !autocomplete(input, 'new-password') && supportedForm(input.form, origin));
  const annotated = candidates.filter((input) => autocomplete(input, 'current-password'));
  const pool = annotated.length ? annotated : candidates;
  const password = pool.length === 1 ? pool[0] : null;
  if (!password) return null;

  const fields = [...formProperty(password.form, 'elements')];
  const isUsernameInput = (field) => field instanceof HTMLInputElement &&
    ['text', 'email', 'tel'].includes(field.type) && visibleInput(field);
  const known = fields.filter((field) => isUsernameInput(field) && autocomplete(field, 'username'));
  if (known.length > 1) return null;
  const fallback = fields.slice(0, fields.indexOf(password)).filter((field) => isUsernameInput(field) &&
    !autocomplete(field, 'one-time-code') &&
    ['off', 'on', '', 'email'].includes(field.autocomplete.toLowerCase()));
  if (!known.length && fallback.length > 1) return null;
  return { password, username: known[0] || fallback[0] };
}

function fillProfile(form, login) {
  const values = { ...login, 'address-line1': login['street-address'] };
  const birthday = login.bday?.split('-') || [];
  for (const [index, name] of birthdayParts.entries()) values[name] = birthday[index];
  let filled = false;
  for (const field of formProperty(form, 'elements')) {
    const name = field.autocomplete?.trim().toLowerCase().split(/\s+/).at(-1);
    if (!Object.hasOwn(values, name) || !values[name] || !visibleInput(field)) continue;
    let value = values[name];
    let setter = setInputValue;
    if (field instanceof HTMLSelectElement && !field.multiple && birthdayParts.includes(name)) {
      const part = [...field.options].find((option) => !option.matches(':disabled') &&
        [value, String(Number(value))].includes(option.value));
      if (!part) continue;
      value = part.value;
      setter = setSelectValue;
    } else if (field instanceof HTMLTextAreaElement && name === 'street-address') {
      setter = setTextAreaValue;
    } else if (!(field instanceof HTMLInputElement) ||
        !(['text', 'tel', 'email', 'number'].includes(field.type) || (name === 'bday' && field.type === 'date'))) {
      continue;
    }
    if (name === 'street-address' && login['address-line2']) {
      value += (setter === setTextAreaValue ? '\n' : ', ') + login['address-line2'];
    }
    filled = writeInput(field, value, setter) || filled;
  }
  return filled;
}

function processRequest({ action, origin, url, login, limits }) {
  if (window !== window.top || !window.isSecureContext || location.protocol !== 'https:' || location.origin !== origin ||
      location.href !== url) return null;
  if (action === 'generate') {
    const input = document.activeElement;
    if (!(input instanceof HTMLInputElement) || input.type !== 'password' || !autocomplete(input, 'new-password') ||
        !visibleInput(input) || !supportedForm(input.form, origin)) return false;
    const fields = [...formProperty(input.form, 'elements')].filter((field) => field instanceof HTMLInputElement &&
      field.type === 'password' && autocomplete(field, 'new-password') && visibleInput(field));
    const size = Math.min(login.password.length, ...fields.map((field) => field.maxLength > 0 ? field.maxLength : 4096));
    if (size < 16) return false;
    for (const field of fields) writeInput(field, login.password.slice(0, size));
    return true;
  }
  if (action === 'profile') {
    const form = document.activeElement?.form;
    return supportedForm(form, origin) && fillProfile(form, login);
  }
  const fields = loginFields(origin);
  if (!fields) return null;

  if (action === 'capture') {
    const username = fields.username?.value || '';
    const password = fields.password.value;
    if (username.length > limits.username || password.length === 0 || password.length > limits.password) return null;
    return { username, password };
  }

  if (action !== 'fill' || (fields.username && !login.username)) return null;
  if (fields.username) writeInput(fields.username, login.username);
  writeInput(fields.password, login.password);
  return true;
}

function writeInput(field, value, setter = setInputValue) {
  setter.call(field, value);
  const accepted = Boolean(field.value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.dispatchEvent(new Event('change', { bubbles: true }));
  return accepted;
}

if (process.isMainFrame) {
  ipcRenderer.on('paper:password-form', (_event, request) => {
    let result = null;
    try {
      result = processRequest(request);
    } catch {
      // The document may replace form elements while Paper is inspecting them.
    }
    ipcRenderer.send('paper:password-result', request.id, result);
  });
  if (location.protocol === 'https:') {
    window.addEventListener('submit', (event) => {
      if (!event.isTrusted || !navigator.userActivation.isActive) return;
      const fields = loginFields(location.origin);
      if (!fields || fields.password.form !== event.target) return;
      const login = { username: fields.username?.value || '', password: fields.password.value };
      if (login.username.length <= 1024 && login.password && login.password.length <= 4096) {
        ipcRenderer.send('paper:password-intent', 'save', location.href, login);
      }
    }, true);
    window.addEventListener('focusin', (event) => {
      if (!event.isTrusted || !navigator.userActivation.isActive) return;
      const fields = loginFields(location.origin);
      if (event.target !== fields?.username && event.target !== fields?.password) return;
      const { x, top, bottom, width } = event.target.getBoundingClientRect();
      ipcRenderer.send('paper:password-intent', 'suggest', location.href, { x, top, bottom, width });
    }, true);
    window.addEventListener('focusout', (event) => {
      if (event.isTrusted && event.target instanceof HTMLInputElement) {
        ipcRenderer.send('paper:password-intent', 'dismiss', location.href);
      }
    }, true);
  }
}
