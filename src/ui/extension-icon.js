function createExtensionIcon(icon, name) {
  const element = document.createElement(icon ? 'img' : 'span');
  element.className = 'extension-icon';
  element.setAttribute('aria-hidden', 'true');
  if (icon) {
    element.alt = '';
    element.draggable = false;
    element.src = icon;
  } else {
    element.classList.add('extension-icon-fallback');
    element.textContent = name.match(/[\p{L}\p{N}]/u)?.[0].toUpperCase() || '·';
  }
  return element;
}
