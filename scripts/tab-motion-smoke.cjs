const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { setTimeout: wait } = require('node:timers/promises');
const { promisify } = require('node:util');
const { screen } = require('electron');

async function checkWindowsPointer({ services, site, until }) {
  const { x, y } = screen.getPrimaryDisplay().workArea;
  const source = await services.open({ hidden: true, tabs: [site],
    bounds: { x: x + 110, y: y + 150, width: 640, height: 460 } });
  const destination = await services.open({ hidden: true, tabs: [site + '/next'],
    bounds: { x: x + 820, y: y + 250, width: 640, height: 460 } });
  const { window } = source;
  const drivePointer = async (steps, measuredWindow = window) => {
    const { stdout } = await promisify(execFile)('node', ['-e', `
      const koffi = require(process.env.PAPER_NATIVE_TEST_KOFFI);
      const user32 = koffi.load('user32.dll');
      user32.func('int __stdcall SetProcessDPIAware()')();
      const setCursor = user32.func('int __stdcall SetCursorPos(int x, int y)');
      const mouse = user32.func('void __stdcall mouse_event(uint32_t flags, uint32_t x, uint32_t y, uint32_t data, uintptr_t extra)');
      const visible = user32.func('int __stdcall IsWindowVisible(uintptr_t hwnd)');
      const pointType = koffi.struct({ x: 'int', y: 'int' });
      const windowAt = user32.func('WindowFromPoint', 'uintptr_t', [pointType]);
      const root = user32.func('uintptr_t __stdcall GetAncestor(uintptr_t hwnd, uint32_t flag)');
      const rect = koffi.struct({ left: 'int', top: 'int', right: 'int', bottom: 'int' });
      const getBounds = user32.func('GetWindowRect', 'int', ['uintptr_t', koffi.out(koffi.pointer(rect))]);
      const wait = require('node:timers/promises').setTimeout;
      const fixture = JSON.parse(process.env.PAPER_NATIVE_TEST_INPUT);
      const handle = BigInt(fixture.handle);
      (async () => {
        try {
          for (const [action, point] of fixture.steps) {
            if (action === 'move') {
              if (!setCursor(point.x, point.y)) throw new Error('Could not move the Windows test pointer');
            } else if (action === 'wait') await wait(point);
            else if (action === 'down') mouse(2, 0, 0, 0, 0);
            else if (action === 'up') mouse(4, 0, 0, 0, 0);
            else if (action === 'measure' || action === 'measure-point') {
              const measuredHandle = action === 'measure' ? handle : root(windowAt(point), 2);
              const bounds = {};
              getBounds(measuredHandle, bounds);
              console.log(JSON.stringify({ ...bounds, handle: String(measuredHandle), visible: Boolean(visible(measuredHandle)) }));
            }
          }
        } finally {
          setCursor(fixture.restore.x, fixture.restore.y);
          mouse(4, 0, 0, 0, 0);
        }
      })().catch(error => { console.error(error); process.exitCode = 1; });
    `], { windowsHide: true, env: { ...process.env, PAPER_NATIVE_TEST_KOFFI: require.resolve('koffi'),
      PAPER_NATIVE_TEST_INPUT: JSON.stringify({ steps, handle: String(measuredWindow.getNativeWindowHandle().readBigUInt64LE()),
        restore: screen.dipToScreenPoint(screen.getCursorScreenPoint()) }) } });
    return JSON.parse(stdout.trim());
  };
  const point = (bounds, dx, dy) => screen.dipToScreenPoint({ x: bounds.x + dx, y: bounds.y + dy });
  const start = (bounds) => [
    ['move', point(bounds, 65, 16)], ['wait', 90], ['down'], ['wait', 65],
    ['move', point(bounds, 77, 16)], ['wait', 150],
  ];
  let floatWindow;
  const open = services.open;
  try {
    destination.window.showInactive();
    window.setAlwaysOnTop(true);
    window.show();
    window.focus();
    window.webContents.focus();
    await until(() => source.activeTab()?.committed && destination.activeTab()?.committed, 'Windows pointer test pages');
    const page = source.activeTab().view.webContents;
    const initial = window.getContentBounds();
    const move = window.setPosition.bind(window);
    let timerMoves = 0;
    window.setPosition = (...args) => { timerMoves++; move(...args); };
    const held = await drivePointer([
      ...start(initial), ['move', point(initial, 237, 102)], ['wait', 160],
      ['measure'], ['up'], ['wait', 180],
    ]);
    assert.ok(held.left > point(initial, 100, 0).x, 'the existing window moves while the real mouse is held');
    assert.equal(timerMoves, 0, 'Windows moves the window without periodic setPosition calls');
    assert.equal(source.activeTab().view.webContents, page);

    const target = destination.window.getContentBounds();
    const hide = window.hide.bind(window);
    let handoffOrigin;
    window.hide = () => {
      handoffOrigin = window.getContentBounds();
      hide();
    };
    const joined = await drivePointer([
      ...start(window.getContentBounds()), ['move', point(target, 160, 16)],
      ['wait', 320], ['measure'], ['up'], ['wait', 180],
    ]);
    assert.equal(joined.visible, false, 'the single-tab window hides when its page joins another strip before mouse-up');
    assert.ok(Math.abs(handoffOrigin.x - (target.x + 160 - 77)) < 25 && Math.abs(handoffOrigin.y - target.y) < 25,
      'the floating window stays near the join point until it hides');
    await until(() => window.isDestroyed() && destination.activeTab().view.webContents === page, 'native window drag joins live page');

    const origin = destination.window;
    const originBounds = origin.getContentBounds();
    const firstTab = destination.snapshot().tabs[0];
    origin.setAlwaysOnTop(true);
    origin.focus();
    origin.webContents.focus();
    let initialFloatX;
    let floatHandle;
    let floatTimerMoves = 0;
    services.open = async (options) => {
      const entry = await open(options);
      floatWindow = entry.window;
      initialFloatX = floatWindow.getBounds().x;
      floatHandle = String(floatWindow.getNativeWindowHandle().readBigUInt64LE());
      const set = floatWindow.setPosition.bind(floatWindow);
      floatWindow.setPosition = (...args) => { floatTimerMoves++; set(...args); };
      return entry;
    };
    const away = point(originBounds, -100, 210);
    const tornOut = await drivePointer([
      ...start(originBounds), ['move', point(originBounds, 75, 110)], ['wait', 320],
      ['move', point(originBounds, -20, 155)], ['wait', 110],
      ['move', away], ['wait', 160], ['measure-point', away],
      ['move', point(originBounds, 150, 16)], ['wait', 320], ['up'], ['wait', 180],
    ], origin);
    assert.equal(tornOut.handle, floatHandle, 'the detached window follows the held pointer across the screen');
    assert.ok(tornOut.left < screen.dipToScreenPoint({ x: initialFloatX - 80, y: originBounds.y }).x);
    assert.ok(floatTimerMoves <= 1, 'the detached window uses native movement after its initial placement');
    await until(() => floatWindow.isDestroyed() && destination.snapshot().tabs.includes(firstTab),
      'the same native drag rejoins the source tab strip');
    console.log('Real Windows pointer verified that a torn-out tab moves natively and can rejoin its strip while held.');
    console.log('Real Windows pointer verified native whole-window movement and joining another strip while held.');
  } finally {
    services.open = open;
    if (floatWindow && !floatWindow.isDestroyed()) floatWindow.close();
    if (!window.isDestroyed()) window.close();
    if (!destination.window.isDestroyed()) destination.window.close();
  }
}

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

