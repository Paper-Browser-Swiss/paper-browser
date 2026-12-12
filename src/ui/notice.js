const message = document.getElementById('notice-message');
const card = document.getElementById('notice-card');
const resize = () => window.paperNotice.height(document.body.offsetHeight);
window.paperNotice.onContent((value) => {
  if (!value) {
    card.removeAttribute('data-visible');
    return;
  }
  window.paperLanguage.setLanguage(value.language);
  document.documentElement.dataset.theme = value.theme;
  message.textContent = value.message;
  message.scrollTop = 0;
  card.setAttribute('data-visible', '');
  // A newly attached view can still report its previous width until the next layout.
  document.fonts.ready.then(resize);
});
window.addEventListener('resize', resize);
new ResizeObserver(resize).observe(document.body);
const dismiss = document.querySelector('button');
dismiss.addEventListener('mousedown', (event) => event.preventDefault());
dismiss.addEventListener('click', () => window.paperNotice.dismiss());
