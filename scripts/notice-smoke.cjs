const assert = require('node:assert/strict');

async function checkNotice(window, until, expected) {
  const current = () => window.contentView.children.find((view) => view.webContents?.getURL().endsWith('/notice.html'));
  const message = 'document.querySelector("#notice-message")?.textContent.includes(' + JSON.stringify(expected) + ')';
  await until(() => current()?.webContents.executeJavaScript(message), 'bottom-left notice for ' + expected);
  const notice = current();
  const [, height] = window.getContentSize();
  const bounds = notice.getBounds();
  assert.equal(window.contentView.children.at(-1), notice, 'notice is visible above the active page');
  assert.equal(bounds.x, 14);
  assert.equal(bounds.y + bounds.height, height - 14);
  assert.ok(bounds.y >= 76, 'notice does not cover the address bar');
  await notice.webContents.executeJavaScript('document.querySelector("button").click()');
  await until(() => !current(), 'dismissed bottom-left notice');
}

module.exports = { checkNotice };
