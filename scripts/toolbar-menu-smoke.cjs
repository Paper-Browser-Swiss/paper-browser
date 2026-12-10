const assert = require('node:assert/strict');
const { dialogChecks } = require('./dialog-smoke.cjs');

function toolbarMenuChecks(window, until, click) {
  const { view } = dialogChecks(window, until);
  const execute = (source) => view().webContents.executeJavaScript(source);
  const open = async () => {
    await click('#menu');
    await until(() => view()?.webContents.executeJavaScript('Boolean(document.querySelector("dialog.menu[open]"))'),
      'in-window Paper menu');
    assert.equal(await execute(`(() => {
      const box = document.querySelector('dialog').getBoundingClientRect();
      return box.left >= 8 && box.right <= innerWidth - 8 && box.top >= 0 && box.bottom <= innerHeight;
    })()`), true, 'menu fits inside the window');
  };
  const item = (label) => `[...document.querySelectorAll('button[data-label]')].find((button) => button.dataset.label === ${JSON.stringify(label)})`;
  const enabled = (label) => execute(item(label) + '?.disabled === false');
  const select = (label) => execute(item(label) + '.click()');
  const labels = () => execute(`[...document.querySelectorAll('button[data-label]')].map((button) => button.dataset.label)`);
  const dismiss = async () => {
    await execute('choose(current.cancelId)');
    await until(() => !view(), 'menu dismissed');
  };
  return { open, enabled, select, labels, dismiss, execute };
}

module.exports = { toolbarMenuChecks };
