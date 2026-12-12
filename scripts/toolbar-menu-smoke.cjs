const assert = require('node:assert/strict');
const { dialogChecks } = require('./dialog-smoke.cjs');

async function openToolbarButton(window, until, click, selector) {
  const button = 'document.querySelector(' + JSON.stringify(selector) + ')';
  const inspect = (code) => window.webContents.executeJavaScript(code);
  const iconPaint = () => inspect(`Array.from(${button}.children, (icon) => {
    const style = getComputedStyle(icon);
    return [style.color, style.backgroundColor, style.filter, icon.getAttribute('src')];
  })`);
  const before = await iconPaint();
  await click(selector);
  await until(() => inspect(`(() => {
    const trigger = ${button};
    const style = getComputedStyle(trigger);
    const fill = matchMedia('(forced-colors: active)').matches ? getComputedStyle(trigger, '::before') : style;
    const box = trigger.getBoundingClientRect();
    return trigger.ariaExpanded === 'true' && style.cursor === 'pointer' &&
      fill.backgroundColor !== 'rgba(0, 0, 0, 0)' && style.boxShadow === 'none' &&
      style.borderTopWidth === '0px' && (trigger.matches(':focus-visible') || style.outlineStyle === 'none') &&
      document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest('button') === trigger;
  })()`), selector + ' shows its expanded background and owns its pointer hit area');
  assert.deepEqual(await iconPaint(), before, selector + ' keeps its original icon colors');
}

function toolbarMenuChecks(window, until, click) {
  const { view } = dialogChecks(window, until);
  const execute = (source) => view().webContents.executeJavaScript(source);
  const open = async () => {
    await openToolbarButton(window, until, click, '#menu');
    await until(() => view()?.webContents.executeJavaScript('Boolean(document.querySelector("dialog.menu[open]"))'),
      'in-window Paper menu');
    assert.equal(await execute('document.activeElement.id'), 'sheet-actions', 'no command selected on open');
    assert.equal(await execute(`(() => {
      const box = document.querySelector('dialog').getBoundingClientRect();
      return box.left >= 8 && box.right <= innerWidth - 8 && box.top >= 0 && box.bottom <= innerHeight;
    })()`), true, 'menu fits inside the window');
    assert.equal(await execute(`(() => {
      const left = document.querySelector('dialog').getBoundingClientRect().left;
      const labels = [...document.querySelectorAll('button[data-label] > span')].map((span) => span.getBoundingClientRect().left);
      return labels[0] - left <= 15 && labels.every((x) => x === labels[0]);
    })()`), true, 'menu labels share a narrow left inset');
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

module.exports = { toolbarMenuChecks, openToolbarButton };