async function checkTabSwapOverlap({ services, site, until }) {
  const source = await services.open({ hidden: true, tabs: [site, site + '/next'], activeIndex: 1 });
  const { window } = source;
  const chrome = window.webContents;
  const inspect = (code) => chrome.executeJavaScript(code);
  try {
    window.show();
    window.focus();
    chrome.focus();
    await until(() => window.isFocused() && source.activeTab()?.committed, 'two-tab drag fixture');
    const [first, second] = await inspect(`Array.from(document.querySelectorAll('.tab'), row => {
      const { left, top, width } = row.getBoundingClientRect();
      return { left, top, width, id: Number(row.dataset.tabId) };
    })`);
    const plusLeft = await inspect('document.querySelector("#new-tab").getBoundingClientRect().left');
    const order = () => inspect('Array.from(document.querySelectorAll(".tab"), row => Number(row.dataset.tabId))');
    const plusVisibility = () => inspect('getComputedStyle(document.querySelector("#new-tab")).visibility');
    const grab = 28;
    const y = Math.round(first.top + 15);
    const mouse = (type, x) => chrome.sendInputEvent({ type, x, y, button: 'left', clickCount: 1,
      ...(type === 'mouseMove' && { modifiers: ['leftButtonDown'] }) });
    const dragTo = async (left) => {
      const x = Math.round(left + grab);
      mouse('mouseMove', x);
      await until(() => inspect(`Math.abs(document.querySelector('.tab.dragging')?.getBoundingClientRect().left -
        ${x - grab}) <= 1`), 'dragged tab tracks the requested overlap');
      return x;
    };
    const neighborLeft = () => inspect(`document.querySelector('[data-tab-id="${second.id}"]').getBoundingClientRect().left`);
    const coverage = Math.min(first.width, second.width) * 0.55;
    const forwardThreshold = second.left - first.width + coverage;
    const reverseThreshold = first.left + second.width - coverage;
    assert.equal(source.activeTab().id, second.id);
    mouse('mouseDown', Math.round(first.left + grab));
    await until(() => source.activeTab().id === first.id, 'press activates a background tab before movement');
    await until(() => inspect('document.querySelector(".tab.active").dataset.tabId === "' + first.id + '"'),
      'the tab strip shows the pressed tab before a drag');
    assert.ok(chrome.isFocused(), 'the strip keeps focus while holding a tab');
    await dragTo(forwardThreshold - 4);
    assert.equal(await neighborLeft(), second.left, 'just under 55% overlap keeps the right tab in place');
    assert.equal(await plusVisibility(), 'hidden');
    assert.equal(await inspect('document.querySelector("#new-tab").getBoundingClientRect().left'), plusLeft);
    await dragTo(forwardThreshold + 4);
    await until(async () => (await neighborLeft()) <= first.left + 1, 'just over 55% overlap moves the right tab aside');
    assert.deepEqual(await order(), [first.id, second.id], 'crossing a tab previews the order without changing the DOM');
    await dragTo(reverseThreshold + 4);
    assert.ok((await neighborLeft()) <= first.left + 1, 'reversing keeps the left tab until 55% overlap');
    await dragTo(reverseThreshold - 4);
    await until(async () => (await neighborLeft()) >= second.left - 1, 'just over 55% overlap moves the left tab back');
    const x = await dragTo(plusLeft);
    mouse('mouseUp', x);
    await until(() => inspect(`!document.querySelector('.tab.dragging') &&
      Boolean(document.querySelector('[data-tab-id="${first.id}"]').style.translate) &&
      getComputedStyle(document.querySelector('#new-tab')).visibility === 'hidden'`),
      'the new-tab button stays hidden while a released tab springs back');
    await until(async () => (await plusVisibility()) === 'visible', 'new-tab button returns after the spring settles');
    assert.equal(await inspect(`document.querySelector('[data-tab-id="${first.id}"]').style.translate`), '');
    await until(() => source.snapshot().tabs.at(-1) === site + '/', 'overlap-based order persists');
    assert.equal(source.activeTab().id, first.id, 'the reordered tab stays selected');
    await until(() => source.activeTab().view.webContents.isFocused(), 'releasing the drag focuses the visible page');
    const other = { x: Math.round(first.left + grab), y, button: 'middle', clickCount: 1 };
    chrome.sendInputEvent({ type: 'mouseDown', ...other });
    assert.equal(source.activeTab().id, first.id);
    chrome.sendInputEvent({ type: 'mouseUp', ...other });
    await until(() => source.snapshot().tabs.length === 1, 'middle-click closes the background tab');
    assert.equal(source.activeTab().id, first.id);
    console.log('Tab overlap verified 55% swaps in both directions, unchanged DOM order while held, and the new-tab button returning after settling.');
  } finally {
    if (!window.isDestroyed()) window.close();
  }
}

