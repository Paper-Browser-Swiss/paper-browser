const { ipcRenderer } = require('electron');

const formProperty = (form, property) =>
  Object.getOwnPropertyDescriptor(HTMLFormElement.prototype, property).get.call(form);
const getAttribute = (element, name) => Element.prototype.getAttribute.call(element, name);
const autocomplete = (input, name) => input.autocomplete.toLowerCase().split(/\s+/).includes(name);
const setInputValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
const setSelectValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
const setTextAreaValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
const birthdayParts = ['bday-year', 'bday-month', 'bday-day'];

function shownInput(input) {
  return input.isConnected && !input.closest('[inert]') &&
    input.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true }) &&
    input.getBoundingClientRect().height > 0;
}

function visibleInput(input) {
  if (!shownInput(input) || input.matches(':disabled') || input.readOnly) return false;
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

function supportedSubmission(form, submitter, origin) {
  const action = (submitter && getAttribute(submitter, 'formaction')) ?? formProperty(form, 'action');
  const method = (submitter && getAttribute(submitter, 'formmethod')) ?? formProperty(form, 'method');
  const target = (submitter && getAttribute(submitter, 'formtarget')) ??
    (formProperty(form, 'target') || document.querySelector('base[target]')?.target || '');
  return safeDestination(action, method, target, origin);
}

function loginFields(origin, scope = document, strict = true) {
  const elements = scope instanceof HTMLFormElement ? [...formProperty(scope, 'elements')] : [...scope.querySelectorAll('input')];
  const candidates = elements.filter((input) => input instanceof HTMLInputElement && input.type === 'password' &&
    visibleInput(input) && !autocomplete(input, 'new-password') &&
    (strict ? supportedForm(input.form, origin) : input.form || autocomplete(input, 'current-password')));
  const annotated = candidates.filter((input) => autocomplete(input, 'current-password'));
  const pool = annotated.length ? annotated : candidates;
  const password = pool.length === 1 ? pool[0] : null;
  if (!password) return null;

  const fields = password.form ? [...formProperty(password.form, 'elements')] : elements;
  const isUsernameInput = (field) => field instanceof HTMLInputElement &&
    ['text', 'email', 'tel'].includes(field.type) && visibleInput(field);
  const known = fields.filter((field) => field instanceof HTMLInputElement && autocomplete(field, 'username') &&
    (isUsernameInput(field) || (!strict && password.form && (field.type === 'hidden' ||
      (['text', 'email', 'tel'].includes(field.type) && shownInput(field))))));
  if (known.length > 1) return null;
  const fallback = fields.slice(0, fields.indexOf(password)).filter((field) => isUsernameInput(field) &&
    password.form && !autocomplete(field, 'one-time-code') &&
    ['off', 'on', '', 'email'].includes(field.autocomplete.toLowerCase()));
  if (!known.length && fallback.length > 1) return null;
  return { password, username: known[0] || fallback[0] };
}

let clearObservation = () => {};

function loginError(form) {
  return [...(form?.querySelectorAll('[role="alert"], [aria-live="assertive"]') || [])]
    .filter((entry) => entry.checkVisibility({ visibilityProperty: true }))
    .map((entry) => entry.textContent.trim()).filter(Boolean).join('\n');
}

function observeSignIn(fields, login, initialError, trackNavigation = false) {
  clearObservation();
  const form = fields.password.form;
  const resolved = () => {
    if (trackNavigation) {
      const error = loginError(form);
      if (error && error !== initialError) {
        clearObservation();
        ipcRenderer.send('paper:password-intent', 'submission-failed', location.href);
        return;
      }
    }
    if ([...document.querySelectorAll('input[type="password"]')].some(shownInput) || shownInput(fields.password)) return;
    clearObservation();
    ipcRenderer.send('paper:password-intent', 'confirmed', location.href, login);
  };
  const observer = new MutationObserver(resolved);
  observer.observe(document.documentElement, { subtree: true, childList: true, characterData: trackNavigation, attributes: true,
    attributeFilter: ['hidden', 'style', 'class', 'inert'] });
  const timer = setTimeout(() => clearObservation(), 25_000);
  clearObservation = () => {
    observer.disconnect();
    clearTimeout(timer);
    clearObservation = () => {};
  };
  resolved();
}

function readLogin(fields) {
  const username = fields?.username?.value || '';
  const password = fields?.password?.value;
  if (username.length <= 1024 && password && password.length <= 4096) return { username, password };
}

function fillProfile(form, login) {
  const values = { ...login, 'address-line1': login['street-address'] };
  const [first, ...rest] = (login.name || '').split(/\s+/);
  values['given-name'] = first;
  values['family-name'] = rest.join(' ');
  values.country = login['country-name'];
  const month = login['cc-exp-month']?.padStart(2, '0');
  const year = login['cc-exp-year'];
  if (month && year) values['cc-exp'] = month + '/' + year.slice(-2);
  const birthday = login.bday?.split('-') || [];
  for (const [index, name] of birthdayParts.entries()) values[name] = birthday[index];
  let filled = false;
  for (const field of formProperty(form, 'elements')) {
    const name = field.autocomplete?.trim().toLowerCase().split(/\s+/).at(-1);
    if (!Object.hasOwn(values, name) || !values[name] || !visibleInput(field)) continue;
    let value = values[name];
    let setter = setInputValue;
    if (field instanceof HTMLSelectElement && !field.multiple) {
      const candidates = [value];
      if (birthdayParts.includes(name) || name === 'cc-exp-month') {
        candidates.push(String(Number(value)), value.padStart(2, '0'));
      } else if (name === 'cc-exp-year') candidates.push(value.slice(-2));
      else if (!['country', 'country-name', 'address-level1'].includes(name)) continue;
      const options = [...field.options].filter(option => option.value && !option.matches(':disabled'));
      const part = options.find(option => candidates.includes(option.value)) ||
        options.find(option => option.label.trim().toLowerCase() === value.toLowerCase());
      if (!part) continue;
      value = part.value;
      setter = setSelectValue;
    } else if (field instanceof HTMLInputElement && name === 'cc-exp' && field.type === 'month') {
      value = year + '-' + month;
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
  if (action === 'has-login') return [...document.querySelectorAll('input[type="password"]')].some(shownInput);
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
  if (location.protocol === 'https:' && window.isSecureContext) {
    window.addEventListener('submit', (event) => {
      if (!event.isTrusted || !navigator.userActivation.isActive || !(event.target instanceof HTMLFormElement)) return;
      const form = event.target;
      const fields = loginFields(location.origin, form, false);
      const login = readLogin(fields);
      if (!login || fields.password.form !== form) return;
      const postsNormally = supportedSubmission(form, event.submitter, location.origin);
      const initialError = postsNormally ? loginError(form) : '';
      if (postsNormally) {
        ipcRenderer.send('paper:password-intent', 'submitted', location.href, login);
      }
      setTimeout(() => {
        if (!event.defaultPrevented) return;
        if (postsNormally) ipcRenderer.send('paper:password-intent', 'submission-prevented', location.href);
        observeSignIn(fields, login, initialError, postsNormally);
      }, 0);
    }, true);
    window.addEventListener('click', (event) => {
      if (!event.isTrusted || !(event.target instanceof Element)) return;
      const button = event.target.closest('button, [role="button"], input[type="button"]');
      if (!button || (button.form && button.type === 'submit')) return;
      const label = button.getAttribute('aria-label') || button.value || button.textContent;
      if (!/^(?:sign\s*in|log\s*in|anmelden|se connecter|accedi|iniciar sesión)$/i.test(label?.trim())) return;
      const form = button.form || button.closest('form');
      const fields = loginFields(location.origin, form || document, false);
      const login = readLogin(fields);
      if (login && ((form && fields.password.form === form) || (!fields.password.form && fields.username))) {
        observeSignIn(fields, login);
      }
    }, true);
    let suggestionInput;
    let clipped = false;
    let animationFrame;
    const sendAnchor = (intent) => {
      const input = suggestionInput;
      if (!input || document.activeElement !== input) return;
      const { x, top, bottom, width } = input.getBoundingClientRect();
      const anchor = !clipped && visibleInput(input) ? { x, top, bottom, width } : null;
      ipcRenderer.send('paper:password-intent', intent, location.href, anchor);
    };
    const moveSuggestion = () => {
      if (!suggestionInput || animationFrame) return;
      animationFrame = requestAnimationFrame(() => {
        animationFrame = undefined;
        sendAnchor('suggest-anchor');
      });
    };
    const intersection = new IntersectionObserver(([entry]) => {
      if (!entry || entry.target !== suggestionInput) return;
      clipped = entry.intersectionRatio === 0;
      moveSuggestion();
    });
    const dismiss = () => {
      if (!suggestionInput) return;
      intersection.disconnect();
      suggestionInput = undefined;
      ipcRenderer.send('paper:password-intent', 'dismiss', location.href);
    };
    const suggest = (event) => {
      if (!event.isTrusted || !navigator.userActivation.isActive) return;
      const fields = loginFields(location.origin);
      if (event.target !== fields?.username && event.target !== fields?.password) return;
      if (suggestionInput !== event.target) {
        intersection.disconnect();
        suggestionInput = event.target;
        clipped = false;
        intersection.observe(suggestionInput);
      }
      sendAnchor('suggest');
    };
    window.addEventListener('focusin', suggest, true);
    window.addEventListener('click', suggest, true);
    window.addEventListener('focusout', (event) => {
      if (event.isTrusted && event.target === suggestionInput) dismiss();
    }, true);
    window.addEventListener('scroll', moveSuggestion, { capture: true, passive: true });
    window.addEventListener('resize', moveSuggestion, { passive: true });
  }
}
