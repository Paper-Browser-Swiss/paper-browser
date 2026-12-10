const { ipcRenderer } = require('electron');

const formProperty = (form, property) =>
  Object.getOwnPropertyDescriptor(HTMLFormElement.prototype, property).get.call(form);
const getAttribute = (element, name) => Element.prototype.getAttribute.call(element, name);
const autocomplete = (input, name) => input.autocomplete.toLowerCase().split(/\s+/).includes(name);
const setInputValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;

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

function processRequest({ action, origin, url, login, limits }) {
  if (window !== window.top || !window.isSecureContext || location.protocol !== 'https:' || location.origin !== origin ||
      location.href !== url) return null;
  const fields = loginFields(origin);
  if (!fields) return null;

  if (action === 'capture') {
    const username = fields.username?.value || '';
    const password = fields.password.value;
    if (username.length > limits.username || password.length === 0 || password.length > limits.password) return null;
    return { username, password };
  }

  if (action !== 'fill' || (fields.username && !login.username)) return null;
  if (fields.username) setInputValue.call(fields.username, login.username);
  setInputValue.call(fields.password, login.password);
  for (const field of [fields.username, fields.password].filter(Boolean)) {
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  }
  return true;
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
}