async function checkOverflowDrag({ services, site, until }) {
  const source = await services.open({ hidden: true, bounds: { width: 760, height: 520 },
    tabs: [site, ...Array(9).fill('')] });
  const { window } = source;
  const chrome = window.webContents;
  try {
    window.show();
    window.focus();
    chrome.focus();
    await until(() => window.isFocused() && source.activeTab()?.committed, 'overflowing tab strip fixture');
    const { first, edge, y } = await chrome.executeJavaScript(`(() => {
      const tab = document.querySelector('.tab-select').getBoundingClientRect();
      const bar = document.querySelector('.tabbar');
      return { first: Math.round(tab.left + 28), y: Math.round(tab.top + 15),
        edge: Math.floor(bar.getBoundingClientRect().right - parseFloat(getComputedStyle(bar).paddingRight)) - 6 };
    })()`);
    chrome.sendInputEvent({ type: 'mouseDown', x: first, y, button: 'left', clickCount: 1 });
    chrome.sendInputEvent({ type: 'mouseMove', x: edge, y, modifiers: ['leftButtonDown'] });
    await until(() => chrome.executeJavaScript(`(() => {
      const strip = document.getElementById('tabs');
      return strip.scrollLeft > 100 && strip.scrollWidth - strip.clientWidth - strip.scrollLeft <= 1;
    })()`), 'holding the pointer at the edge scrolls through all the tabs');
    chrome.sendInputEvent({ type: 'mouseUp', x: edge, y, button: 'left', clickCount: 1 });
    await until(() => source.snapshot().tabs.at(-1) === site + '/', 'dropping at the scrolled edge places the tab last');
    console.log('Overflowing tab strip verified continuous edge scrolling and dropping at the end.');
  } finally {
    if (!window.isDestroyed()) window.close();
  }
}

