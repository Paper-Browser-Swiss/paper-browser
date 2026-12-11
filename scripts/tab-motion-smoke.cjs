const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const { screen } = require('electron');

async function checkSingleTabDrag({ services, site, until }) {
  const { x, y } = screen.getPrimaryDisplay().workArea;
  const source = await services.open({ hidden: true, tabs: [site],
    bounds: { x: x + 60, y: y + 60, width: 760, height: 520 } });
  const { window, activeTab } = source;
  const chrome = window.webContents;
  const cursor = screen.getCursorScreenPoint;
  let point;
  screen.getCursorScreenPoint = () => point;
  try {
    window.show();
    window.focus();
    chrome.focus();
    await until(() => window.isFocused() && activeTab()?.committed && !activeTab().loading, 'single-tab window drag fixture');
    const tab = activeTab();
    const contents = tab.view.webContents;
    const originalWindows = services.allWindows();
    const grab = { x: 28, y: 15 };
    const mouse = (type, position = grab) => chrome.sendInputEvent({ type, ...position, button: 'left', clickCount: 1,
      ...(type === 'mouseMove' && { modifiers: ['leftButtonDown'] }) });
    const start = window.getPosition();
    const normalSize = window.getSize();
    point = { x: start[0] + grab.x, y: start[1] + grab.y };
    mouse('mouseDown');
    mouse('mouseMove', { x: grab.x + 3, y: grab.y });
    await wait(45);
    assert.deepEqual(window.getPosition(), start, 'small pointer movements still allow a click');
    point = { x: point.x + 72, y: point.y };
    mouse('mouseMove', { x: grab.x + 72, y: grab.y });
    const followsCursor = () => {
      const [left, top] = window.getPosition();
      return left === point.x - grab.x && top === point.y - grab.y;
    };
    await until(followsCursor, 'the existing single-tab window follows a horizontal drag before mouse-up');
    point = { x: point.x + 48, y: point.y + 46 };
    await until(followsCursor, 'the single-tab window keeps following while held');
    mouse('mouseUp');
    const dropped = window.getPosition();
    await wait(60);
    point = { x: point.x + 32, y: point.y + 32 };
    await wait(70);
    assert.deepEqual(window.getPosition(), dropped, 'the window stops following on mouse-up');
    assert.deepEqual(window.getSize(), normalSize);

    window.maximize();
    await until(() => window.isMaximized(), 'single-tab window maximized');
    const [left, top] = window.getPosition();
    point = { x: left + grab.x + 160, y: top + grab.y + 90 };
    mouse('mouseDown');
    mouse('mouseMove', { x: grab.x + 160, y: grab.y + 90 });
    await until(() => !window.isMaximized() && followsCursor(), 'drag restores a maximized window under the cursor');
    mouse('mouseUp');
    assert.deepEqual(window.getSize(), normalSize);
    assert.deepEqual(services.allWindows(), originalWindows, 'the drag keeps the same windows');
    assert.strictEqual(activeTab(), tab);
    assert.strictEqual(activeTab().view.webContents, contents);
    console.log('Single-tab window drag verified movement, release, maximized restore, and live tab identity.');
  } finally {
    screen.getCursorScreenPoint = cursor;
    if (!window.isDestroyed()) window.close();
  }
}

async function runTabMotionChecks({ services, site, until }) {
  await checkSingleTabDrag({ services, site, until });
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
  const cursor = screen.getCursorScreenPoint;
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
    const bounds = window.getContentBounds();
    let cursorPoint = { x: bounds.x + end.x, y: bounds.y + 100 };
    screen.getCursorScreenPoint = () => cursorPoint;
    const recentWindows = new Set(services.allWindows());
    mouse('mouseDown', end);
    mouse('mouseMove', { x: end.x, y: end.y + 58 });
    await until(() => {
      detached = services.allWindows().find((entry) => !recentWindows.has(entry) && entry.window.isVisible());
      return detached?.activeTab()?.view.webContents === original;
    }, 'native window shows the live tab while the mouse button is held');
    assert.equal(await original.executeJavaScript('window.paperDetachedFixture'), 126);
    assert.equal(snapshot().tabs.length, 2);
    assert.equal(detached.snapshot().tabs.length, 1);
    cursorPoint = { x: bounds.x + 36, y: bounds.y + 16 };
    await until(() => inspect('!document.getElementById("tab-drop-marker").hidden'), 'original window shows a drop position');
    mouse('mouseUp', { x: 36, y: 16 });
    await until(() => detached.window.isDestroyed() && activeTab().view.webContents === original, 'live page returns to the source window');
    assert.equal(snapshot().tabs[0], site + '/');
    assert.equal(await original.executeJavaScript('window.paperDetachedFixture'), 126);
    assert.equal(await inspect('document.getElementById("tab-drop-marker").hidden'), true);
    console.log('Tab motion verified reordering, spring settling, live detachment, and reinsertion into the original window.');
  } finally {
    screen.getCursorScreenPoint = cursor;
    if (detached && !detached.window.isDestroyed()) detached.window.close();
    if (!window.isDestroyed()) window.close();
  }
}

module.exports = { runTabMotionChecks };
