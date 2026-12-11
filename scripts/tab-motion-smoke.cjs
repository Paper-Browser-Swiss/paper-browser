const assert = require('node:assert/strict');

async function runTabMotionChecks({ services, site, until }) {
  const source = await services.open({ hidden: true, tabs: [site, site + '/next', ''] });
  const { window, activeTab, snapshot } = source;
  const chrome = window.webContents;
  const inspect = (code) => chrome.executeJavaScript(code);
  const pointOnTab = (index) => inspect(`(() => {
    const { x, y, width } = document.querySelectorAll('.tab-select')[${index}].getBoundingClientRect();
    return { x: Math.round(x + Math.min(28, width / 2)), y: Math.round(y + 15) };
  })()`);
  const mouse = (type, { x, y }) => chrome.sendInputEvent({ type, x, y, button: 'left', clickCount: 1,
    ...(type === 'mouseMove' && { modifiers: ['leftButtonDown'] }) });
  let detached;
  try {
    window.show();
    window.focus();
    chrome.focus();
    await until(() => window.isFocused() && activeTab()?.committed && !activeTab().loading, 'visible tab drag fixture');
    const original = activeTab().view.webContents;
    await original.executeJavaScript('window.paperDetachedFixture = 126');
    const first = await pointOnTab(0);
    const right = await inspect('Math.round(document.querySelector(".tab:last-child").getBoundingClientRect().right - 10)');
    mouse('mouseDown', first);
    mouse('mouseMove', { x: right, y: first.y });
    await until(() => inspect('document.querySelector(".tab:last-child").classList.contains("dragging")'),
      'dragged tab follows the press and reorders before mouse-up');
    await until(() => inspect(`Array.from(document.querySelectorAll('.tab')).some((row) =>
      !row.classList.contains('dragging') && row.style.translate !== '')`), 'sibling tabs spring to their new positions');
    mouse('mouseUp', { x: right, y: first.y });
    await until(() => snapshot().tabs.at(-1) === site + '/', 'tab reordered to the end');
    await until(() => inspect('[...document.querySelectorAll(".tab")].every((row) => !row.style.translate)'), 'tab springs settle');

    const end = await pointOnTab(2);
    const recentWindows = new Set(services.allWindows());
    mouse('mouseDown', end);
    mouse('mouseMove', { x: end.x, y: end.y + 58 });
    await until(() => {
      detached = services.allWindows().find((entry) => !recentWindows.has(entry) && entry.window.isVisible());
      return detached?.activeTab()?.view.webContents === original;
    }, 'native window shows the live tab while the mouse button is held');
    assert.equal(await original.executeJavaScript('window.paperDetachedFixture'), 126);
    assert.equal(snapshot().tabs.length, 2);
    mouse('mouseUp', { x: end.x, y: end.y + 58 });
    assert.equal(detached.snapshot().tabs.length, 1);
    console.log('Tab motion checks passed for drag-time reordering, spring settling, and live detachment before mouse-up.');
  } finally {
    if (detached && !detached.window.isDestroyed()) detached.window.close();
    if (!window.isDestroyed()) window.close();
  }
}

module.exports = { runTabMotionChecks };
