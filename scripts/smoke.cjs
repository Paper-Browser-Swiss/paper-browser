const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { setTimeout: wait } = require('node:timers/promises');
const { app, BrowserWindow, dialog, Menu } = require('electron');
const { dialogChecks } = require('./dialog-smoke.cjs');
const { toolbarMenuChecks, openToolbarButton } = require('./toolbar-menu-smoke.cjs');
const { settingsChecks } = require('./settings-smoke.cjs');
const { checkNotice } = require('./notice-smoke.cjs');

async function until(check, label) {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (await check()) return;
    await wait(50);
  }
  throw new Error('Timed out checking ' + label);
}

async function runSmokeTest({ window, activeTab, siteExceptions, toggleSite, services }) {
  if (process.env.PAPER_CHECK) return require('./regression-smoke.cjs').checkRegression({ window, activeTab, services });
  const received = [];
  const ui = window.webContents;
  let finishDownload;
  let port;
  const server = http.createServer((request, response) => {
    received.push({ host: request.headers.host, url: request.url, gpc: request.headers['sec-gpc'], cache: request.headers['cache-control'],
      cookie: request.headers.cookie });
    response.setHeader('Cache-Control', 'no-store');
    const nested = request.url === '/next';
    if (request.url === '/site-icon.svg' || request.url === '/favicon.ico') {
      response.setHeader('Content-Type', 'image/svg+xml');
      response.end('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#615df5"/></svg>');
    } else if (request.url.endsWith('.js')) {
      response.setHeader('Content-Type', 'text/javascript');
      response.end('document.body.dataset.thirdParty = "loaded";');
    } else if (request.url === '/download-review') {
      response.setHeader('Content-Type', 'application/octet-stream');
      response.setHeader('Content-Disposition', 'attachment; filename="Paper-review-fixture.exe"');
      response.end('Inert test data, never executed.');
    } else if (request.url === '/slow-review') {
      response.setHeader('Content-Type', 'application/octet-stream');
      response.setHeader('Content-Disposition', 'attachment; filename="Paper-review-slow.exe"');
      response.setHeader('Content-Length', '1048576');
      response.write(Buffer.alloc(524288, 32));
      finishDownload = () => response.end(Buffer.alloc(524288, 32));
    } else if (request.url === '/download') {
      response.setHeader('Content-Type', 'application/octet-stream');
      response.setHeader('Content-Disposition', 'attachment; filename="paper-smoke.txt"');
      response.setHeader('Content-Length', '1048576');
      response.write('Paper download'.padEnd(524288));
      finishDownload = () => response.end(Buffer.alloc(524288, 32));
    } else if (request.url === '/redirect') {
      response.writeHead(302, { Location: '/next' });
      response.end();
    } else if (request.url === '/search?q=maps') {
      response.setHeader('Content-Type', 'text/html');
      response.end('<a href="http://maps.paper.test:' + port + '/lookup?location=hidden" id="result">Maps</a>');
    } else if (request.url === '/lookup?location=hidden') {
      response.writeHead(302, { Location: 'http://redirect.paper.test:' + port + '/hop' });
      response.end();
    } else if (request.url === '/hop') {
      response.writeHead(302, { Location: 'http://www.paper.test:' + port + '/map-view' });
      response.end();
    } else {
      response.setHeader('Content-Type', 'text/html');
      response.setHeader('Set-Cookie', 'paper-fixture=not-a-secret; Path=/');
      response.end('<!doctype html><title>' + (nested ? 'Paper second page' : 'Paper smoke page') +
        '</title><link rel="icon" type="image/svg+xml" href="/site-icon.svg"><body><a id="next" href="/redirect">Next</a>' +
        '<a id="tab" target="_blank" href="/next">New tab</a>' +
        '<a id="download" href="/download">Download</a><div id="ad-slot" data-ad-manager-id="fixture">Ad</div>' +
        '<div id="player" style="width:320px;height:180px"><video id="video" width="320" height="180" style="display:block;background:black"></video></div>' +
        '<script>const video = document.querySelector("#video");' +
        'video.addEventListener("dblclick", () => { window.fullscreenAttempt = video.parentElement.requestFullscreen()' +
        '.then(() => "entered", (error) => error.message); });</script>' +
        (nested ? '' : '<script src="http://360tag.net:' + port + '/analytics.js"></script>' +
          '<script src="http://ad.doubleclick.net:' + port + '/tag.js"></script>'));
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
  const site = 'http://www.paper.test:' + port;
  const page = () => activeTab().view.webContents;
  const inspect = (js) => ui.executeJavaScript(js);
  const navigate = (url) => inspect('document.querySelector("#address").value = ' +
    JSON.stringify(url) + '; document.querySelector("#address-form").requestSubmit()');
  const click = (selector) => inspect('document.querySelector(' + JSON.stringify(selector) + ').click()');
  const ctrlWheel = (target, x, y, deltaY) => target.sendInputEvent({
    type: 'mouseWheel', x, y, deltaY, modifiers: ['control'], canScroll: true,
  });
  const devToolsWheel = (target, x, y, deltaY) => target.debugger.sendCommand('Input.dispatchMouseEvent', {
    type: 'mouseWheel', x, y, deltaY, deltaX: 0, modifiers: 2,
  });
  const tabCount = (count) => inspect('document.querySelectorAll(".tab").length === ' + count);
  const preference = path.join(app.getPath('userData'), 'settings.json');
  const panels = dialogChecks(window, until);
  const settings = settingsChecks(window, until);
  const menu = toolbarMenuChecks(window, until, click);
  async function menuItem(label) {
    await menu.open();
    await menu.select(label);
  }

  async function openSettings(section = 'settings') {
    await menuItem('Settings');
    await until(() => settings.visible('settings'), 'Settings page');
    if (section !== 'settings') await settings.select(section);
  }

  async function connectionInfo() {
    await openToolbarButton(window, until, click, '#connection');
    const info = await panels.waitForDialog('Site information');
    assert.equal(await inspect('document.querySelector("#connection").ariaExpanded'), 'true');
    assert.ok(panels.view().getBounds().y >= 76, 'the open popup leaves its toolbar button under the pointer');
    assert.equal(BrowserWindow.getAllWindows().length, 1);
    assert.ok(window.contentView.children.includes(activeTab().view));
    await inspect(`(() => {
      const button = document.querySelector('#connection');
      const rect = button.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      if (hit.closest('button') !== button) throw new Error('The site controls button is covered by its own panel');
      hit.click();
    })()`);
    await until(() => !panels.view(), 'clicking the site controls again dismisses their panel');
    await until(() => inspect('document.querySelector("#connection").ariaExpanded === "false"'), 'site controls return to the closed state');
    return info;
  }
  const artifacts = path.resolve(__dirname, '..', '..', 'paper-verification');
  await fs.mkdir(artifacts, { recursive: true });

  async function reviewDownloads() {
    const downloads = services.downloadSessions.get(page().session);
    const directory = await fs.mkdtemp(path.join(artifacts, 'review-'));
    const wasVisible = window.isVisible();
    if (process.env.PAPER_DOWNLOAD_PREVIEW) window.show();
    for (const [decision, slow] of [['cancel', false], ['keep', false], ['keep', true]]) {
      const target = path.join(directory, (slow ? 'slow' : decision) + '.exe');
      page().downloadURL(site + (slow ? '/slow-review' : '/download-review'));
      await until(() => inspect('!!document.querySelector("#download-menu.needs-review")'), 'review badge');
      await wait(250);
      assert.equal(downloads.summary().review, 1);
      assert.ok(!panels.view(), 'no warning overlay on the website');
      await fs.access(target).then(() => assert.fail('saved before approving'), () => {});
      await openToolbarButton(window, until, click, '#download-menu');
      await panels.waitForDialog('Recent downloads');
      const review = '.transfer-review [data-command=' + decision + ']';
      const popover = () => panels.view().webContents;
      assert.ok(await popover().executeJavaScript('!!document.querySelector(".transfer-review [data-command=keep]") && !document.querySelector("[data-command=resume]")'));
      if (process.env.PAPER_DOWNLOAD_PREVIEW) {
        await wait(450);
        const [width] = window.getContentSize();
        await fs.writeFile(path.join(artifacts, 'review-' + decision + '.png'), (await popover().capturePage({
          x: width - 445, y: 0, width: 445, height: 390 })).toPNG());
      }
      if (decision === 'keep') {
        const save = dialog.showSaveDialog;
        try {
          dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
          await popover().executeJavaScript('document.querySelector(' + JSON.stringify(review) + ').click()');
          if (slow) {
            await until(() => !downloads.summary().review, 'approved before last bytes arrive');
            finishDownload();
          }
          await until(() => downloads.list(true)[0].saved, 'approved download saved');
        } finally { dialog.showSaveDialog = save; }
      } else {
        await panels.escape();
        assert.equal(downloads.summary().review, 1);
        await openToolbarButton(window, until, click, '#download-menu');
        await panels.waitForDialog('Recent downloads');
        await popover().executeJavaScript('document.querySelector("#all-downloads").click()');
        await until(() => settings.inspect('!!document.querySelector(".transfer-review [data-command=keep]")'), 'review in Downloads');
        await settings.click(review);
      }
      await until(() => !downloads.list(true)[0].active, 'review decision completed');
      const outcome = downloads.list(true)[0].state;
      assert.equal(outcome, decision === 'keep' ? 'completed' : 'cancelled');
      if (slow) assert.equal((await fs.stat(target)).size, 1048576);
      else if (decision === 'keep') assert.equal(await fs.readFile(target, 'utf8'), 'Inert test data, never executed.');
      else {
        await fs.access(target).then(() => assert.fail('cancelled file saved'), () => {});
        services.allWindows()[0].perform('close-panel', 'downloads');
        await until(() => window.contentView.children.includes(activeTab().view), 'site after review');
      }
      await until(() => inspect('!document.querySelector("#download-menu.needs-review")'), 'badge clears');
      await downloads.act(downloads.list(true)[0].id, 'remove');
      if (decision === 'keep') await fs.unlink(target);
    }
    if (process.env.PAPER_DOWNLOAD_PREVIEW && !wasVisible) window.hide();
    await fs.rmdir(directory);
    console.log('Download review verified in both lists, including dismissal, cancellation and explicit approval.');
  }

  async function shortcutChecks() {
    const key = (target, keyCode, modifiers) => {
      for (const type of ['keyDown', 'keyUp']) target.sendInputEvent({ type, keyCode, modifiers });
    };
    const original = activeTab();
    for (const [code, modifiers] of [['R', ['control', 'shift']], ['F5', ['shift']]]) {
      const start = received.length;
      key(page(), code, modifiers);
      await until(() => !activeTab().loading && received.slice(start).some(({ url, cache }) =>
        url === '/' && cache === 'no-cache'), 'cache bypass with ' + code);
    }
    assert.equal(await inspect('document.querySelector("#page-zoom").hidden'), true);
    await page().executeJavaScript(`window.addEventListener('wheel', (event) => {
      window.wheelOnPage = (window.wheelOnPage || 0) + 1;
      if (event.ctrlKey) event.preventDefault();
    }, { capture: true, passive: false });
    window.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, cancelable: true, deltaY: -120 }));`);
    const wheel = (deltaY, modifiers = []) => page().sendInputEvent({
      type: 'mouseWheel', x: 100, y: 90, deltaY, modifiers, canScroll: true,
    });
    const actualZoom = (percent) => Math.round(page().getZoomFactor() * 100) === percent;
    const unzoomedWidth = await page().executeJavaScript('window.innerWidth');
    wheel(-120);
    await until(() => page().executeJavaScript('window.wheelOnPage === 2'), 'ordinary wheel reaches the webpage');
    assert.ok(actualZoom(100), 'webpage-dispatched Ctrl+wheel and ordinary wheel leave page zoom alone');
    wheel(120, ['control']);
    await until(() => actualZoom(110), 'Ctrl+wheel zooms in over a page with its own wheel handler');
    await until(async () => Math.abs(await page().executeJavaScript('window.innerWidth') - unzoomedWidth / 1.1) <= 1,
      'the webpage layout changes at 110% zoom');
    await until(() => inspect('document.querySelector("#page-zoom").title === "Page zoom (110%)" && !document.querySelector("#page-zoom").hidden'), 'address-bar zoom indicator');
    assert.equal(await page().executeJavaScript('window.wheelOnPage'), 2);
    assert.equal(JSON.parse(await fs.readFile(preference, 'utf8')).zoomLevels[site], 1.1);
    await click('#page-zoom');
    await panels.waitForDialog('Page zoom');
    const zoomSheet = () => panels.view().webContents;
    const panelZoom = (percent) => zoomSheet().executeJavaScript(`document.querySelector('#zoom-percent').value === '${percent}%'`);
    assert.ok(await panelZoom(110));
    await zoomSheet().executeJavaScript('document.querySelector("#zoom-in").click()');
    await until(() => panelZoom(120), 'zoom panel stays open and updates');
    assert.ok(actualZoom(120));
    const zoomBounds = await zoomSheet().executeJavaScript('document.querySelector("dialog").getBoundingClientRect().toJSON()');
    const panelWheel = (deltaY) => ctrlWheel(zoomSheet(), Math.round(zoomBounds.x + 24), Math.round(zoomBounds.y + 14), deltaY);
    zoomSheet().focus();
    panelWheel(120);
    await until(() => panelZoom(130), 'Ctrl+wheel works over the open zoom panel');
    panelWheel(-120);
    await until(() => panelZoom(120), 'Ctrl+wheel reverses the zoom over the panel');
    await panels.escape();
    await click('#page-zoom');
    await panels.waitForDialog('Page zoom');
    await panels.clickOutside(30, 220);
    page().focus();
    wheel(-120, ['control']);
    await until(() => actualZoom(110), 'Ctrl+wheel zooms out');
    const otherOrigin = 'http://other.paper.test:' + port;
    await page().executeJavaScript(`
      const zoomFrame = document.createElement('iframe');
      zoomFrame.src = ${JSON.stringify(otherOrigin + '/next')};
      zoomFrame.style = 'position:fixed;inset:0;width:240px;height:180px;border:0';
      document.body.append(zoomFrame);
    `);
    const zoomFrame = () => page().mainFrame.frames.find((frame) => frame.url === otherOrigin + '/next');
    await until(zoomFrame, 'cross-origin wheel fixture');
    assert.equal(await zoomFrame().executeJavaScript('typeof require === "undefined" && typeof process === "undefined"'), true,
      'the subframe preload leaves the website isolated from Node');
    await zoomFrame().executeJavaScript("window.addEventListener('wheel', () => { window.frameReceivedWheel = true; });");
    wheel(-120);
    await until(() => zoomFrame().executeJavaScript('window.frameReceivedWheel'), 'pointer wheel reaches the cross-origin frame');
    wheel(120, ['control']);
    await until(() => actualZoom(120), 'Ctrl+wheel over an embedded frame zooms the tab');
    await page().executeJavaScript('document.querySelector("iframe").remove()');
    const previousNavigation = activeTab().navigation;
    key(page(), 'R', ['control']);
    await until(() => activeTab().navigation > previousNavigation && activeTab().committed && actualZoom(120),
      'saved zoom is applied when a page reloads');
    await click('#page-zoom');
    await panels.waitForDialog('Page zoom');
    await zoomSheet().executeJavaScript('document.querySelector("#zoom-reset").click()');
    await until(async () => !panels.view() && actualZoom(100) && await inspect('document.querySelector("#page-zoom").hidden'),
      'Reset closes the zoom panel and hides the icon');
    assert.equal(JSON.parse(await fs.readFile(preference, 'utf8')).zoomLevels[site], undefined);
    wheel(30, ['control']);
    await until(() => actualZoom(110), 'a partial wheel tick zooms immediately');
    wheel(30, ['control']);
    wheel(30, ['control']);
    await wait(100);
    assert.ok(actualZoom(110), 'the remaining partial ticks do not produce extra zoom steps');
    wheel(-30, ['control']);
    await until(() => actualZoom(100), 'a partial tick in the opposite direction reverses the zoom');
    ui.focus();
    const addressWheel = (deltaY) => ui.sendInputEvent({
      type: 'mouseWheel', x: 200, y: 52, deltaY, modifiers: ['control'], canScroll: true,
    });
    addressWheel(120);
    await until(() => actualZoom(110), 'Ctrl+wheel over the address bar zooms the active webpage');
    assert.equal(ui.getZoomFactor(), 1, 'page zoom leaves the toolbar at its original size');
    addressWheel(-120);
    await until(() => actualZoom(100), 'Ctrl+wheel over the address bar resets the active webpage');
    const wasVisible = window.isVisible();
    window.show();
    window.focus();
    try {
      await page().executeJavaScript(`const marker = document.createElement('div');
        marker.id = 'zoom-paint-marker';
        marker.style.cssText = 'position:fixed;top:4px;left:4px;width:100px;height:8px;background:lime;pointer-events:none;z-index:999';
        document.body.append(marker);`);
      const paintedWidth = async () => {
        const shot = await page().capturePage({ x: 0, y: 0, width: 150, height: 25 });
        const pixels = shot.toBitmap();
        let run = 0;
        let widest = 0;
        for (let offset = 0; offset < pixels.length; offset += 4) {
          const green = pixels[offset] === 0 && pixels[offset + 1] === 255 && pixels[offset + 2] === 0;
          run = green ? run + 1 : 0;
          widest = Math.max(widest, run);
        }
        return widest;
      };
      let initialPixels;
      await until(async () => (initialPixels = await paintedWidth()) > 0, 'zoom marker is painted');
      await inspect(`(() => {
        const address = document.getElementById('address');
        address.focus();
        address.value = '';
        address.dispatchEvent(new InputEvent('input', { bubbles: true }));
      })()`);
      const suggestions = () => window.contentView.children.find((view) => view.webContents?.getURL().endsWith('/suggestions.html'));
      await until(suggestions, 'address suggestions for the wheel shortcut');
      const suggestionContents = suggestions().webContents;
      suggestionContents.debugger.attach('1.3');
      try {
        await devToolsWheel(suggestionContents, 90, 18, -30);
        await until(() => actualZoom(110) && !suggestions(), 'Ctrl+wheel over suggestions zooms the webpage');
        await until(async () => Math.abs(await paintedWidth() - initialPixels * 1.1) <= 2,
          'Ctrl+wheel paints a 100 CSS pixel element 10% wider');
      } finally { suggestionContents.debugger.detach(); }
      await page().executeJavaScript('document.getElementById("zoom-paint-marker").remove()');
    } finally {
      if (!wasVisible) window.hide();
    }
    page().focus();
    key(page(), '0', ['control']);
    await until(() => actualZoom(100), 'restore zoom before using the page shortcut');
    key(page(), '-', ['control']);
    await until(() => inspect('document.querySelector("#page-zoom").matches(":not([hidden])[data-zoom-out]")'), 'zoom-out icon below 100%');
    await click('#page-zoom');
    await panels.waitForDialog('Page zoom');
    await zoomSheet().executeJavaScript('document.querySelector("#zoom-in").click()');
    await until(async () => !panels.view() && actualZoom(100) && await inspect('document.querySelector("#page-zoom").hidden'),
      'zoom step back to 100% hides the panel and icon');

    key(page(), 'D', ['control']);
    await until(() => activeTab().id !== original.id && activeTab().committed && !activeTab().loading &&
      activeTab().url === original.url, 'Ctrl+D duplicates the active page');
    const duplicate = activeTab().id;
    key(page(), 'PageUp', ['control', 'shift']);
    await until(() => inspect('document.querySelector(".tab:first-child").classList.contains("active")'),
      'Ctrl+Shift+Page Up moves the active tab left');
    key(page(), 'PageDown', ['control', 'shift']);
    await until(() => inspect('document.querySelector(".tab:last-child").classList.contains("active")'),
      'Ctrl+Shift+Page Down moves the active tab right');
    assert.equal(activeTab().id, duplicate);
    await click('.tab.active .tab-close');
    await until(() => activeTab().id === original.id, 'restore original tab');

    key(page(), 'U', ['control']);
    await until(() => activeTab().source && activeTab().committed && !activeTab().loading,
      'Ctrl+U opens a source tab');
    assert.equal(page().getURL(), 'view-source:' + original.url);
    assert.match(await page().executeJavaScript('document.body.innerText'), /<video id="video"/);
    assert.equal(await page().executeJavaScript('document.querySelector("#video") === null'), true);
    key(page(), '=', ['control']);
    await until(() => actualZoom(110), 'page zoom also works when viewing HTML source');
    key(page(), '0', ['control']);
    await until(() => actualZoom(100), 'reset zoom in HTML source');
    await click('.tab.active .tab-close');
    await until(() => activeTab().id === original.id, 'close source tab');

    const filename = path.join(app.getPath('userData'), 'Saved webpage.mhtml');
    const showSaveDialog = dialog.showSaveDialog;
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: filename });
    try {
      key(page(), 'S', ['control']);
      await until(async () => (await fs.readFile(filename, 'utf8').catch(() => '')).includes('Paper smoke page'),
        'Ctrl+S saves the webpage archive');
      await checkNotice(window, until, 'Webpage saved');
    } finally { dialog.showSaveDialog = showSaveDialog; }
    console.log('Browser shortcut checks verified cache bypass, Ctrl+wheel and the address-bar zoom controls, tab duplication and movement, inert page source, and MHTML saving.');
  }

  async function menuChecks() {
    const guest = page();
    const readyTools = () => {
      const tools = guest.devToolsWebContents;
      return guest.isDevToolsOpened() && tools?.getURL().startsWith('devtools://devtools/bundled/') &&
        tools.executeJavaScript(`(() => {
          const root = document.documentElement;
          return document.title === 'DevTools' && root.classList.contains('theme-with-dark-background') &&
            Number.parseFloat(root.style.getPropertyValue('--devtools-window-left')) > 0;
        })()`);
    };
    try {
      for (const type of ['keyDown', 'keyUp']) guest.sendInputEvent({ type, keyCode: 'I', modifiers: ['control', 'shift'] });
      await until(readyTools, 'Ctrl+Shift+I opens dark developer tools docked on the right');
    } finally { if (guest.isDevToolsOpened()) guest.closeDevTools(); }
    await until(() => !guest.isDevToolsOpened(), 'closed developer tools');

    guest.sendInputEvent({ type: 'keyDown', keyCode: 'F12' });
    guest.sendInputEvent({ type: 'keyUp', keyCode: 'F12' });
    await until(readyTools, 'F12 opens docked developer tools');
    const frontend = guest.devToolsWebContents;
    frontend.focus();
    frontend.sendInputEvent({ type: 'keyDown', keyCode: 'F12' });
    await until(() => !guest.isDevToolsOpened(), 'F12 closes developer tools from inside the tools');
    const buildMenu = Menu.buildFromTemplate;
    let websiteActions;
    Menu.buildFromTemplate = (items) => ({ popup: () => { websiteActions = items; } });
    try {
      for (const context of [{}, { isEditable: true }, { linkURL: site + '/next' }]) {
        guest.emit('context-menu', {}, { x: 55, y: 100, ...context });
        assert.ok(['Save webpage', 'Print', 'View page source', 'Hide an element', 'Inspect']
          .every((label) => websiteActions.some((item) => item.label === label)));
      }
      websiteActions.find(({ label }) => label === 'Inspect').click();
      await until(readyTools, 'Inspect opens dark developer tools docked on the right');
    } finally {
      Menu.buildFromTemplate = buildMenu;
      if (guest.isDevToolsOpened()) guest.closeDevTools();
    }
    await until(() => !guest.isDevToolsOpened(), 'closed inspector');

    await menu.open();
    const groups = await panels.view().webContents.executeJavaScript(`[...document.querySelector('#sheet-actions').children]
      .reduce((sections, item) => {
        if (item.tagName === 'HR') sections.push([]);
        else sections.at(-1).push(item.dataset.label);
        return sections;
      }, [[]])`);
    assert.deepEqual(groups.map((group) => group[0]), ['New tab', 'Home', 'Page', 'Settings', 'Exit']);
    assert.deepEqual(groups.at(-1), ['Exit']);
    assert.deepEqual(groups.at(-2).slice(-2), ['Report issue', 'About Paper']);
    const quit = app.quit;
    let requestedExit = false;
    app.quit = () => { requestedExit = true; };
    try {
      await menu.select('Exit');
      await until(() => requestedExit, 'Exit quits Paper');
    } finally { app.quit = quit; }
  }

  try {
    await until(() => tabCount(1), 'new tab');
    if (process.env.PAPER_REVIEW_TEST === '1') {
      await navigate(site + '/next');
      await until(() => activeTab().committed && activeTab().url.endsWith('/next') && !activeTab().loading, 'review fixture');
      return await reviewDownloads();
    }
    if (process.env.PAPER_SMOKE_DESKTOP === '1') {
      const { desktopChecks } = require('./desktop-smoke.cjs');
      await desktopChecks({ services, site, until, inspect });
      return;
    }
    assert.equal(await inspect('document.querySelector(".chrome").offsetHeight'), 76);
    assert.equal(await inspect('document.querySelector(".tab.active").getBoundingClientRect().x'), process.platform === 'darwin' ? 80 : 0);
    assert.equal(await inspect('document.querySelector(".tab.active").getBoundingClientRect().y'), 0);
    assert.equal(await inspect('getComputedStyle(document.querySelector(".tab.active")).borderTopWidth'), '0px');
    assert.equal(await inspect('getComputedStyle(document.querySelector(".toolbar")).borderBottomWidth'), '1px');
    const initialTab = activeTab().id;
    const originalSize = window.getContentSize();
    window.setContentSize(640, 460);
    await until(() => inspect('innerWidth === 640'), 'minimum window width');
    assert.ok(await inspect('document.querySelector("#address").clientWidth > 200'));
    for (let count = 2; count <= 6; count++) {
      await click('#new-tab');
      await until(() => tabCount(count), 'adding a visible tab');
    }
    assert.ok(await inspect(`(() => {
      const controls = navigator.windowControlsOverlay;
      const bar = document.querySelector('.tabbar');
      const right = controls?.visible ? controls.getTitlebarAreaRect().right :
        innerWidth - parseFloat(getComputedStyle(bar).paddingRight);
      const plus = document.querySelector('#new-tab').getBoundingClientRect();
      const gap = document.elementFromPoint(right - 20, plus.y + plus.height / 2);
      return right - plus.right >= 39.5 && gap === bar && getComputedStyle(bar, '::after').webkitAppRegion === 'drag';
    })()`));
    assert.ok(await inspect('document.querySelector(".tab.active").getBoundingClientRect().right <= ' +
      'document.querySelector("#tabs").getBoundingClientRect().right + 1'));
    const tabShortcut = async (keyCode, position, target = ui) => {
      const modifier = ['Left', 'Right'].includes(keyCode) ? 'alt' : 'control';
      for (const type of ['keyDown', 'keyUp']) target.sendInputEvent({ type, keyCode, modifiers: [modifier] });
      await until(() => inspect(`document.querySelector(".tab:nth-child(${position})").classList.contains("active")`),
        modifier + '+' + keyCode + ' selects the expected tab');
    };
    await tabShortcut('1', 1);
    if (process.platform !== 'darwin') {
      await inspect(`(() => { const field = document.querySelector('#address');
        field.focus(); field.value = 'one two'; field.setSelectionRange(7, 7); })()`);
      for (const type of ['keyDown', 'keyUp']) ui.sendInputEvent({ type, keyCode: 'Left', modifiers: ['control'] });
      await until(() => inspect('document.querySelector("#address").selectionStart === 4'), 'Ctrl+Left moves one word');
      assert.equal(activeTab().id, initialTab);
    }
    await tabShortcut('Left', 6);
    await tabShortcut('Right', 1);
    await tabShortcut('3', 3);
    await tabShortcut('9', 6);
    for (let count = 5; count >= 3; count--) {
      await click('.tab.active .tab-close');
      await until(() => tabCount(count), 'closing the selected tab');
    }
    window.setContentSize(...originalSize);
    await until(() => inspect('innerWidth > 1000'), 'restored window size for previews');
    await click('.tab:first-child .tab-select');
    await until(() => activeTab().id === initialTab, 'selecting the first tab');
    await inspect('document.fonts.ready.then(() => true)');
    await inspect('document.querySelector(".tab:last-child").dispatchEvent(' +
      'new MouseEvent("auxclick", { button: 1, bubbles: true }))');
    await until(() => tabCount(2), 'middle-click closing an inactive tab');
    await click('.tab:last-child .tab-close');
    await until(() => tabCount(1), 'closing a tab by its button');
    assert.equal(activeTab().id, initialTab);
    assert.equal(await inspect('getComputedStyle(document.querySelector("#home h1")).userSelect'), 'none');
    assert.equal(await inspect('getComputedStyle(document.querySelector("#home input")).userSelect'), 'text');
    assert.ok(await inspect(`['.tab-name', '.tab-favicon', '.tab-close .glyph', '#new-tab .glyph',
      '#reload .glyph', '#protection .glyph', '#blocked-count', '#menu .glyph'].every(selector =>
        getComputedStyle(document.querySelector(selector)).userSelect === 'none')`), 'tabs and toolbar controls exclude text selection');
    assert.equal(await inspect('getComputedStyle(document.querySelector("#address")).userSelect'), 'text');
    assert.equal(await inspect('document.querySelector("#home img").draggable'), false);
    ui.focus();
    const legacyZoom = services.settings.zoomLevels?.['paper://new-tab'];
    (services.settings.zoomLevels ||= {})['paper://new-tab'] = 1.5;
    services.publishAll();
    ctrlWheel(ui, 320, 280, 30);
    for (const type of ['keyDown', 'keyUp']) ui.sendInputEvent({ type, keyCode: '-', modifiers: ['control'] });
    await menu.open();
    for (const [key, label] of [['ArrowUp', 'Exit'], ['ArrowDown', 'New tab']]) {
      await menu.execute(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {
        key: '${key}', bubbles: true, cancelable: true }))`);
      assert.equal(await menu.execute('document.activeElement.dataset.label'), label);
    }
    await menu.select('Page');
    for (const label of ['Zoom in', 'Zoom out', 'Reset zoom']) assert.equal(await menu.enabled(label), false);
    await panels.escape();
    assert.equal(await inspect('getComputedStyle(document.querySelector("#home .hero")).zoom === "1" && document.querySelector("#page-zoom").hidden'), true);
    assert.equal(services.settings.zoomLevels['paper://new-tab'], 1.5, 'New Tab ignores old levels and zoom gestures');
    if (legacyZoom === undefined) delete services.settings.zoomLevels['paper://new-tab'];
    else services.settings.zoomLevels['paper://new-tab'] = legacyZoom;

    await openSettings();
    assert.equal(await settings.inspect('document.querySelector("#search-engine").value'), 'google');
    assert.equal(await inspect('document.querySelector("#address").value'), 'paper://settings/');
    const settingsContents = settings.page();
    window.show();
    window.focus();
    settingsContents.debugger.attach('1.3');
    try {
      await until(() => window.isFocused(), 'focused Settings zoom fixture');
      settingsContents.focus();
      const initialWidth = await settingsContents.executeJavaScript('window.innerWidth');
      await devToolsWheel(settingsContents, 300, 190, -30);
      await until(() => Math.round(settingsContents.getZoomFactor() * 100) === 110, 'Ctrl+wheel zooms Settings');
      await until(async () => Math.abs(await settingsContents.executeJavaScript('window.innerWidth') - initialWidth / 1.1) <= 1,
        'Settings layout reflects the 110% zoom');
      await until(() => inspect('document.querySelector("#page-zoom").title === "Page zoom (110%)"'), 'Settings zoom appears in the address bar');
      await devToolsWheel(settingsContents, 300, 190, 30);
      await until(async () => Math.round(settingsContents.getZoomFactor() * 100) === 100 && await inspect('document.querySelector("#page-zoom").hidden'),
        'Ctrl+wheel restores Settings zoom');
      await until(async () => await settingsContents.executeJavaScript('window.innerWidth') === initialWidth,
        'Settings layout returns to its original width');
    } finally {
      settingsContents.debugger.detach();
      window.hide();
    }
    await settings.checkFocus();
    if (process.env.PAPER_SMOKE_SETTINGS_PREVIEW === '1') {
      window.setTitle('Paper Settings preview');
      window.setAlwaysOnTop(true);
      window.show();
      window.moveTop();
      await wait(12_000);
      window.hide();
      window.setAlwaysOnTop(false);
    }
    await settings.inspect('const select = document.querySelector("#search-engine"); select.value = "duckduckgo"; ' +
      'select.dispatchEvent(new Event("change", { bubbles: true }));');
    await until(async () => {
      const saved = await fs.readFile(preference, 'utf8').catch(() => '{}');
      return JSON.parse(saved).searchEngine === 'duckduckgo';
    }, 'search engine preference saved');
    const customSearch = await settings.checkSearch(preference);
    await settings.click('#close-settings');
    await until(() => !settings.page(), 'leaving Settings');
    await navigate('paper://settings/bookmarks');
    await until(() => settings.visible('bookmarks'), 'deep-linked bookmarks');
    await settings.select('settings');
    assert.equal(await settings.inspect('document.querySelector("#search-engine").value'), 'duckduckgo');
    await click('#back');
    await until(() => settings.visible('bookmarks'), 'back to bookmarks');
    await click('#forward');
    await until(() => settings.visible('settings'), 'forward to General');
    const normalSize = window.getContentSize();
    window.setContentSize(640, 460);
    await until(() => settings.inspect('innerWidth === 640'), 'settings at the minimum window width');
    assert.equal(await settings.inspect(`(() => {
      const rail = document.querySelector('.settings-rail').getBoundingClientRect();
      const area = document.querySelector('#settings-content').getBoundingClientRect();
      return rail.left === 0 && rail.right === area.left && area.right === innerWidth && area.width > 400;
    })()`), true);
    window.setContentSize(...normalSize);
    await settings.click('#close-settings');

    await navigate('file:///C:/Windows/win.ini');
    await checkNotice(window, until, 'Enter an HTTP or HTTPS web address');
    assert.equal(activeTab().view, undefined);

    await navigate(site);
    await until(() => activeTab().title === 'Paper smoke page' && !activeTab().loading && activeTab().blocked >= 2,
      'real navigation and third-party blocking');
    await click('#new-tab');
    await until(() => tabCount(2), 'open a second tab to test shortcuts from website content');
    await tabShortcut('1', 1);
    await tabShortcut('Right', 2, page());
    await click('.tab.active .tab-close');
    await until(() => tabCount(1), 'remove shortcut test tab');
    assert.deepEqual(await inspect(`(() => {
      const [field, connection, reload] = ['.address', '#connection', '#reload']
        .map((selector) => document.querySelector(selector).getBoundingClientRect());
      return [connection.left - field.left, connection.top - field.top, field.bottom - connection.bottom,
        reload.width > 0 && reload.right < field.left];
    })()`), [3, 3, 3, true], 'matching site control insets and reload in the navigation group');
    const initialLoads = received.filter(({ url }) => url === '/').length;
    await click('#reload');
    await until(() => !activeTab().loading && received.filter(({ url }) => url === '/').length > initialLoads,
      'refresh from the navigation group');
    await until(() => inspect('document.querySelector(".tab.active img")?.naturalWidth === 32'), 'rendered tab favicon');
    assert.ok(received.some(({ url }) => url === '/site-icon.svg'));
    assert.ok(received.filter(({ url }) => url === '/site-icon.svg').every(({ cookie }) => cookie === undefined));
    assert.equal(activeTab().view.getBounds().y, 76);
    await until(() => page().executeJavaScript('getComputedStyle(document.querySelector("#ad-slot")).display === "none"'),
      'cosmetic blocking of an ad slot');
    window.show();
    window.focus();
    await until(() => window.isFocused(), 'focused video test window');
    await shortcutChecks();
    await menuChecks();
    page().focus();
    assert.equal(await page().executeJavaScript(`document.querySelector('#video').dispatchEvent(new MouseEvent('dblclick'));
      typeof window.fullscreenAttempt;`, true), 'object', 'the fixture received the double-click');
    await until(() => window.isFullScreen() && activeTab().fullscreen && activeTab().view.getBounds().y === 0,
      'video double-click fullscreen');
    page().sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    page().sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    await until(() => !window.isFullScreen() && activeTab().view.getBounds().y === 76, 'restored browser toolbar');
    window.hide();
    const livePage = activeTab().view;
    await menuItem('About Paper');
    await until(() => settings.visible('about'), 'About Paper opens paper://settings/about');
    const about = settings.page();
    await until(() => !panels.view(), 'About Paper menu fades out');
    assert.equal(await settings.inspect('document.querySelector("#paper-version").textContent'),
      `Version ${app.getVersion()} · Chromium ${process.versions.chrome} · Electron ${process.versions.electron}`);
    assert.equal(await settings.inspect('!document.querySelector("#paper-beta-note").hidden'), app.getVersion().includes('-beta.'));
    await settings.inspect(`const query = document.querySelector('#settings-query');
      query.value = 'search'; query.dispatchEvent(new Event('input'));`);
    await menuItem('About Paper');
    await until(() => settings.visible('about'), 'About Paper clears an existing Settings search');
    assert.equal(settings.page(), about, 'reuses the Settings tab');
    assert.equal(await tabCount(2), true);
    assert.equal(BrowserWindow.getAllWindows().length, 1);
    assert.equal(await livePage.webContents.session.protocol.isProtocolHandled('paper'), false);
    await openSettings();
    assert.equal(settings.page(), about);
    assert.equal(window.contentView.children.includes(livePage), false);
    assert.equal(await settings.page().session.protocol.isProtocolHandled('paper'), true);
    await settings.click('#close-settings');
    await until(() => window.contentView.children.includes(activeTab().view), 'restoring the page after Settings');
    assert.match((await connectionInfo()).detail, /HTTP.*unencrypted/);
    assert.equal(await inspect('document.querySelector("#reload").previousElementSibling.id'), 'forward');
    assert.equal(await inspect('!document.querySelector(".site-control-mark").hidden'), true);
    if (process.env.PAPER_SMOKE_SITE_PREVIEW === '1') {
      const wasVisible = window.isVisible();
      window.show();
      const theme = await inspect('document.documentElement.dataset.theme');
      for (const mode of ['blue', 'blue-dark']) {
        await inspect('document.documentElement.dataset.theme = ' + JSON.stringify(mode));
        await inspect('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
        const shot = await window.webContents.capturePage({ x: 0, y: 34, width: 470, height: 42 });
        await fs.writeFile(path.join(artifacts, 'site-controls-' + mode + '.png'), shot.toPNG());
      }
      await inspect('document.documentElement.dataset.theme = ' + JSON.stringify(theme));
      if (!wasVisible) window.hide();
    }
    const current = activeTab();
    const identity = site.replace('www.', 'accounts.');
    const popup = () => BrowserWindow.getAllWindows().find(child => child !== window);
    const pop = () => page().executeJavaScript(
      'window.open("/next", "test-popup", "popup=yes,width=450,height=350") !== null');
    assert.equal(await pop(), false, 'the default blocks unsolicited windows');
    window.show();
    window.focus();
    page().focus();
    await until(() => window.isFocused(), 'login page has focus');
    const signIn = async () => {
      const position = await page().executeJavaScript(`(() => {
        const button = document.createElement('button');
        button.textContent = 'Sign in';
        button.style.cssText = 'position:fixed;top:25px;left:30px;z-index:10';
        addEventListener('message', event => {
          if (event.origin === ${JSON.stringify(identity)} && event.source === window.signInPopup) {
            window.loginResult = event.data;
          }
        }, { once: true });
        button.onclick = () => {
          window.signInPopup = window.open(${JSON.stringify(identity + '/next')}, 'login', 'popup,width=450,height=350');
          window.popupAttempt = Boolean(window.signInPopup);
          button.remove();
        };
        window.popupAttempt = undefined;
        document.body.append(button);
        const rect = button.getBoundingClientRect();
        return { x: Math.round(rect.x + 6), y: Math.round(rect.y + 6) };
      })()`);
      for (const type of ['mouseDown', 'mouseUp']) {
        page().sendInputEvent({ type, ...position, button: 'left', clickCount: 1 });
      }
      await until(() => page().executeJavaScript('window.popupAttempt !== undefined'), 'login button received the click');
    };
    await signIn();
    await until(() => popup()?.isVisible() && popup().webContents.getURL() === identity + '/next', 'login opens a separate window');
    const login = popup();
    assert.equal(login.webContents.session, page().session);
    assert.equal(await tabCount(1), true);
    await until(() => login.getTitle().includes(identity), 'native title shows the login origin');
    assert.equal(await login.webContents.executeJavaScript(
      '!!opener && typeof paper === "undefined" && typeof require === "undefined" && typeof process === "undefined"'), true);
    assert.equal(await login.webContents.executeJavaScript('window.open("/next", "_blank", "popup") === null'), true);
    await login.webContents.executeJavaScript('opener.postMessage("signed-in", ' + JSON.stringify(site) + ')');
    await until(() => page().executeJavaScript('window.loginResult === "signed-in"'), 'cross-origin popup callback');
    await login.webContents.executeJavaScript('setTimeout(() => window.close(), 0); undefined');
    await until(() => login.isDestroyed(), 'the login window closes itself');
    assert.equal(activeTab(), current);
    window.hide();
    await click('#connection');
    await panels.waitForDialog('Site information');
    await panels.respond('Site settings');
    await until(async () => await settings.visible('site') && await inspect('document.querySelector("#address").value === ' +
      JSON.stringify('paper://settings/site/' + encodeURIComponent(site))), 'the site dropdown links to that site’s settings');
    assert.equal(await settings.inspect('document.getElementById("site-origin").textContent'), site);
    if (process.env.PAPER_SMOKE_SITE_PREVIEW === '1') {
      const wasVisible = window.isVisible();
      window.show();
      const shot = await settings.page().capturePage();
      await fs.writeFile(path.join(artifacts, 'site-settings.png'), shot.toPNG());
      if (!wasVisible) window.hide();
    }
    const changeSite = (id, value) => settings.inspect(`(() => {
      const control = document.querySelector('[data-permission="${id}"]');
      control.value = ${JSON.stringify(value)};
      control.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    assert.equal(await settings.inspect('document.querySelector("[data-permission=camera] option[value=allow]") === null'), true);
    assert.equal(await settings.inspect('document.querySelector("[data-permission=camera] option[value=default]").textContent'), 'Default (Block)');
    assert.equal(await settings.inspect('document.querySelector("[data-permission=popups] option[value=default]").textContent'),
      'Default (After interaction)');
    await changeSite('popups', 'block');
    await until(() => services.settings.permissions?.[site]?.popups === false, 'explicit popup block');
    await settings.click('#close-settings');
    await until(() => activeTab() === current, 'site settings returns to the original tab');
    window.show();
    window.focus();
    page().focus();
    await until(() => window.isFocused(), 'focused site with popups blocked');
    await signIn();
    assert.equal(await page().executeJavaScript('window.popupAttempt'), false, 'explicit block overrides the click');
    assert.equal(popup(), undefined);
    window.hide();
    await click('#connection');
    await panels.waitForDialog('Site information');
    await panels.respond('Site settings');
    await until(() => settings.visible('site'), 'reopened popup settings');
    await changeSite('popups', 'allow');
    await changeSite('cookies', 'block');
    await until(() => services.settings.permissions?.[site]?.popups === true &&
      services.settings.permissions?.[site]?.cookies === false, 'site overrides save by origin');
    await settings.click('#close-settings');
    await until(() => activeTab() === current, 'site settings returns to the original tab');
    assert.equal(await pop(), true, 'explicit allow supports scripted popups');
    await until(() => popup()?.isVisible() && popup().webContents.getURL() === site + '/next', 'allowed popup is visible');
    popup().close();
    await until(() => !popup(), 'closing the popup returns to the original tab');
    assert.equal(activeTab(), current);
    assert.equal(await tabCount(1), true);
    await click('#connection');
    await panels.waitForDialog('Site information');
    await panels.respond('Site settings');
    await until(() => settings.visible('site'), 'reopened the site settings');
    await settings.click('#site-reset');
    await until(() => !services.settings.permissions?.[site], 'site permission reset clears overrides');
    await settings.click('#close-settings');
    await until(() => activeTab() === current, 'returned to the site after reset');
    assert.equal(received.filter(({ url }) => url.endsWith('.js')).length, 0);
    assert.ok(received.some(({ gpc }) => gpc === '1'));
    assert.equal(await page().executeJavaScript('[typeof window.paper, typeof require, typeof process].join(",")'),
      'undefined,undefined,undefined');
    assert.equal(await page().executeJavaScript('Notification.permission'), 'denied');
    await until(() => inspect('document.querySelector("#blocked-count").textContent === "2"'), 'block count');

    const blockedBeforePause = services.blockedRequests.total;
    assert.ok(blockedBeforePause >= 2);
    await click('#protection');
    await panels.waitForDialog('Paper protection');
    const shield = panels.view().webContents;
    const switchState = () => shield.executeJavaScript('document.querySelector("[role=switch]").getAttribute("aria-checked")');
    const toggleShield = () => shield.executeJavaScript('document.querySelector("[role=switch]").click()');
    assert.equal(await switchState(), 'true');
    assert.match(await shield.executeJavaScript('document.querySelector("#protection-summary").textContent'), /2 requests blocked/);
    await toggleShield();
    await until(async () => await switchState() === 'false', 'shield switch shows protection paused');
    await until(() => !activeTab().loading && received.filter(({ url }) => url.endsWith('.js')).length === 2,
      'site exception allowing both requests');
    assert.ok(siteExceptions.has('paper.test'));
    assert.equal(activeTab().blocked, 0);
    assert.equal(services.blockedRequests.total, blockedBeforePause, 'allowed requests do not increase the total');
    assert.notEqual(await page().executeJavaScript('getComputedStyle(document.querySelector("#ad-slot")).display'), 'none');
    assert.deepEqual(JSON.parse(await fs.readFile(preference, 'utf8')), {
      searchEngine: 'duckduckgo', customSearch, siteExceptions: ['paper.test'], zoomLevels: {},
    });
    await toggleShield();
    await until(async () => await switchState() === 'true', 'shield switch shows protection resumed');
    await until(() => !activeTab().loading && activeTab().blocked >= 2, 'site exception being removed');
    await until(() => shield.executeJavaScript('document.querySelector("#protection-summary").textContent.includes("2 requests")'),
      'the open shield updates its blocked request count');
    await panels.escape();
    assert.ok(services.blockedRequests.total >= blockedBeforePause + 2);

    await click('#new-tab');
    await until(() => tabCount(2) && inspect('!document.querySelector("#start-blocked").hidden'), 'start-page blocked total is visible');
    assert.equal(await inspect('document.querySelector("#start-blocked-total").textContent'),
      new Intl.NumberFormat().format(services.blockedRequests.total));
    await openSettings('appearance');
    const statsToggle = '[data-setting="showBlockedRequests"]';
    assert.equal(await settings.inspect('document.querySelector(' + JSON.stringify(statsToggle) + ').checked'), true);
    await settings.click(statsToggle);
    await until(async () => JSON.parse(await fs.readFile(preference, 'utf8')).showBlockedRequests === false,
      'start-page counter preference saved');
    await settings.click('#close-settings');
    await until(() => inspect('!document.querySelector("#home").hidden && document.querySelector("#start-blocked").hidden'),
      'start-page counter is hidden');

    const totalBeforePrivate = services.blockedRequests.total;
    const privateFixture = await services.open({ hidden: true, privateMode: true, tabs: [site] });
    try {
      await until(() => !privateFixture.activeTab().loading && privateFixture.activeTab().blocked >= 2, 'private shield counts its current page');
      assert.equal(services.blockedRequests.total, totalBeforePrivate, 'private blocks do not affect the regular total');
      privateFixture.perform('new');
      await until(() => privateFixture.window.webContents.executeJavaScript(
        '!document.querySelector("#home").hidden && document.querySelector("#start-blocked").hidden'),
      'private start page excludes regular statistics');
    } finally { privateFixture.window.close(); }

    const background = await services.open({ hidden: true, tabs: [site] });
    try {
      await until(() => !background.activeTab().loading && services.blockedRequests.total >= totalBeforePrivate + 2,
        'blocking still counts while the start-page widget is hidden');
    } finally { background.window.close(); }
    const statisticsFile = path.join(app.getPath('userData'), 'blocked-requests.json');
    await wait(1100);
    await until(async () => JSON.parse(await fs.readFile(statisticsFile, 'utf8').catch(() => 'null')) === services.blockedRequests.total,
      'only the integer blocked-request total is saved to disk');
    await openSettings('appearance');
    await settings.click(statsToggle);
    await settings.click('#close-settings');
    await until(() => inspect('!document.querySelector("#start-blocked").hidden'), 're-enabled start-page total');

    await openSettings('privacy');
    const beforeRefresh = services.protection.refresh;
    let finishRefresh;
    services.protection.refresh = () => new Promise((resolve) => { finishRefresh = resolve; });
    const refreshButton = '[data-action="filter-update"]';
    try {
      await settings.click(refreshButton);
      await until(() => settings.inspect('document.querySelector(\'[data-action="filter-update"]\').getAttribute("aria-busy") === "true"'),
        'filter refresh marks the pending action busy');
      assert.deepEqual(await settings.inspect(`['filter-update', 'filter-import'].map(action =>
        getComputedStyle(document.querySelector('[data-action="' + action + '"]')).cursor)`), ['progress', 'not-allowed']);
      finishRefresh();
      await until(() => settings.inspect('!document.querySelector(\'[data-action="filter-update"]\').disabled'),
        'filter buttons return to an actionable state');
    } finally {
      finishRefresh?.();
      services.protection.refresh = beforeRefresh;
    }
    await settings.click('#close-settings');
    await click('.tab.active .tab-close');
    await until(() => tabCount(1) && activeTab().url === site + '/', 'restored original browsing tab');
    console.log('Protection switch, local counter, display preference, private exclusion, and busy cursors verified.');

    await page().executeJavaScript('document.querySelector("#next").click()', true);
    await until(() => activeTab().url.endsWith('/next') && activeTab().title === 'Paper second page',
      'redirect and second page');
    await until(() => inspect('!document.querySelector("#back").disabled'), 'back button');
    await click('#back');
    await until(() => activeTab().url === site + '/' && !activeTab().loading, 'back navigation');
    await click('#forward');
    await until(() => activeTab().url === site + '/next' && !activeTab().loading, 'forward navigation');

    const downloadPath = path.join(await fs.mkdtemp(path.join(artifacts, 'transfer-')), 'download-test.txt');
    assert.ok(await inspect('document.querySelector("#download-menu").hidden'));
    const done = new Promise(resolve => {
      page().session.once('will-download', (_event, item) => {
        item.setSavePath(downloadPath);
        item.once('done', (_event, state) => resolve(state));
      });
    });
    await page().executeJavaScript('document.querySelector("#download").click()', true);
    await until(() => inspect('document.querySelector("#download-menu.receiving")?.title.includes("50%")'), 'toolbar download progress')
      .catch(async error => {
        console.error(services.downloadSessions.get(page().session).summary(), await inspect('document.querySelector("#download-menu").title'));
        throw error;
      });
    await openToolbarButton(window, until, click, '#download-menu');
    await panels.waitForDialog('Recent downloads');
    const transferPage = panels.view().webContents;
    await until(() => transferPage.executeJavaScript('document.querySelector("#recent-transfers progress")?.position === .5'), 'popover progress');
    const wasVisible = window.isVisible();
    if (process.env.PAPER_DOWNLOAD_PREVIEW) {
      window.show();
      const [width] = window.getContentSize();
      await wait(400);
      await fs.writeFile(path.join(artifacts, 'transfer.png'), (await window.webContents.capturePage({
        x: width - 456, y: 32, width: 456, height: 44 })).toPNG());
      await fs.writeFile(path.join(artifacts, 'recent.png'), (await transferPage.capturePage({
        x: width - 456, y: 0, width: 456, height: 235 })).toPNG());
    }
    finishDownload();
    const outcome = await Promise.race([done, wait(5000, 'timeout', { ref: false })]);
    assert.equal(outcome, 'completed');
    assert.equal((await fs.readFile(downloadPath, 'utf8')).trim(), 'Paper download');
    await until(() => transferPage.executeJavaScript('document.querySelector("#recent-transfers [data-command=open]")?.title === "download-test.txt"'),
      'session download becomes clickable').catch(async error => {
      console.error(services.downloadSessions.get(page().session).list(true),
        Boolean(panels.view()), await transferPage.executeJavaScript('document.querySelector("#recent-transfers").innerText'));
      throw error;
    });
    const { shell } = require('electron');
    const openPath = shell.openPath;
    let openedFile;
    try {
      shell.openPath = async file => { openedFile = file; return ''; };
      await transferPage.executeJavaScript('document.querySelector("#recent-transfers [data-command=open]").click()');
      await until(() => openedFile === downloadPath && !panels.view(), 'open session download with default application');
    } finally { shell.openPath = openPath; }
    if (process.env.PAPER_DOWNLOAD_PREVIEW && !wasVisible) window.hide();
    await reviewDownloads();

    await page().executeJavaScript('document.querySelector("#tab").click()', true);
    await until(() => tabCount(2), 'link opening in a new tab');
    await until(() => activeTab().url === site + '/next' && !activeTab().loading, 'new tab content');

    if (process.env.PAPER_SMOKE_VIDEO_FIXTURE === '1') {
      const { runVideoFilterChecks } = require('./video-smoke.cjs');
      await runVideoFilterChecks({ activeTab, until, navigate, click, tabCount, toggleSite });
    }

    if (process.env.PAPER_SMOKE_YOUTUBE_URL) {
      const { runLiveYouTubeCheck } = require('./video-smoke.cjs');
      await runLiveYouTubeCheck({ window, activeTab, until, navigate, click, tabCount });
    }

    if (process.env.PAPER_SMOKE_PASSWORDS === '1') {
      const { runPasswordChecks } = require('./password-smoke.cjs');
      await runPasswordChecks({ window, activeTab, until, click, navigate, inspect, openSettings, services });
    }

    if (process.env.PAPER_SMOKE_HTTPS_URL) {
      const url = new URL(process.env.PAPER_SMOKE_HTTPS_URL);
      assert.equal(url.protocol, 'https:');
      await click('#new-tab');
      await until(() => tabCount(3), 'fresh HTTPS tab');
      await navigate(url.href);
      await until(() => activeTab().committed && !activeTab().loading &&
        new URL(activeTab().url).origin === url.origin, 'trusted HTTPS page');
      const details = await connectionInfo();
      assert.equal(details.message, url.host);
      assert.ok(details.rows['Issued by']);
      assert.match(details.rows['Valid until'], /^\d{4}-\d{2}-\d{2}/);
      assert.match(details.rows.Protocol, /^(?:TLS|QUIC)/);
      if (process.env.PAPER_SMOKE_EXPECT_FAVICON === '1') {
        await until(() => inspect('document.querySelector(".tab.active img")?.naturalWidth === 32'), 'live website favicon');
      }
      console.log('Certificate details verified on ' + url.host + '.');
      await click('.tab.active .tab-close');
      await until(() => tabCount(2), 'closing the HTTPS tab');
    }

    const { runLibraryChecks } = require('./library-smoke.cjs');
    const { expandedChecks } = require('./expanded-smoke.cjs');
    await expandedChecks({ services, window, activeTab, inspect, site, until, click, tabCount });
    assert.equal((await fs.readFile(downloadPath, 'utf8')).trim(), 'Paper download');
    await fs.unlink(downloadPath);
    await fs.rmdir(path.dirname(downloadPath));
    const { checkTabHover } = require('./tab-hover-smoke.cjs');
    await checkTabHover({ services, site, until, artifacts });
    if (process.env.PAPER_SMOKE_TAB_MOTION === '1') {
      const { runTabMotionChecks } = require('./tab-motion-smoke.cjs');
      await runTabMotionChecks({ services, site, until });
    }
    await runLibraryChecks({ window, activeTab, site, until, click, inspect, artifacts, services });
    const { runThemeChecks } = require('./theme-smoke.cjs');
    await runThemeChecks({ window, services, inspect, click, openSettings, menuItem, until, tabCount, preference, artifacts, settings, site });
    if (process.env.PAPER_SMOKE_WEB_STORE_ID) {
      const { runWebStoreChecks } = require('./web-store-smoke.cjs');
      await runWebStoreChecks({ services, until, id: process.env.PAPER_SMOKE_WEB_STORE_ID });
    }

    await click('.tab.active .tab-close');
    await until(() => tabCount(1), 'closing the second-to-last tab');
    const windowClosed = once(window, 'closed').then(() => true);
    void click('.tab.active .tab-close').catch(() => {});
    assert.equal(await Promise.race([windowClosed, wait(5000, false, { ref: false })]), true);

    console.log('Paper smoke checks passed: tabs including last-tab exit, settings, search preference, HTTP status, both themes, browsing, downloads and ad and tracker blocking.');
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

module.exports = { runSmokeTest };
