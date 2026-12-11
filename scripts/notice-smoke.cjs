const assert = require('node:assert/strict');

async function checkNotice(window, until, expected) {
  const current = () => window.contentView.children.find((view) => view.webContents?.getURL().endsWith('/notice.html'));
  const message = 'document.querySelector("#notice-message")?.textContent.includes(' + JSON.stringify(expected) + ')';
  await until(() => current()?.webContents.executeJavaScript(message), 'bottom-left notice for ' + expected);
  const notice = current();
  await until(async () => {
    const state = await notice.webContents.executeJavaScript(`({
      height: document.body.offsetHeight,
      visible: document.querySelector("#notice-card").hasAttribute("data-visible")
    })`);
    return state.visible && notice.getBounds().height === state.height;
  }, 'notice view fits its content');
  const [, height] = window.getContentSize();
  const bounds = notice.getBounds();
  const card = await notice.webContents.executeJavaScript(`(() => {
    const card = document.getElementById('notice-card');
    return { left: card.offsetLeft, top: card.offsetTop, bottom: card.offsetTop + card.offsetHeight,
      height: document.body.offsetHeight };
  })()`);
  assert.equal(window.contentView.children.at(-1), notice, 'notice is visible above the active page');
  assert.equal(bounds.x + card.left, 20);
  assert.equal(bounds.y + card.bottom, height - 20);
  assert.ok(bounds.y + card.top >= 76, 'notice does not cover the address bar');
  assert.equal(bounds.height, card.height, 'the view fits the card and its shadow');
  await notice.webContents.executeJavaScript('document.querySelector("button").click()');
  await until(() => !current(), 'dismissed bottom-left notice');
}

module.exports = { checkNotice };
