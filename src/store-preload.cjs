const { ipcRenderer } = require('electron');

const store = 'https://chromewebstore.google.com';
const listing = () => location.origin === store &&
  /^\/detail\/(?:[^/]+\/)?([a-p]{32})\/?$/.exec(location.pathname)?.[1];

if (window === window.top && location.origin === store) {
  let state;
  let original;
  let promotion;
  let frame;
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'paper-add-extension';
  Object.assign(button.style, {
    backgroundColor: '#0b57d0', color: 'white', border: '0', borderRadius: '100px',
    padding: '10px 24px', minHeight: '40px', marginBlock: '6px',
    fontFamily: 'inherit', fontSize: '14px', fontWeight: '600', cursor: 'pointer',
  });
  window.addEventListener('click', (event) => {
    if (!event.isTrusted || !event.composedPath().includes(button) || !listing() || button.disabled) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    ipcRenderer.send('paper:store-install');
  }, true);

  function update() {
    const id = listing();
    const title = document.querySelector('h1');
    if (!id || !title) {
      button.remove();
      if (original) original.hidden = false;
      if (promotion) promotion.hidden = false;
      original = undefined;
      promotion = undefined;
      return;
    }
    const installed = state?.id === id && state.installed;
    const busy = state?.id === id && state.busy;
    const label = installed ? 'Added to Paper' : busy ? 'Checking extension…' : 'Add to Paper';
    if (button.textContent !== label) button.textContent = label;
    button.disabled = Boolean(installed || busy);
    button.setAttribute('aria-busy', String(busy));
    button.style.cursor = busy ? 'progress' : installed ? 'not-allowed' : 'pointer';
    button.style.opacity = button.disabled ? '.65' : '1';
    if (!original?.isConnected) {
      original = [...document.querySelectorAll('button, [role="button"]')].find((element) => element !== button &&
        /^(?:Add to (?:Chrome|Desktop|Brave)|Zu (?:Chrome|Desktop) hinzufügen)$/i.test(element.textContent.trim()));
    }
    if (original && original.previousElementSibling !== button) original.before(button);
    else if (!button.isConnected) title.after(button);
    if (original && !original.hidden) original.hidden = true;
    if (!promotion?.isConnected) {
      const all = [...document.querySelectorAll('button')];
      let element = all.find((entry) => /^(?:Install Chrome|Chrome installieren)$/i.test(entry.textContent.trim()));
      while (element?.parentElement && !element.parentElement.contains(title) &&
          /^(?:Switch to Chrome to install extensions and themes|Zum Installieren von Erweiterungen und Designs zu Chrome wechseln)\s*(?:Install Chrome|Chrome installieren)$/i
            .test(element.parentElement.textContent.replace(/\s+/g, ' ').trim())) element = element.parentElement;
      if (element) promotion = element;
    }
    if (promotion && !promotion.hidden) promotion.hidden = true;
  }
  function schedule() {
    frame ||= requestAnimationFrame(() => { frame = undefined; update(); });
  }
  ipcRenderer.on('paper:store-state', (_event, next) => { state = next; update(); });
  window.addEventListener('DOMContentLoaded', () => {
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, characterData: true });
    update();
  }, { once: true });
}
