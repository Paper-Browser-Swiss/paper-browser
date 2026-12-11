// Chromium can match :focus-visible on a text field after a pointer click.
document.addEventListener('pointerdown', () => {
  document.body.setAttribute('data-pointer-focus', '');
}, { capture: true, passive: true });
document.addEventListener('keydown', (event) => {
  if (event.key === 'Tab' || (event.key.startsWith('Arrow') && event.target.matches?.('select, input[type="radio"]'))) {
    document.body.removeAttribute('data-pointer-focus');
  }
}, { capture: true });
