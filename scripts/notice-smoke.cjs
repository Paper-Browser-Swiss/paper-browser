const assert = require('node:assert/strict');

async function checkNotice(window, until, expected) {
  const current = () => window.contentView.children.find((view) => view.webContents?.getURL().endsWith('/notice.html'));
  const message = 'document.querySelector("#notice-message")?.textContent.includes(' + JSON.stringify(expected) + ')';
  await until(() => current()?.webContents.executeJavaScript(message), 'bottom-left notice for ' + expected);
  const notice = current();
  await until(async () => {
    const height = await notice.webContents.executeJavaScript('document.body.offsetHeight');
    return notice.getBounds().height === height;
  }, 'notice view fits its content');
  const [, height] = window.getContentSize();
  const bounds = notice.getBounds();
  const card = await notice.webContents.executeJavaScript(`(() => {
    const { left, bottom, top } = document.getElementById('notice-card').getBoundingClientRect();
    return { left, top, bottom, height: document.body.offsetHeight };
  })()`);
  assert.equal(window.contentView.children.at(-1), notice, 'notice is visible above the active page');
  assert.equal(bounds.x + card.left, 14);
  assert.equal(bounds.y + card.bottom, height - 14);
  assert.ok(bounds.y + card.top >= 76, 'notice does not cover the address bar');
  assert.equal(bounds.height, card.height, 'the view fits the card and its shadow');
  await notice.webContents.executeJavaScript('document.querySelector("button").click()');
  await until(() => !current(), 'dismissed bottom-left notice');
}

module.exports = { checkNotice };
