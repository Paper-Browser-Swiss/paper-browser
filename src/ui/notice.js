const message = document.getElementById('notice-message');
const resize = () => window.paperNotice.height(document.body.offsetHeight);
window.paperNotice.onContent((value) => {
  document.documentElement.dataset.theme = value.theme;
  message.textContent = value.message;
  resize();
});
new ResizeObserver(resize).observe(document.body);
document.querySelector('button').addEventListener('click', () => window.paperNotice.dismiss());
