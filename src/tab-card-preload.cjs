const { ipcRenderer } = require('electron');

const numbers = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });
const germanNumbers = new Intl.NumberFormat('de', { maximumFractionDigits: 1 });
let token;
function reportSize() {
  const height = Math.ceil(document.body.getBoundingClientRect().height);
  if (token !== undefined) ipcRenderer.send('paper:tab-card-sized', token, height);
}

window.addEventListener('DOMContentLoaded', () => {
  const title = document.getElementById('title');
  const label = document.getElementById('memory-label');
  const value = document.getElementById('memory-value');
  new ResizeObserver(reportSize).observe(document.body);
  ipcRenderer.on('paper:tab-card', (_event, data) => {
    if (token !== data.token) title.scrollTop = 0;
    token = data.token;
    document.documentElement.dataset.theme = data.theme;
    document.documentElement.lang = data.language;
    document.documentElement.style.setProperty('--available-height', data.maxHeight + 'px');
    title.textContent = data.title;
    label.textContent = data.memoryLabel;
    const mib = data.kib / 1024;
    value.textContent = data.kib === null ? data.unavailable : mib >= 1024
      ? (data.language === 'de' ? germanNumbers : numbers).format(mib / 1024) + ' GB' : Math.round(mib) + ' MB';
    reportSize();
  });
  const send = (action) => ipcRenderer.send('paper:tab-card-pointer', action, token);
  document.documentElement.addEventListener('pointerenter', () => send('enter'));
  document.documentElement.addEventListener('pointerleave', () => send('leave'));
  document.addEventListener('pointerdown', () => send('dismiss'));
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') send('dismiss'); });
});
