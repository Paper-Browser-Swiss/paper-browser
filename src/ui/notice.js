const card = document.getElementById('notice-card');
const message = document.getElementById('notice-message');
window.paperNotice.onContent((value) => {
  document.documentElement.dataset.theme = value.theme;
  message.textContent = value.message;
  window.paperNotice.height(Math.ceil(card.getBoundingClientRect().height));
});
new ResizeObserver(() => window.paperNotice.height(Math.ceil(card.getBoundingClientRect().height))).observe(card);
document.querySelector('button').addEventListener('click', () => window.paperNotice.dismiss());
