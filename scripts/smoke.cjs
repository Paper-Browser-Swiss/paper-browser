const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { setTimeout: wait } = require('node:timers/promises');
const { nativeTheme } = require('electron');

async function until(check, label) {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (await check()) return;
    await wait(50);
  }
  throw new Error('Timed out checking ' + label);
}

async function runSmokeTest({ window, activeTab, siteExceptions, toggleSite }) {
  const received = [];
  const ui = window.webContents;
  let port;
  const server = http.createServer((request, response) => {
    received.push({ host: request.headers.host, url: request.url, gpc: request.headers['sec-gpc'] });
    response.setHeader('Cache-Control', 'no-store');
    const nested = request.url === '/next';
    if (request.url.endsWith('.js')) {
      response.setHeader('Content-Type', 'text/javascript');
      response.end('document.body.dataset.thirdParty = "loaded";');
    } else if (request.url === '/download') {
      response.setHeader('Content-Type', 'application/octet-stream');
      response.setHeader('Content-Disposition', 'attachment; filename="paper-smoke.txt"');
      response.end('Paper download');
    } else if (request.url === '/redirect') {
      response.writeHead(302, { Location: '/next' });
      response.end();
    } else {
      response.setHeader('Content-Type', 'text/html');
      response.end('<!doctype html><title>' + (nested ? 'Paper second page' : 'Paper smoke page') +
        '</title><body><a id="next" href="/redirect">Next</a>' +
        '<a id="tab" target="_blank" href="/next">New tab</a>' +
        '<a id="download" href="/download">Download</a>' +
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
  const artifacts = path.resolve(__dirname, '..', '..', 'paper-verification');
  await fs.mkdir(artifacts, { recursive: true });

  try {
    await until(() => inspect('document.querySelectorAll(".tab").length === 1'), 'new tab');
    await inspect('document.fonts.ready.then(() => true)');
    const theme = nativeTheme.themeSource;
    for (const variant of ['light', 'dark']) {
      nativeTheme.themeSource = variant;
      await until(() => inspect('matchMedia("(prefers-color-scheme: dark)").matches === ' + (variant === 'dark')),
        variant + ' theme');
      await wait(180);
      const image = await ui.capturePage(undefined, { stayHidden: true });
      await fs.writeFile(path.join(artifacts, 'paper-' + variant + '.png'), image.toPNG());
    }
    nativeTheme.themeSource = theme;
    await click('#new-tab');
    await until(() => inspect('document.querySelectorAll(".tab").length === 2'), 'adding a tab');
    await click('.tab.active .tab-close');
    await until(() => inspect('document.querySelectorAll(".tab").length === 1'), 'closing a tab');

    await navigate('file:///C:/Windows/win.ini');
    await until(() => inspect('!document.querySelector("#address-notice").hidden'), 'rejecting a local-file URL');
    assert.equal(activeTab().view, undefined);

    await navigate(site);
    await until(() => activeTab().title === 'Paper smoke page' && !activeTab().loading && activeTab().blocked >= 2,
      'real navigation and third-party blocking');
    assert.equal(received.filter(({ url }) => url.endsWith('.js')).length, 0);
    assert.ok(received.some(({ gpc }) => gpc === '1'));
    assert.equal(await page().executeJavaScript('[typeof window.paper, typeof require, typeof process].join(",")'),
      'undefined,undefined,undefined');
    assert.equal(await page().executeJavaScript('Notification.permission'), 'denied');
    await until(() => inspect('document.querySelector("#blocked-count").textContent === "2"'), 'block count');

    toggleSite(activeTab());
    await until(() => !activeTab().loading && received.filter(({ url }) => url.endsWith('.js')).length === 2,
      'site exception allowing both requests');
    assert.ok(siteExceptions.has('paper.test'));
    assert.equal(activeTab().blocked, 0);
    const preference = path.join(require('electron').app.getPath('userData'), 'settings.json');
    assert.deepEqual(JSON.parse(await fs.readFile(preference, 'utf8')).siteExceptions, ['paper.test']);
    toggleSite(activeTab());
    await until(() => !activeTab().loading && activeTab().blocked >= 2, 'site exception being removed');

    await page().executeJavaScript('document.querySelector("#next").click()', true);
    await until(() => activeTab().url.endsWith('/next') && activeTab().title === 'Paper second page',
      'redirect and second page');
    await until(() => inspect('!document.querySelector("#back").disabled'), 'back button');
    await click('#back');
    await until(() => activeTab().url === site + '/' && !activeTab().loading, 'back navigation');
    await click('#forward');
    await until(() => activeTab().url === site + '/next' && !activeTab().loading, 'forward navigation');

    const downloadPath = path.join(artifacts, 'download-test.txt');
    const done = new Promise((resolve, reject) => {
      page().session.once('will-download', (_event, item) => {
        item.setSavePath(downloadPath);
        item.once('done', (_event, state) => state === 'completed' ? resolve() : reject(Error(state)));
      });
    });
    await page().executeJavaScript('document.querySelector("#download").click()', true);
    const outcome = await Promise.race([done.then(() => 'completed'), wait(5000, 'timeout', { ref: false })]);
    assert.equal(outcome, 'completed');
    assert.equal(await fs.readFile(downloadPath, 'utf8'), 'Paper download');

    await page().executeJavaScript('document.querySelector("#tab").click()', true);
    await until(() => inspect('document.querySelectorAll(".tab").length === 2'), 'link opening in a new tab');
    await until(() => activeTab().url === site + '/next' && !activeTab().loading, 'new tab content');

    console.log('Paper smoke checks passed: tabs, both themes, HTTP navigation, redirects, back/forward, download, sandbox boundary, permissions, filter count, GPC and persistent site exception.');
  } catch (error) {
    if (activeTab().view) console.error(page().navigationHistory.getAllEntries(), page().navigationHistory.canGoBack());
    throw error;
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

module.exports = { runSmokeTest };