async function runTabMotionChecks({ services, site, until }) {
  await checkTabSwapOverlap({ services, site, until });
  await checkOverflowDrag({ services, site, until });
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
    const right = await inspect(`(() => {
      const bar = document.querySelector('.tabbar');
      return Math.floor(bar.getBoundingClientRect().right - parseFloat(getComputedStyle(bar).paddingRight)) - 8;
    })()`);
    const originalStripRight = await inspect('document.getElementById("tabs").getBoundingClientRect().right');
    assert.ok(right - originalStripRight > 200, 'fixture has empty tab-strip space before the caption buttons');
    mouse('mouseDown', first);
    mouse('mouseMove', { x: right, y: first.y });
    await until(() => inspect('document.querySelector(".tab:first-child").classList.contains("dragging")'),
      'dragged tab follows the press while keeping its DOM position');
    await until(() => inspect(`Array.from(document.querySelectorAll('.tab')).some((row) =>
      !row.classList.contains('dragging') && row.style.translate !== '')`), 'sibling tabs spring to their new positions');
    const visualRight = await inspect('document.querySelector(".tab.dragging").getBoundingClientRect().right');
    assert.ok(visualRight >= right && visualRight <= right + 9, 'the dragged tab reaches the controls across the empty space');
    mouse('mouseUp', { x: right, y: first.y });
    await until(() => snapshot().tabs.at(-1) === site + '/', 'tab reordered to the end');
    await until(() => inspect('[...document.querySelectorAll(".tab")].every((row) => !row.style.translate)'), 'tab springs settle');

    const end = await pointOnTab(2);
    const bounds = window.getContentBounds();
    let cursorPoint = { x: bounds.x + end.x, y: bounds.y + 100 };
    screen.getCursorScreenPoint = () => cursorPoint;
    const recentWindows = new Set(services.allWindows());
    const dragId = activeTab().id;
    if (process.platform === 'win32') {
      // Injected mouse events cannot hold Windows capture across native windows.
      // Exercise the renderer's handoff here. checkWindowsPointer drives the real gesture.
      source.perform('tab-window-drag', { id: dragId, grabX: 28, grabY: end.y });
    } else {
      mouse('mouseDown', end);
      mouse('mouseMove', { x: end.x, y: end.y + 58 });
    }
    await until(() => {
      detached = services.allWindows().find((entry) => !recentWindows.has(entry) && entry.window.isVisible());
      return detached?.activeTab()?.view.webContents === original;
    }, 'native window shows the live tab while the mouse button is held');
    assert.equal(await original.executeJavaScript('window.paperDetachedFixture'), 126);
    assert.equal(snapshot().tabs.length, 2);
    assert.equal(detached.snapshot().tabs.length, 1);
    await inspect(`(() => {
      const strip = document.getElementById('tabs');
      const rows = new Set(strip.children);
      const observer = new MutationObserver(() => {
        const incoming = [...strip.children].find(row => !rows.has(row));
        if (!incoming) return;
        observer.disconnect();
        window.paperTabArrival = {
          dragging: incoming.classList.contains('dragging'),
          left: incoming.getBoundingClientRect().left,
          plusHidden: getComputedStyle(document.getElementById('new-tab')).visibility === 'hidden'
        };
      });
      observer.observe(strip, { childList: true });
    })()`);
    cursorPoint = { x: bounds.x + right, y: bounds.y + 16 };
    assert.equal(source.tabDropPoint(cursorPoint), right, 'the original strip accepts the cursor beside the caption controls');
    await until(() => !detached.window.isVisible() && activeTab().view.webContents === original, 'hover joins the original window before mouse-up')
      .catch((error) => {
        error.message += ` (source focused: ${window.isFocused()}, detached focused: ${detached.window.isFocused()}, detached visible: ${detached.window.isVisible()})`;
        throw error;
      });
    assert.equal(snapshot().tabs.at(-1), site + '/', 'the empty space beside the caption controls accepts a tab at the end');
    const arrival = await inspect('window.paperTabArrival');
    assert.ok(arrival.dragging && arrival.plusHidden && Math.abs(arrival.left - (right - 28)) < 3,
      'the incoming tab is already held at the pointer in its first destination frame');
    await until(() => inspect('document.querySelector(".tab:last-child").classList.contains("dragging")'), 'the joined tab is still being dragged');

    cursorPoint = { x: bounds.x + 36, y: bounds.y + 120 };
    await until(() => detached.window.isVisible() && detached.activeTab().view.webContents === original,
      'leaving the strip pulls the same live tab back out while held');
    cursorPoint = { x: bounds.x + 36, y: bounds.y + 16 };
    await until(() => !detached.window.isVisible() && activeTab().view.webContents === original, 'held tab joins again at the other end');
    if (process.platform === 'win32') source.perform('tab-window-drag-end', { id: dragId, focus: true });
    else mouse('mouseUp', { x: 36, y: 16 });
    await until(() => detached.window.isDestroyed() && activeTab().view.webContents === original, 'live page returns to the source window');
    assert.equal(snapshot().tabs[0], site + '/');
    assert.equal(await original.executeJavaScript('window.paperDetachedFixture'), 126);
    assert.equal(await inspect('!document.querySelector(".tab.dragging")'), true);
    console.log('Tab motion verified full-width dragging, spring settling, live detachment, immediate joining, and leaving and rejoining a strip while held.');
  } finally {
    screen.getCursorScreenPoint = cursor;
    if (detached && !detached.window.isDestroyed()) detached.window.close();
    if (!window.isDestroyed()) window.close();
  }
  if (process.platform === 'win32' && process.env.PAPER_SMOKE_NATIVE_TAB_MOTION === '1') {
    await checkWindowsPointer({ services, site, until });
  }
}

module.exports = { runTabMotionChecks };
