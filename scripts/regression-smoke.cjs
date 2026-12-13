// Run one isolated browser regression with PAPER_CHECK=<number> and --paper-smoke-test.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { setTimeout: wait } = require('node:timers/promises');
const { dialogChecks } = require('./dialog-smoke.cjs');
const checks = {};

async function until(test, name = 'browser state') {
  for (let i = 0; i < 150; i++) {
    if (await test()) return;
    await wait(40);
  }
  throw new Error('Timeout waiting for ' + name);
}

function silentAudio(seconds) {
  const wav = Buffer.alloc(44 + 16000 * seconds);
  wav.write('RIFF');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  return wav;
}

async function checkRegression({ services: s, window: win, activeTab: tab }) {
  const b = s.allWindows()[0], act = b.perform, ui = win.webContents, lib = s.library;
  const { app } = require('electron');
  const profile = app.getPath('userData');
  assert.ok(!app.isPackaged && profile.includes('paper-smoke-') && lib.file.startsWith(profile));
  const server = http.createServer((req, res) => {
    if (req.url === '/submit') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => res.end(req.method === 'POST' && body === 'sample=ok' ? '<title>Received</title>OK' : 'failed'));
      return;
    }
    if (req.url === '/loading-icon') {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      return res.end(fs.readFileSync(path.join(__dirname, '../src/ui/logo.png')));
    }
    if (req.url === '/loading-tab') {
      res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
      return res.end('<!doctype html><title>Loading test</title><link rel="icon" href="/loading-icon"><img src="/slow">');
    }
    if (req.url.includes('favicon')) { res.writeHead(404); return res.end(); }
    if (req.url === '/204') { res.writeHead(204); return res.end(); }
    if (req.url === '/clip.wav') {
      const bytes = silentAudio(50);
      const offset = Number(/^bytes=(\d+)-/.exec(req.headers.range)?.[1] || 0);
      res.writeHead(req.headers.range ? 206 : 200, { 'Content-Type': 'audio/wav', 'Accept-Ranges': 'bytes',
        'Content-Length': bytes.length - offset, 'Content-Range': 'bytes ' + offset + '-' + (bytes.length - 1) + '/' + bytes.length });
      return res.end(bytes.subarray(offset));
    }
    if (req.url === '/player' || req.url === '/embed') {
      res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
      return res.end(`<!doctype html><title>Media</title><body>
        <div id="panel" style="overflow:auto;height:50px"><div style="height:1600px"></div></div>
        ${req.url === '/player' ? '<iframe src="/embed"></iframe>' : ''}
        <script>setTimeout(() => {
          const player = document.createElement(location.pathname === '/player' ? 'video' : 'audio');
          player.id = 'clip'; player.src = '/clip.wav'; player.preload = 'auto';
          document.body.append(player);
        }, 350)</script></body>`);
    }
    if (req.url === '/file') {
      res.writeHead(200, { 'Content-Disposition': 'attachment; filename="demo.txt"', 'Content-Type': 'application/octet-stream' });
      return res.end('example');
    }
    if (req.url === '/slow') return setTimeout(() => res.end('slow'), 2000).unref();
    const label = new URL(req.url, 'http://www.paper.test').pathname.slice(1).replace(/[^a-z0-9-]/gi, '');
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    res.end('<!doctype html><title>Page ' + label + '</title><body><textarea id="draft"></textarea>' +
      '<a id="link" href="/next">next</a><div style="height:4000px">test</div></body>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const site = 'http://www.paper.test:' + server.address().port;
  const park = w => {
    w.setSkipTaskbar(true);
    w.setBounds({ x: -4400, y: -4600, width: 1050, height: 760 });
    w.showInactive();
  };
  park(win);
  const open = async options => {
    const next = await s.open({ hidden: true, ...options });
    park(next.window);
    return next;
  };
  const ux = code => ui.executeJavaScript(code);
  const page = () => tab().view.webContents;
  const js = code => page().executeJavaScript(code, true);
  const address = () => ux('document.getElementById("address").value');
  const nav = async (url, w = b) => {
    w.perform('navigate', url);
    await until(() => w.activeTab()?.committed && !w.activeTab().loading &&
      w.activeTab().view.webContents.getURL() === url, 'page load');
    await wait(70);
  };
  const settingsPage = (w = b) => w.window.contentView.children.find(v =>
    v.webContents?.getURL().startsWith('paper://settings'))?.webContents;
  const settings = async (section, w = b) => {
    w.perform('settings');
    if (section !== 'settings') w.perform('settings-section', section);
    await until(() => settingsPage(w)?.executeJavaScript(
      'document.readyState==="complete" && document.getElementById(' + JSON.stringify(section) + ')?.hidden===false'
    ).catch(() => false), section);
    const renderer = settingsPage(w);
    return code => renderer.executeJavaScript(code);
  };
  const key = (wc, keyCode, modifiers = []) => {
    for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode, modifiers });
  };
  const input = (execute, id, value) => execute('(() => {const field = document.getElementById(' +
    JSON.stringify(id) + '); field.focus();field.value=' + JSON.stringify(value) +
    ';field.dispatchEvent(new InputEvent("input",{bubbles:true,inputType:"insertFromPaste"}))})()');
  const click = (execute, selector) => execute('document.querySelector(' + JSON.stringify(selector) + ').click()');
  const dialogs = dialogChecks(win, until);
  try {
    const id = process.env.PAPER_CHECK;
    await checks[id]({ s, b, act, tab, win, ui, ux, page, js, address, nav, settings, site, lib, profile, dialogs,
      open, key, input, click, settingsPage });
    console.log('Passed browser regression ' + id);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

let exitTypes;
function prepare({ state, requestedLinks, exitDataTypes }) {
  exitTypes = exitDataTypes;
  if (process.env.PAPER_CHECK === '11') {
    const tabs = Array.from({ length: 105 }, (_, i) => 'https://example.test/' + i);
    tabs[104] = 'paper://settings/history';
    state.write([{ tabs, activeIndex: 104 }]);
  }
  if (process.env.PAPER_CHECK === '1') {
    state.write([{ tabs: ['paper://settings/appearance', ''], activeIndex: 1 }, { tabs: ['paper://settings/about'] }]);
    requestedLinks.push('http://www.paper.test:1/from-mail');
  }
}

module.exports = { checkRegression, prepare };

checks[1] = async ({ s, b, settings }) => {
  assert.equal(s.allWindows().length, 2);
  assert.deepEqual(b.snapshot(), { tabs: ['paper://settings/appearance', '', 'http://www.paper.test:1/from-mail'], activeIndex: 2 });
  assert.equal(s.allWindows()[1].snapshot().tabs[0], 'paper://settings/about');
};

checks[2] = async ({ b, act, tab, win, page, js, nav, site, dialogs, key }) => {
  act('new');
  await nav(site + '/edit');
  win.show();
  win.focus();
  await js('document.getElementById("draft").focus(); window.onbeforeunload = e => {e.preventDefault();e.returnValue=true}; true');
  await page().insertText('draft');
  await until(() => tab().edited);
  key(page(), 'W', ['control']);
  await dialogs.waitForDialog('Leave this page?');
  await dialogs.respond('Stay');
  assert.equal(await js('document.getElementById("draft").value'), 'draft');
  act('close');
  await dialogs.waitForDialog('Leave this page?');
  await dialogs.respond('Leave');
  await until(() => b.snapshot().tabs.length === 1);
};

checks[3] = async ({ b, tab, page, js, address, nav, site, profile }) => {
  await nav(site + '/start');
  const saved = path.join(profile, 'download-test.txt');
  b.browsing.once('will-download', (_, item) => item.setSavePath(saved));
  await js('location.href="/file"');
  await until(() => fs.existsSync(saved));
  await until(async () => tab().committed && await address() === page().getURL());
  assert.equal(tab().title, 'Page start');
  await js('location.href="/204"');
  await wait(220);
  assert.equal(await address(), site + '/start');
  assert.equal(tab().committed, true);
};

checks[4] = async ({ act, tab, page, js, address, nav, site }) => {
  await nav(site + '/one');
  act('navigate', site + '/slow');
  await until(() => tab().loading);
  act('reload');
  await until(async () => tab().committed && await address() === site + '/one');
  await js('window.onbeforeunload = e => {e.preventDefault(); e.returnValue = true};true');
  act('navigate', site + '/two');
  await wait(300);
  assert.equal(await address(), page().getURL());
  assert.equal(await address(), site + '/one');
  await js('window.onbeforeunload = null');
};

checks[5] = async ({ b, act, nav, settings, site, lib, dialogs, open }) => {
  await nav(site + '/first');
  const other = await open();
  await nav(site + '/second', other);
  other.perform('new');
  other.perform('close');
  const priv = await open({ privateMode: true });
  await nav(site + '/private', priv);
  await settings('privacy');
  act('clear-data');
  await dialogs.waitForDialog('Clear browsing data');
  await dialogs.respond('Clear data');
  await until(() => !lib.pages.length);
  await wait(200);
  for (const w of [b, other]) {
    w.perform('reopen');
    assert.deepEqual(w.snapshot().tabs, ['']);
  }
  assert.equal(priv.activeTab().url, site + '/private');
};

checks[6] = async ({ s, act, nav, settings, site, profile }) => {
  await nav(site + '/test?sample=only');
  const file = path.join(profile, 'session.json');
  s.saveSession();
  assert.ok(fs.existsSync(file));
  await settings('settings');
  act('setting', { name: 'restoreSession', value: false });
  await wait(400);
  assert.ok(!fs.existsSync(file));
  act('setting', { name: 'restoreSession', value: true });
  assert.ok(fs.existsSync(file));
  act('setting', { name: 'clearOnExit', value: true });
  act('setting', { name: 'clearExitHistory', value: true });
  s.saveSession();
  assert.ok(!fs.existsSync(file));
};

checks[7] = async ({ b, js, nav, site }) => {
  await nav(site.replace('www.paper.test', '127.0.0.1') + '/test');
  await js('(async()=>{const dir=await navigator.storage.getDirectory();await dir.getFileHandle("sample",{create:true});return true})()');
  const exists = () => js('navigator.storage.getDirectory().then(d=>d.getFileHandle("sample")).then(()=>true,()=>false)');
  assert.equal(await exists(), true);
  assert.deepEqual(exitTypes({ clearExitCookies: false }), ['cache']);
  await b.browsing.clearData({ dataTypes: exitTypes({}) });
  assert.equal(await exists(), false);
};

checks[8] = async ({ b, settings, open, input }) => {
  for (const w of [b, await open({ privateMode: true })]) {
    const execute = code => w.window.webContents.executeJavaScript(code);
    await input(execute, 'search', 'private draft');
    await settings(w.privateMode ? 'settings' : 'privacy', w);
    w.perform('clear-data');
    const sheet = dialogChecks(w.window, until);
    await sheet.waitForDialog('Clear browsing data');
    await sheet.respond('Clear data');
    await until(() => execute('!document.getElementById("home").hidden && !document.getElementById("search").value'));
  }
};

checks[9] = async ({ s, settings, profile, open, click }) => {
  await s.autofill.save({ name: 'Sample', 'cc-number': '4111111111111111', 'cc-exp-month': '11', 'cc-exp-year': '2030' });
  const first = await settings('autofill');
  const second = await settings('autofill', await open());
  const length = 'document.querySelector("[name=cc-number]").value.length';
  await until(async () => await second(length) === 16);
  await click(first, '#clear-profile');
  await until(async () => await second(length) === 0);
  assert.deepEqual(await s.autofill.read(), {});
};

checks[10] = async ({ site, lib }) => {
  const { Library } = require('../src/library.cjs');
  const raw = 'https://example.test/' + 'é'.repeat(3000);
  assert.equal(lib.saveBookmark({ url: site }), '');
  assert.ok(lib.saveBookmark({ url: raw }));
  lib.importBookmarks([{ url: raw }]);
  const old = JSON.parse(fs.readFileSync(lib.file));
  old.favorites.push({ id: 'old', title: 'Long link', url: new URL(raw).href });
  fs.writeFileSync(lib.file, JSON.stringify(old));
  const recovered = new Library(lib.file);
  assert.equal(recovered.bookmarks.length, 2);
  assert.equal(recovered.saveBookmark({ url: site + '/new' }), '');
  assert.equal(new Library(lib.file).bookmarks.length, 3);
};

checks[11] = async ({ s, b, settings }) => {
  assert.equal(b.snapshot().tabs.length, 105);
  assert.equal(b.snapshot().activeIndex, 104);
  assert.equal(b.snapshot().tabs[104], 'paper://settings/history');
  assert.equal(s.guests.size, 0);
};

checks[12] = async ({ nav, settings, site, lib, dialogs, click }) => {
  await nav(site + '/one');
  const history = await settings('history');
  assert.equal(lib.history.length, 0);
  assert.equal(await history('document.getElementById("clear-history").disabled'), false);
  await click(history, '#clear-history');
  await dialogs.waitForDialog('Clear search history');
  await dialogs.respond('Clear history');
  await until(() => history('document.getElementById("clear-history").disabled'));
  assert.equal(lib.pages.length, 0);
};

checks[13] = async ({ tab, ux, page, js, address, nav, site, input, click }) => {
  await nav(site + '/initial');
  await input(ux, 'address', 'unfinished');
  page().focus();
  await js('document.querySelector("#link").click()');
  await until(async () => page().getURL() === site + '/next' && await address() === site + '/next');
  assert.equal(tab().url, await address());
};

checks[14] = async ({ b, tab, page, js, nav, site, input, click }) => {
  await nav(site + '/form');
  await js(`document.body.innerHTML = '<form method="post" target="_blank" action="/submit">' +
    '<input name="sample" value="ok"><button>Send</button></form>';document.querySelector('button').click()`);
  await until(() => b.snapshot().tabs.length === 2 && tab().committed && tab().title === 'Received', 'native new-tab POST');
  assert.equal(page().getURL(), site + '/submit');
};

checks[15] = async ({ act, address, nav, settings, site, dialogs }) => {
  await nav(site + '/article?' + 'a'.repeat(2300));
  act('connection', 20);
  await dialogs.waitForDialog('Site information');
  await dialogs.respond('Site settings');
  await until(async () => await address() === 'paper://settings/site/' + encodeURIComponent(site), 'site settings');
};

checks[16] = async ({ settings, profile, click }) => {
  const picker = require('electron').dialog;
  const original = picker.showOpenDialog;
  const csv = path.join(profile, 'fixture.csv');
  fs.writeFileSync(csv, 'url,username,password\nhttps://login.example.test/,example,synthetic\n');
  picker.showOpenDialog = async () => ({ canceled: false, filePaths: [csv] });
  try {
    const se = await settings('passwords');
    await click(se, '[data-action=import-passwords]');
    await until(() => se('document.querySelectorAll("#password-list li").length === 1'), 'imported login');
  } finally {
    picker.showOpenDialog = original;
  }
};

checks[17] = async ({ s, settings, dialogs, open, click }) => {
  const other = await open();
  const first = await settings('passwords');
  const second = await settings('passwords', other);
  const rows = 'document.querySelectorAll("#password-list li").length';
  await s.vault.save('https://login.example.test', { username: 'example', password: 'synthetic' });
  await until(async () => (await first(rows)) === 1 && (await second(rows)) === 1);
  await click(first, '[data-login-action$=remove-password]');
  await dialogs.waitForDialog('Remove saved login');
  await dialogs.respond('Remove');
  await until(async () => (await first(rows)) === 0 && (await second(rows)) === 0);
  other.window.close();
};

checks[18] = async ({ s, b, act, js, address, nav, profile, dialogs, input }) => {
  const { testCertificate } = require('./password-smoke.cjs');
  const { X509Certificate } = require('node:crypto');
  const tls = await testCertificate();
  const fingerprint = new X509Certificate(tls.cert).fingerprint256;
  const https = require('node:https').createServer(tls, (req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end('<title>Details</title><p>Example</p>');
  });
  await new Promise(resolve => https.listen(0, '127.0.0.1', resolve));
  const home = 'https://login.paper.test:' + https.address().port;
  b.browsing.setCertificateVerifyProc(({ hostname, certificate }, decide) => {
    decide(hostname === 'login.paper.test' && new X509Certificate(certificate.data).fingerprint256 === fingerprint ? 0 : -3);
  });
  try {
    await nav(home + '/checkout');
    await s.autofill.save({ name: 'Example User', 'country-name': 'Switzerland',
      'cc-number': '4111111111111111', 'cc-exp-month': '2', 'cc-exp-year': '2030' });
    const body = '<form action="/finish" method="POST"><input autocomplete="given-name"><input autocomplete="family-name">' +
      '<select autocomplete="country"><option value="">Choose</option><option value="CH">Switzerland</option></select>' +
      '<select autocomplete="cc-exp-month"><option value="">month</option><option value="02">Feb</option></select>' +
      '<select autocomplete="cc-exp-year"><option value="">year</option><option value="30">2030</option></select>' +
      '<input autocomplete="cc-exp"><input type="month" autocomplete="cc-exp"><input hidden autocomplete="name"></form>';
    await js('document.body.innerHTML=' + JSON.stringify(body) + ';document.querySelector("input").focus()');
    act('fill-profile');
    await dialogs.waitForDialog('Fill saved details');
    await dialogs.respond('Fill this form');
    await until(() => js('!!document.querySelector("input").value'));
    assert.deepEqual(await js('Array.from(document.forms[0].elements,e=>e.value)'),
      ['Example', 'User', 'CH', '02', '30', '02/30', '2030-02', '']);
  } finally {
    https.closeAllConnections();
    https.close();
    b.browsing.setCertificateVerifyProc(null);
  }
};

checks[19] = async ({ s, act, tab, settings }) => {
  await s.autofill.save({ name: 'Original', organization: 'Company' });
  const se = await settings('autofill');
  const id = tab().id;
  const name = 'document.querySelector("[name=name]").value';
  await until(async () => await se(name) === 'Original');
  await se(name + ' = "Draft"');
  act('new');
  await until(async () => await se(name) === '');
  await s.autofill.save({ organization: 'Changed' });
  act('select', id);
  await until(async () => await se(name) === 'Draft');
  assert.equal(await se('document.querySelector("[name=organization]").value'), 'Changed');
  assert.equal((await s.autofill.read()).name, 'Original');
};

checks[20] = async ({ act, settings, input }) => {
  const se = await settings('appearance');
  for (const section of ['history', 'history', 'downloads']) {
    await input(se, 'settings-query', 'theme');
    act(section);
    await until(() => se('!document.getElementById("' + section + '").hidden'));
    assert.equal(await se('document.getElementById("settings-query").value'), '');
  }
};

checks[21] = async ({ act, tab, win, ux, address, nav, site }) => {
  await nav(site + '/source');
  act('fullscreen');
  await until(() => win.isFullScreen() && tab().view.getBounds().y === 0);
  for (const [action, field] of [['find', 'find-text'], ['focus', 'address']]) {
    act(action);
    await until(async () => await ux('document.activeElement.id') === field, field);
    const bottom = await ux('document.activeElement.getBoundingClientRect().bottom');
    assert.ok(bottom > 0 && tab().view.getBounds().y >= bottom);
    if (action === 'find') act('find-close');
  }
  act('fullscreen');
};

checks[22] = async ({ b, tab, nav, site, open }) => {
  await nav(site + '/a');
  const other = await open();
  await nav(site + '/b', other);
  const paused = () => other.window.webContents.executeJavaScript('document.querySelector("#protection").classList.contains("paused")');
  assert.equal(await paused(), false);
  b.toggleSite(tab());
  await until(paused);
  await until(() => tab().committed && !tab().loading);
  b.toggleSite(tab());
  await until(async () => !await paused());
  other.window.close();
};

checks[23] = async ({ s, b, act, tab, page, nav, settings, site }) => {
  s.settings.memorySaver = true;
  await nav(site + '/first');
  await nav(site + '/second');
  const sleeping = tab();
  act('new');
  b.releaseInactiveTabs(Date.now() + 40 * 60_000);
  await until(() => sleeping.deferred);
  act('select', sleeping.id);
  await until(() => sleeping.committed && !sleeping.loading && sleeping.title === 'Page second', 'restored title');
  assert.equal(page().navigationHistory.canGoBack(), true);
};

checks[24] = async ({ s, b, act, tab, js, nav, settings, site }) => {
  s.settings.memorySaver = true;
  await nav(site + '/form');
  const old = tab();
  await js('document.body.innerHTML=\'<form method="POST" action="/posted"></form>\';document.forms[0].submit()');
  await until(() => old.hasSubmission && !old.loading);
  act('new');
  b.releaseInactiveTabs(Date.now() + 40 * 60_000);
  assert.ok(!old.suspending && old.view);
  act('select', old.id);
  await nav(site + '/next');
  act('new');
  b.releaseInactiveTabs(Date.now() + 40 * 60_000);
  await until(() => old.deferred);
};

checks[25] = async ({ s, tab, ux, nav, settings, site, lib, click }) => {
  await nav(site + '/start');
  lib.importBookmarks(Array.from({ length: 45 }, (_, i) => ({ title: 'Website ' + i, url: site + '/' + i })));
  s.settings.toolbarBookmarks = true;
  s.publishAll();
  await until(() => ux('document.querySelectorAll(".bookmark-item").length === 45'));
  await ux('document.getElementById("bookmark-bar").dispatchEvent(new WheelEvent("wheel",{deltaY:120}))');
  assert.ok(await ux('document.getElementById("bookmark-bar").scrollLeft > 0'));
  await click(ux, '.bookmark-item:last-child');
  await until(() => tab().committed && tab().url === site + '/44');
};

checks[26] = async ({ site, lib }) => {
  const { readBookmarks, writeBookmarks } = require('../src/transfer.cjs');
  const records = ['Work', 'Work', 'Home'].map(folder => ({ url: site + '/', title: 'Example', folder }));
  const exported = writeBookmarks(records);
  for (let i = 0; i < 2; i++) {
    lib.importBookmarks(readBookmarks(exported));
    assert.deepEqual(lib.bookmarks.map(({ url, title, folder }) => ({ url, title, folder })), records);
    assert.equal(new Set(lib.bookmarks.map(x => x.id)).size, 3);
  }
};

checks[27] = async ({ act, tab, ux, input }) => {
  const id = tab().id;
  await input(ux, 'search', 'unfinished search');
  act('new');
  await until(async () => await ux('document.getElementById("search").value') === '');
  await input(ux, 'search', 'second draft');
  act('select', id);
  await until(async () => await ux('document.getElementById("search").value') === '');
};

checks[28] = async ({ act, ux, settings, open, input, click }) => {
  const closed = 'document.getElementById("favorite-editor").open === false';
  for (const [surface, selector] of [[ux, '#add-favorite'], [() => settings('bookmarks'), '#bookmark-add']]) {
    const execute = surface === ux ? ux : await surface();
    await click(execute, selector);
    await input(execute, 'favorite-name', 'Test');
    assert.equal(await execute(closed), false);
    act('new');
    await until(() => execute(closed));
    assert.equal(await execute('document.getElementById("favorite-name").value'), '');
  }
};

checks[29] = async ({ ux, address, settings, key, input }) => {
  await settings('appearance');
  const original = await address();
  assert.ok(original.startsWith('paper://settings/'));
  await input(ux, 'address', 'unfinished');
  await ux('document.getElementById("address").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}))');
  assert.equal(await address(), original);
};

checks[30] = async ({ act, settings, input }) => {
  const se = await settings('settings');
  act('setting', { name: 'language', value: 'de' });
  await until(() => se('document.documentElement.lang === "de"'));
  for (const title of ['Datenschutz', 'Allgemein', 'Erweiterungen', 'Über Paper']) {
    await input(se, 'settings-query', title);
    const labels = await se('Array.from(document.querySelectorAll("#settings-result-list strong"),e => e.textContent)');
    assert.ok(labels.includes(title), title);
  }
};

checks[31] = async ({ settings, input, click }) => {
  const se = await settings('settings');
  for (const [term, selector] of [['Add password','[data-action=add-password]'], ['Report issue','#report-issue'],
    ['paper-browser.com','#paper-website'], ['credit card','[name=cc-number]']]) {
    await input(se, 'settings-query', term);
    await click(se, '#settings-result-list button');
    await until(() => se('document.activeElement.matches("' + selector + '")'), term);
  }
};

checks[32] = async ({ act, tab, settings, open, settingsPage }) => {
  const other = await open();
  await settings('appearance');
  await settings('settings', other);
  const id = tab().id;
  const hidden = settingsPage();
  act('new');
  other.perform('zoom-in');
  await until(() => Math.abs(hidden.getZoomFactor() - 1.1) < .001);
  act('select', id);
  assert.equal(hidden.getZoomFactor(), settingsPage(other).getZoomFactor());
  other.window.close();
};

checks[33] = async ({ js, nav, settings, site, open }) => {
  const other = await open();
  const history = await settings('history', other);
  await nav(site + '/one');
  await until(() => history('document.querySelector("#visited-pages").innerText.includes("/one")'));
  await js('history.pushState({}, "", "/two")');
  await until(() => history('document.querySelector("#visited-pages").innerText.includes("/two")'));
  other.window.close();
};

checks[44] = async ({ ux, page, js, address, nav, site, input, click }) => {
  await nav(site + '/one');
  await input(ux, 'address', 'draft query');
  await ux('document.getElementById("address").select()');
  for (const type of ['mouseDown', 'mouseUp']) page().sendInputEvent({ type, x: 10, y: 220, button: 'left', clickCount: 1 });
  await until(() => ux('document.activeElement.id !== "address"'));
  assert.equal(await address(), 'draft query');
  await js('document.querySelector("#link").click()');
  await until(async () => await address() === site + '/next');
};

checks[34] = async ({ b, act, tab, page, js, nav, site }) => {
  act('new');
  await nav(site + '/first');
  await nav(site + '/second');
  await nav(site + '/third');
  act('back');
  await until(() => tab().committed && !tab().loading && tab().url === site + '/second');
  page().setBackgroundThrottling(false);
  await js('window.scrollTo(0, 1100)');
  await until(() => tab().scroll?.y === 1100);
  tab().interacted = true;
  act('close');
  await until(() => b.snapshot().tabs.length === 1);
  act('reopen');
  await until(() => tab().committed && !tab().loading && tab().url === site + '/second');
  assert.equal(page().navigationHistory.canGoBack(), true);
  assert.equal(page().navigationHistory.canGoForward(), true);
  await until(async () => await js('scrollY') === 1100, 'scroll restored');
  act('back');
  await until(() => tab().committed && tab().url === site + '/first');
};

checks[35] = async ({ act, tab, page, js, nav, site, key }) => {
  await nav(site + '/one');
  await nav(site + '/two');
  const original = tab();
  page().setBackgroundThrottling(false);
  await js('window.scrollTo(0, 1400)');
  await until(() => tab().scroll?.y === 1400);
  key(page(), 'D', ['control']);
  await until(() => tab() !== original && tab().committed && !tab().loading);
  assert.equal(page().navigationHistory.canGoBack(), true);
  await until(async () => await js('scrollY') === 1400);
  act('back');
  await until(() => tab().committed && tab().url === site + '/one');
  assert.equal(original.url, site + '/two');
};

checks[36] = async ({ settings, site, lib, input, click }) => {
  for (let i = 0; i < 413; i++) lib.visit(site + '/visit' + i, 'Visit ' + i);
  const se = await settings('history');
  const size = 'document.querySelectorAll("#visited-pages li").length';
  assert.equal(await se(size), 200);
  await click(se, '#more-history');
  assert.equal(await se(size), 400);
  await click(se, '#more-history');
  assert.equal(await se(size), 413);
  assert.ok(await se('document.getElementById("more-history").hidden'));
  await input(se, 'history-filter', 'visit0');
  assert.equal(await se(size), 1);
};

checks[39] = async ({ b, act, ux, settings, profile }) => {
  await settings('extensions');
  for (let i = 1; i <= 9; i++) {
    const dir = path.join(profile, 'fixture-extension-' + i);
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ manifest_version: 3, version: '1.0',
      name: 'Fixture ' + i, action: { default_popup: 'popup.html' } }));
    fs.writeFileSync(path.join(dir, 'popup.html'), '<title>Example</title>');
    const ext = await b.browsing.extensions.loadExtension(dir, { allowFileAccess: false });
    act('pin-extension', ext.id);
  }
  const strip = 'document.getElementById("pinned-extensions")';
  await until(() => ux(strip + '.childElementCount === 9'));
  assert.ok(await ux(strip + '.scrollLeft > 0'));
  await ux(strip + '.dispatchEvent(new WheelEvent("wheel",{deltaY:-500}))');
  assert.equal(await ux(strip + '.scrollLeft'), 0);
  await ux(strip + '.dispatchEvent(new WheelEvent("wheel",{deltaY:120}))');
  assert.ok(await ux(strip + '.scrollLeft > 0'));
};

checks[40] = async ({ tab, js, nav, site, lib }) => {
  await nav(site + '/article');
  await js('document.title="Late title"');
  await until(() => lib.pages[0]?.title === 'Late title');
  await js('history.pushState({}, "", "/part2");document.title="Second part"');
  await until(() => lib.pages[0]?.url === site + '/part2' && lib.pages[0].title === 'Second part');
  lib.visit(site + '/other', 'Another tab');
  await js('document.title="Updated part"');
  await until(() => lib.pages[1]?.title === 'Updated part');
  assert.deepEqual(lib.pages.map(p => p.title), ['Another tab', 'Updated part', 'Late title']);
};

checks[41] = async ({ s, b, act, tab, address, nav, site, lib }) => {
  await nav(site + '/print');
  act('print-preview');
  await until(() => tab().documentTitle === 'Print preview' && tab().committed && !tab().loading, 'preview');
  const old = tab().documentURL;
  act('close');
  await until(() => !tab().documentURL);
  assert.equal(s.documents.duplicate(b.browsing, old), undefined);
  act('reopen');
  await until(() => tab().documentTitle === 'Print preview' && tab().committed && !tab().loading, 'reopened preview');
  assert.notEqual(tab().documentURL, old);
  assert.equal(await address(), 'Print preview');
  assert.ok(!lib.pages.some(item => item.url.startsWith('paper-document:')));
};

checks[42] = async ({ act, win, settings, input }) => {
  win.setSize(770, 580);
  const se = await settings('appearance');
  for (const steps of [3, 2, 5, 10]) {
    for (let i = 0; i < steps; i++) act('zoom-in');
    await wait(130);
    for (const section of ['appearance', 'settings', 'passwords', 'autofill', 'privacy', 'bookmarks', 'about']) {
      act('settings-section', section);
      await until(() => se('!document.getElementById("' + section + '").hidden'));
      const overflow = await se('(() => { const p=document.querySelector("#settings-content");' +
        'return [innerWidth, p.scrollWidth - p.clientWidth, ...Array.from(p.querySelectorAll("button,input,select"))' +
        '.filter(e => e.checkVisibility() && e.getBoundingClientRect().right > innerWidth+2).map(e=>e.id||e.name)] })()');
      assert.ok(overflow[1] <= 1 && overflow.length === 2, section + ' overflow ' + overflow.join(', '));
    }
  }
  assert.equal(await se('document.querySelector("#compact-sections").checkVisibility()'), true);
  await se('document.getElementById("compact-sections").value="appearance";document.getElementById("compact-sections").dispatchEvent(new Event("change"))');
  await until(() => se('!document.getElementById("appearance").hidden'));
};

checks[43] = async ({ s, act, address, settings, open }) => {
  const other = await open({ privateMode: true });
  await settings('settings');
  act('search-engine', 'bing');
  await until(() => other.window.webContents.executeJavaScript('document.querySelector("#address").placeholder.includes("Bing")'));
  act('setting', { name: 'customSearch', value: 'https://example.test/?q={query}' });
  act('setting', { name: 'searchKeyword', value: 'test' });
  act('search-engine', 'custom');
  assert.equal(other.settings.searchEngine, 'custom');
  assert.equal(other.settings.customSearch, 'https://example.test/?q={query}');
  assert.equal(other.settings.searchKeyword, 'test');
  assert.notEqual(other.settings.permissions, s.settings.permissions);
  other.window.close();
};

checks[45] = async ({ act, tab, page, nav, site, key }) => {
  await nav(site + '/last');
  const target = tab();
  act('new');
  act('close');
  key(page(), 'T', ['control', 'shift']);
  await until(() => target !== tab());
  assert.equal(target.interacted, false);
  act('close');
  assert.equal(tab(), target);
  act('new');
  await nav(site + '/fresh');
  act('close');
  act('reopen');
  assert.equal(tab().url, site + '/fresh');
};

checks[46] = async ({ act, tab, page, ux, js, nav, site, click }) => {
  await nav(site + '/players');
  page().setBackgroundThrottling(false);
  const visible = () => ux('!document.querySelector(".tab.active .tab-audio").hidden');
  // A canvas stream has no audio. Add a silent track from Web Audio to a second video.
  await js(`(async () => {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    const stream = canvas.captureStream(5);
    window.picture = document.createElement('video');
    document.body.append(picture);
    picture.srcObject = stream;
    context.fillRect(0, 0, 10, 10);
    await picture.play();
  })()`);
  await until(() => tab().playing, 'video-only playback');
  assert.equal(await visible(), false);
  await js(`(async () => {
    window.sound = new AudioContext();
    const sink = sound.createMediaStreamDestination();
    const source = sound.createConstantSource();
    source.offset.value = 0;
    source.connect(sink);
    source.start();
    window.clip = document.createElement('video');
    document.body.append(clip);
    clip.srcObject = new MediaStream([...picture.srcObject.getVideoTracks(), ...sink.stream.getAudioTracks()]);
    picture.pause();
    await sound.resume();
    await clip.play();
  })()`);
  await until(visible, 'silent audio track');
  assert.equal(page().isCurrentlyAudible(), false);
  // An embedded player with decoded, silent PCM should keep the indicator on
  // independently of the main player's pause and resume events.
  const wav = silentAudio(1);
  await js(`new Promise(resolve => {
    window.frame = document.createElement('iframe');
    frame.onload = () => resolve(true);
    frame.src = '/embedded';
    document.body.append(frame);
  })`);
  await js(`window.song = frame.contentDocument.createElement('audio');
    song.src = 'data:audio/wav;base64,${wav.toString('base64')}';
    frame.contentDocument.body.append(song);
    song.play()`);
  await until(() => js('song.webkitAudioDecodedByteCount > 0'));
  await js('clip.pause()');
  await wait(160);
  assert.ok(tab().audio.active, 'the embedded audio is still playing');
  await js('clip.play()');
  await js('song.pause();frame.remove()');
  await click(ux, '.tab.active .tab-audio');
  await until(() => page().isAudioMuted());
  await click(ux, '.tab.active .tab-audio');
  await until(() => !page().isAudioMuted());
  await js('clip.pause()');
  await until(() => !tab().audio.active);
  await wait(400);
  assert.ok(await visible());
  await js('clip.play()');
  await until(() => tab().audio.active);
  await wait(10_300);
  assert.ok(await visible(), 'a resumed silent video outlasts the previous hide timer');
  await js('clip.pause()');
  await until(() => !tab().audio.active);
  await wait(9_000);
  assert.ok(await visible(), 'the button stays for the pause grace period');
  await until(async () => !await visible(), 'paused button expires');
  await js('clip.play()');
  await until(visible);
  act('mute-tab', tab().id);
  await nav(site + '/next');
  assert.ok(await visible(), 'an explicitly muted tab still offers Unmute');
  act('mute-tab', tab().id);
  await until(async () => !await visible(), 'a new document has no stale audio state');
};

checks[47] = async ({ b, settings, profile, click }) => {
  const dir = path.join(profile, 'permissions');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'Access', version: '1.0',
    permissions: ['storage'], optional_permissions: ['tabs'], host_permissions: ['https://example.com/*'],
    optional_host_permissions: ['https://example.org/*'],
    content_scripts: [{ matches: ['https://example.com/*', 'https://example.net/*'], css: ['style.css'] }] }));
  fs.writeFileSync(path.join(dir, 'style.css'), 'body { color: green }');
  const ext = await b.browsing.extensions.loadExtension(dir, { allowFileAccess: false });
  const se = await settings('extensions');
  const details = '#extension-' + ext.id;
  const button = '[aria-controls="' + details.slice(1) + '"]';
  await until(() => se('document.querySelector("' + details + '")?.hidden'));
  await click(se, button);
  const values = () => se('Array.from(document.querySelectorAll("' + details + ' dd"), el => Array.from(el.children, x => x.textContent))');
  assert.deepEqual(await values(), [['storage'], ['https://example.com/*', 'https://example.net/*'], ['tabs', 'https://example.org/*']]);
  await click(se, '#extension-list [data-extension-action$="-pin-extension"]');
  await until(() => se('document.querySelector("#extension-list button").textContent === "Unpin"'));
  assert.ok(await se('document.querySelector("' + details + '").offsetHeight > 0'));
  await click(se, button);
  assert.ok(await se('document.querySelector("' + details + '").hidden'));
};

function storeFixture(profile, version = '1.9') {
  const { createHash, generateKeyPairSync } = require('node:crypto');
  const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ format: 'der', type: 'spki' });
  const id = createHash('sha256').update(key).digest('hex').slice(0, 32)
    .replace(/./g, value => String.fromCharCode(97 + parseInt(value, 16)));
  const root = path.join(profile, 'store-extensions');
  fs.mkdirSync(root, { recursive: true });
  const build = version => {
    const directory = fs.mkdtempSync(path.join(root, id + '-'));
    fs.writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify({
      manifest_version: 3, name: 'Store fixture', key: key.toString('base64'), version, permissions: ['storage'],
    }));
    return directory;
  };
  return { id, directory: build(version), build };
}

checks[48] = async ({ b, act, tab, settings, profile, click }) => {
  const { id, directory } = storeFixture(profile);
  const ext = await b.browsing.extensions.loadExtension(directory, { allowFileAccess: false });
  assert.equal(ext.id, id);
  const se = await settings('extensions');
  await until(() => se('Boolean(document.querySelector(".extension-actions button"))'));
  await click(se, '#extension-list [aria-expanded]');
  const previous = tab();
  act('extension-listing', 'https://example.com');
  assert.equal(tab(), previous);
  let requested;
  b.browsing.webRequest.onBeforeRequest({ urls: ['https://chromewebstore.google.com/*'] }, (details, callback) => {
    requested = details.url;
    callback({ cancel: true });
  });
  await click(se, '[data-extension-action$="-listing"]');
  await until(() => requested);
  assert.notEqual(tab(), previous);
  assert.equal(requested, 'https://chromewebstore.google.com/detail/' + id);
};

checks[49] = async ({ s, b, act, settings, profile, click, dialogs }) => {
  const { directory, build, id } = storeFixture(profile);
  const extensions = b.browsing.extensions;
  await extensions.loadExtension(directory, { allowFileAccess: false });
  s.settings.extensions = [directory];
  const se = await settings('extensions');
  const control = '[data-extension-action$="-update"]';
  await until(() => se('Boolean(document.querySelector(".extension-details"))'));
  await click(se, '#extension-list [aria-expanded]');
  act('pin-extension', id);
  let version = '1.8', candidate, requests = 0;
  // Substitute just the verified package download. Use real extension loading, dialogs and settings files.
  s.stageStoreExtension = async (_root, requested) => {
    requests++;
    assert.equal(requested, id);
    candidate = build(version);
    return { directory: candidate, name: 'Store fixture', version, access: ['storage'], optional: [] };
  };
  await click(se, control);
  await until(() => candidate && !fs.existsSync(candidate));
  assert.equal(extensions.getExtension(id).path, directory);
  version = '1.10';
  const offer = async () => {
    await click(se, control);
    const info = await dialogs.waitForDialog('Update extension');
    assert.equal(info.rows.Version, '1.9 → 1.10');
    assert.equal(info.rows['Requested access'], 'storage');
  };
  await offer();
  act('update-extension', id);
  act('remove-extension', id);
  assert.equal(requests, 2);
  await dialogs.respond('Cancel');
  await until(() => !fs.existsSync(candidate));
  assert.equal(extensions.getExtension(id).path, directory);
  await offer();
  fs.mkdirSync(s.settingsPath + '.tmp');
  await dialogs.respond('Update extension');
  await until(() => !fs.existsSync(candidate), 'rollback cleanup');
  fs.rmdirSync(s.settingsPath + '.tmp');
  assert.equal(extensions.getExtension(id).path, directory);
  assert.ok(fs.existsSync(directory));
  await offer();
  await dialogs.respond('Update extension');
  await until(() => !fs.existsSync(directory), 'old package removed');
  assert.equal(extensions.getExtension(id).version, '1.10');
  const saved = JSON.parse(fs.readFileSync(s.settingsPath));
  assert.deepEqual(saved.extensions, [candidate]);
  assert.deepEqual(saved.pinnedExtensions, [id]);
  await until(() => se('document.querySelector("#extension-list small").textContent === "Version 1.10"'));
};

checks[50] = async ({ b, settings, profile, click }) => {
  const dir = path.join(profile, 'unpacked');
  fs.mkdirSync(dir);
  const write = version => fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({
    manifest_version: 3, version, name: 'Local fixture',
  }));
  write('1');
  const extensions = b.browsing.extensions;
  const ext = await extensions.loadExtension(dir, { allowFileAccess: false });
  const se = await settings('extensions');
  await until(() => se('document.querySelector(".extension-actions button")?.textContent === "Reload"'));
  assert.equal(await se('document.querySelectorAll(".extension-actions button").length'), 1);
  await click(se, '#extension-list [aria-expanded]');
  write('2');
  await click(se, '.extension-actions button');
  await until(() => extensions.getExtension(ext.id)?.version === '2');
  await until(() => se('document.querySelector(".extension-actions button")?.textContent === "Reload"'));
  write('invalid');
  await click(se, '.extension-actions button');
  await wait(250);
  assert.equal(extensions.getExtension(ext.id).version, '2');
  assert.ok(fs.existsSync(dir));
};

checks[51] = async ({ b, s, profile, settings, click, open, nav, site, dialogs, act }) => {
  const { readSettings } = require('../src/settings.cjs');
  const directory = path.join(profile, 'private-fixture');
  fs.mkdirSync(directory);
  fs.writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify({
    manifest_version: 3, name: 'Private fixture', version: '1.0',
    content_scripts: [{ matches: ['http://*.paper.test/*'], exclude_matches: ['http://www.paper.test/exclude*'],
      js: ['test.js'], css: ['test.css'], run_at: 'document_end' }],
  }));
  fs.writeFileSync(path.join(directory, 'test.js'), `
    window.privateFixture = true;
    document.body.dataset.fixture = [typeof require, typeof process, typeof window.paper, typeof ipcRenderer].join(',');
  `);
  fs.writeFileSync(path.join(directory, 'test.css'), 'body { --fixture: available; }');
  const extension = await b.browsing.extensions.loadExtension(directory, { allowFileAccess: false });
  s.settings.extensions = [directory];
  const se = await settings('extensions');
  const toggle = '.extension-private input';
  await until(() => se('document.querySelector(".extension-private input")?.disabled === false'));
  await click(se, '#extension-list [aria-expanded]');
  const checked = () => se('document.querySelector(".extension-private input")?.checked');
  assert.equal(await checked(), false);
  const existing = await open({ privateMode: true });
  const check = async (w, suffix, allowed) => {
    assert.equal(w.browsing.storagePath, null);
    assert.equal(w.browsing.extensions.getAllExtensions().length, 0);
    await nav(site + '/' + suffix, w);
    const page = w.activeTab().view.webContents;
    assert.equal(await page.executeJavaScript('document.body.dataset.fixture'),
      allowed ? 'undefined,undefined,undefined,undefined' : undefined);
    assert.equal(await page.executeJavaScript('typeof window.privateFixture'), 'undefined');
    assert.equal(await page.executeJavaScript('getComputedStyle(document.body).getPropertyValue("--fixture").trim()'),
      allowed ? 'available' : '');
  };
  await check(existing, 'before', false);
  const approve = async answer => {
    await click(se, toggle);
    await dialogs.waitForDialog('Allow in private tabs');
    await dialogs.respond(answer);
    await until(() => se('document.querySelector(".extension-private input")?.disabled === false'));
  };
  await approve('Cancel');
  assert.equal(await checked(), false);
  await approve('Allow');
  await until(checked);
  assert.match(readSettings(s.settingsPath).privateExtensions[extension.id], /^[a-f0-9]{64}$/);
  await check(existing, 'after', true);
  await check(existing, 'excluded', false);
  const fresh = await open({ privateMode: true });
  await check(fresh, 'fresh', true);
  await click(se, toggle);
  await until(async () => !(await checked()));
  await check(fresh, 'disabled', false);
  await approve('Allow');
  await click(se, '.extension-actions button');
  await until(() => !s.privateExtensions.has(extension.id), 'reload resets approval');
  await until(() => se('document.querySelector(".extension-private input")?.disabled === false'));
  await check(fresh, 'reloaded', false);
  await approve('Allow');
  act('remove-extension', extension.id);
  await until(() => !s.privateExtensions.has(extension.id));
  assert.deepEqual(readSettings(s.settingsPath).privateExtensions, {});
  await check(existing, 'removed', false);
  existing.window.close();
  fresh.window.close();
};

checks[52] = async ({ b, win, act, tab, nav, lib, ux, input, js, site, address, open }) => {
  const github = 'https://github.com/Paper-Browser-Swiss/paper-browser/';
  const title = 'GitHub · Paper-Browser-Swiss/paper-browser';
  const requests = [];
  // Serve the example locally, exercising real page visits without any network dependency.
  b.browsing.protocol.handle('https', request => {
    requests.push(request.url);
    return new Response('<!doctype html><title>' + title + '</title><body>Repository</body>',
      { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  });
  const popup = (w = win) => w.contentView.children.find(v => v.webContents?.getURL().endsWith('/suggestions.html'))?.webContents;
  const inspect = async code => popup()?.executeJavaScript(code);
  const choice = 'document.querySelector(".history-page .suggestion-choice")';
  const show = async (field, term, expected) => {
    await input(ux, field, term);
    await until(async () => await inspect(choice + '?.querySelector(".label").textContent') === expected, 'history row for ' + term);
    assert.equal(await ux('document.getElementById("' + field + '").value'), term);
  };
  const press = (field, key) => ux('document.getElementById("' + field +
    '").dispatchEvent(new KeyboardEvent("keydown", { key: "' + key + '", bubbles: true, cancelable: true }))');
  await nav(github);
  await until(() => lib.pages[0]?.title === title);
  await nav(site.replace('www.paper.test', '127.0.0.1') + '/other');
  requests.length = 0;
  await show('address', 'paper', title);
  assert.equal(await inspect(choice + '.querySelector(".label strong").textContent'), 'Paper');
  assert.equal(await inspect(choice + '.querySelector(".hint").textContent'), github.slice(8));
  assert.deepEqual(requests, []);
  const point = await inspect('(() => { const box = ' + choice + '.getBoundingClientRect(); return {x: 64, y: Math.round(box.y + 18)} })()');
  for (const type of ['mouseDown', 'mouseUp']) popup().sendInputEvent({ type, ...point, button: 'left', clickCount: 1 });
  await until(() => tab().committed && !tab().loading && tab().url === github, 'clicked exact history URL');
  assert.equal(requests[0], github);
  assert.equal(await address(), github);
  assert.deepEqual(lib.history, []);
  await js('document.title = "Origami documentation"');
  await until(() => lib.pages[0].title === 'Origami documentation');
  act('new');
  await until(() => ux('!document.getElementById("home").hidden && document.activeElement.id === "address"'), 'fresh start page');
  await show('search', 'origami swiss', 'Origami documentation');
  await until(() => ux('document.getElementById("search").getAttribute("aria-expanded") === "true"'), 'search expanded');
  await press('search', 'ArrowDown');
  await until(() => inspect('!!document.querySelector(".history-page .active")'));
  await press('search', 'Enter');
  await until(() => tab().url === github && tab().committed && !tab().loading, 'keyboard selection');
  assert.deepEqual(lib.history, []);
  const other = await open({ privateMode: true });
  await input(code => other.window.webContents.executeJavaScript(code), 'address', 'paper');
  await wait(150);
  assert.equal(popup(other.window), undefined);
  other.window.close();
  act('new');
  await until(() => ux('!document.getElementById("home").hidden && document.activeElement.id === "address"'), 'focused new tab');
  await show('search', 'paper', title);
  await until(() => ux('document.getElementById("search").getAttribute("aria-expanded") === "true"'), 'active search');
  const remove = await inspect('(() => { const box = document.querySelector(".history-page .suggestion-dismiss").getBoundingClientRect(); return {x: Math.round(box.x + 12), y: Math.round(box.y + 12)} })()');
  for (const type of ['mouseDown', 'mouseUp']) popup().sendInputEvent({ type, ...remove, button: 'left', clickCount: 1 });
  await until(() => !popup() && lib.dismissedSuggestions.size, 'dismissed page');
  assert.equal(await ux('document.activeElement.id'), 'search');
  assert.ok(lib.pages.some(entry => entry.url === github));
  assert.ok(!lib.suggest('paper').some(item => item.label === title));
  assert.deepEqual(lib.history, []);
  lib.visit('https://example.org/report?tab=summary#section', 'Quarterly results');
  await show('address', 'quarterly', 'Quarterly results');
  await press('address', 'Enter');
  await until(() => lib.history[0]?.query === 'quarterly', 'Enter searches without choosing a page');
  await until(() => tab().committed && !tab().loading && tab().url.startsWith('https://www.google.com/search'));
  await show('address', 'results', 'Quarterly results');
  await inspect(choice + '.click()');
  await until(() => tab().committed && tab().url === 'https://example.org/report?tab=summary#section', 'full URL retained');
  assert.deepEqual(lib.history.map(item => item.query), ['quarterly']);
};

checks[53] = async ({ s, ux, lib, settings, click, open, site, act }) => {
  const { readSettings } = require('../src/settings.cjs');
  assert.equal(lib.saveFavorite({ title: 'Example', url: site }), '');
  assert.equal(lib.saveBookmark({ title: 'Bookmark', url: site + '/book' }), '');
  s.publishAll();
  const tiles = 'document.querySelectorAll("#favorite-list li").length';
  const visible = '!!document.querySelector(".favorites").getClientRects().length';
  await until(() => ux(visible + ' && ' + tiles + ' === 1'), 'default favorites');
  const execute = await settings('appearance', await open({}));
  const toggle = () => click(execute, '[data-setting="showFavorites"]');
  await toggle();
  await until(async () => !await ux(visible) && !await ux(tiles), 'hide favorites');
  assert.equal(readSettings(s.settingsPath).showFavorites, false);
  act('toggle-bookmarks-bar');
  await until(() => ux('!!document.querySelector(".bookmark-item")'), 'independent bookmarks bar');
  assert.equal(lib.saveBookmark({ title: 'Another', url: site + '/two' }), '');
  s.publishAll();
  await until(() => ux('document.querySelectorAll(".bookmark-item").length === 2'));
  assert.equal(await ux(tiles), 0);
  await toggle();
  await until(() => ux(visible + ' && ' + tiles + ' === 1'), 'restore only Home favorites');
  assert.equal(await ux('document.querySelector(".favorite-link > span:last-child").textContent'), 'Example');
  assert.equal(readSettings(s.settingsPath).showFavorites, true);
};

checks[54] = async ({ s, ux, settings, open, click, input, nav, site }) => {
  const { readSettings, validateSetting } = require('../src/settings.cjs');
  assert.equal(validateSetting('clockFormat', 'bad'), undefined);
  const getTime = 'document.getElementById("start-clock")';
  const check = format => until(() => ux('!'+ getTime + '.hidden && ' + getTime +
    '.textContent === new Intl.DateTimeFormat("en",{hour:' + (format === '12' ?
      '"numeric",hourCycle:"h12"' : '"2-digit",hourCycle:"h23"') + ',minute:"2-digit"}).format(new Date())'), format + '-hour clock');
  await check(s.systemClockFormat);
  assert.ok(await ux(getTime + '.getBoundingClientRect().left < 50 && ' + getTime + '.getBoundingClientRect().top > 70'));
  const execute = await settings('appearance', await open({}));
  const format = 'document.querySelector("[data-setting=clockFormat]")';
  assert.equal(await execute(format + '.value'), 'system');
  const select = value => execute(format + '.value="' + value + '";' + format + '.dispatchEvent(new Event("change"))');
  await select('12');
  await check('12');
  await click(execute, '[data-setting="showClock"]');
  await until(() => ux(getTime + '.hidden'));
  await until(() => execute(format + '.closest("label").hidden'));
  await input(execute, 'settings-query', 'Time format');
  await click(execute, '#settings-result-list button');
  assert.equal(await execute(format + '.closest("label").querySelector("small").hidden'), false);
  await select('24');
  await until(() => readSettings(s.settingsPath).clockFormat === '24');
  assert.equal(await ux(getTime + '.hidden'), true);
  await click(execute, '[data-setting="showClock"]');
  await check('24');
  await nav(site + '/one');
  assert.equal(await ux(getTime + '.hidden'), true);
};

checks[55] = async ({ s, b, win, profile, act, ux, site, open, settings, click, input }) => {
  const { dialog } = require('electron');
  const { CustomHome, homeURL } = require('../src/custom-home.cjs');
  const file = path.join(profile, 'fixture.htm');
  const url = site + '/link';
  const html = '<!doctype html><meta charset="utf-8"><title>Local</title><style>body{color:red}</style>' +
    '<a href="' + url + '">Open</a><img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==">' +
    '<script>document.title="Dashboard";fetch("' + site + '/one").then(()=>document.title="Network",()=>document.title="Offline");</script>';
  fs.writeFileSync(file, html);
  const prefs = await settings('appearance', await open({}));
  const view = (w = win) => w.contentView.children.find(v => v.webContents?.getURL() === homeURL)?.webContents;
  const original = dialog.showOpenDialog;
  let count = 0;
  let selected;
  dialog.showOpenDialog = async () => {
    count++;
    return { canceled: !selected, filePaths: selected ? [selected] : [] };
  };
  const choose = async file => {
    selected = file;
    const before = count;
    await click(prefs, '#import-home');
    await until(() => count > before && !s.customHome.busy, 'file picker closed');
    await until(() => prefs('!document.getElementById("import-home").disabled'));
  };
  try {
    await choose();
    assert.equal(s.customHome.enabled, false);
    await choose(file);
    await until(() => view()?.getTitle() === 'Offline', 'inline script runs with remote fetch blocked');
    assert.equal(await ux('document.getElementById("home").hidden'), true);
    assert.equal(await prefs('document.querySelector("[data-setting=showFavorites]").closest("label").hidden'), true);
    const page = view();
    assert.notEqual(page.session, b.browsing);
    assert.notEqual(page.session, win.webContents.session);
    assert.deepEqual(await page.executeJavaScript('[typeof window.paper, typeof require, window.origin,' +
      'getComputedStyle(document.body).color,document.images[0].naturalWidth]'),
    ['undefined', 'undefined', 'null', 'rgb(255, 0, 0)', 1]);
    await page.executeJavaScript('document.querySelector("a").click()');
    await wait(100);
    assert.equal(page.getURL(), homeURL);
    assert.equal(b.activeTab().url, '');
    const privateWindow = await open({ privateMode: true });
    await until(() => privateWindow.window.webContents.executeJavaScript('!document.getElementById("home").hidden'));
    assert.equal(view(privateWindow.window), undefined);
    await choose();
    fs.writeFileSync(file, 'invalid');
    await choose(file);
    assert.equal(fs.readFileSync(s.customHome.file, 'utf8'), html);
    fs.writeFileSync(file, '<h1>Replacement</h1>');
    await choose(file);
    await until(() => view()?.executeJavaScript('document.querySelector("h1")?.textContent === "Replacement"').catch(() => false));
    fs.writeFileSync(file, html);
    await choose(file);
    fs.unlinkSync(file);
    const restart = new CustomHome(s.customHome.file);
    await restart.load();
    assert.equal(restart.enabled, true);
    const other = await open({});
    await until(() => view(other.window)?.getTitle() === 'Offline', 'new regular window shows local copy');
    await until(() => view()?.getTitle() === 'Offline');
    const point = await view().executeJavaScript('document.querySelector("a").getBoundingClientRect().toJSON()');
    for (const type of ['mouseDown', 'mouseUp']) view().sendInputEvent({
      type, button: 'left', clickCount: 1, x: Math.round(point.x) + 4, y: Math.round(point.y) + 4,
    });
    await until(() => b.activeTab()?.committed && b.activeTab().url === url, 'trusted link opens as a web tab');
    assert.ok(page.isDestroyed());
    act('home');
    await until(() => view()?.getTitle() === 'Offline');
    await input(prefs, 'settings-query', 'Show favorites');
    await click(prefs, '#settings-result-list button');
    await click(prefs, '[data-setting="showFavorites"]');
    await until(() => s.settings.showFavorites === false);
    await click(prefs, '#reset-home');
    await until(async () => !view() && await ux('!document.getElementById("home").hidden'));
    assert.equal(view(other.window), undefined);
    assert.equal(fs.existsSync(s.customHome.file), false);
    assert.ok(await ux('document.querySelector(".favorites").hidden'));
  } finally {
    dialog.showOpenDialog = original;
  }
};

checks[56] = async ({ s, lib, act, ux, settings, open, click, input, site, nav }) => {
  const manager = await settings('bookmarks', await open({}));
  const save = async (execute, url, title) => {
    await input(execute, 'favorite-url', url);
    await input(execute, 'favorite-name', title);
    await click(execute, '#favorite-form [type=submit]');
    await until(() => execute('!document.getElementById("favorite-editor").open'));
  };
  await click(manager, '#bookmark-add');
  assert.equal(await manager('document.getElementById("favorite-title").textContent'), 'Add bookmark');
  await save(manager, site + '/one', 'Saved');
  assert.equal(lib.favorites.length, 0);
  await click(ux, '#add-favorite');
  assert.ok(await ux('document.getElementById("favorite-folder").hidden'));
  await save(ux, site + '/one', 'Tile');
  assert.notEqual(lib.favorites[0].id, lib.bookmarks[0].id);
  await click(ux, '.favorite-edit');
  await save(ux, site + '/two', 'Updated');
  assert.equal(lib.bookmarks[0].title, 'Saved');
  await click(ux, '.favorite-link');
  await until(() => s.allWindows()[0].activeTab().committed);
  assert.equal(lib.hasBookmark(site + '/two'), false);
  act('toggle-bookmark');
  assert.equal(lib.bookmarks.length, 2);
  assert.equal(lib.favorites.length, 1);
  act('new');
  await until(() => ux('!!document.querySelector(".favorite-edit")'));
  await click(ux, '.favorite-edit');
  await click(ux, '#remove-favorite');
  await until(() => !lib.favorites.length);
  assert.equal(lib.bookmarks.length, 2);
  await nav(site + '/one');
  act('toggle-bookmark');
  assert.equal(lib.bookmarks.length, 1);
  assert.equal(lib.favorites.length, 0);
};

checks[57] = async ({ lib, act, site, nav, js, open, click, ux }) => {
  const other = await open({});
  const tiles = () => other.window.webContents.executeJavaScript('document.querySelectorAll(".favorite-link").length');
  for (let i = 0; i < 11; i++) await nav(site + '/video-' + i);
  await js('history.pushState({}, "", "/video-12")');
  await nav(site + '/private', await open({ privateMode: true }));
  const restored = await open({ restoring: true, tabs: [site + '/restored'] });
  await until(() => restored.activeTab()?.committed);
  for (let i = 0; i < 8; i++) {
    act('new');
    await nav(site + '/page-' + i);
  }
  assert.equal(lib.favorites.length, 0);
  assert.equal(await tiles(), 0);
  act('new');
  await nav(site + '/last?name=private#unrelated');
  await until(async () => await tiles() === 1, 'promoted on tab ten across windows');
  assert.equal(lib.favorites[0].url, site.replace('www.', '') + '/');
  assert.equal(lib.bookmarks.length, 0);
  assert.equal(await ux('document.getElementById("bookmark").getAttribute("aria-pressed")'), 'false');
  act('new');
  await until(() => ux('!!document.querySelector(".favorite-edit")'));
  await click(ux, '.favorite-edit');
  assert.ok(await ux('!document.getElementById("favorite-auto").hidden'));
  await click(ux, '#favorite-form [type=submit]');
  await until(() => !lib.favorites[0].automatic);
  assert.equal(lib.expireFavorites(Date.now() + 366 * 86400000), false);
  assert.equal(lib.favorites.length, 1);
};

checks[58] = async ({ s, ux, lib, site, click, win }) => {
  const { toolbarMenuChecks } = require('./toolbar-menu-smoke.cjs');
  const menu = toolbarMenuChecks(win, until, selector => click(ux, selector));
  assert.equal(lib.saveBookmark({ url: site }), '');
  s.publishAll();
  for (const show of [true, false]) {
    const command = (show ? 'Show' : 'Hide') + ' bookmarks bar';
    await menu.open();
    assert.deepEqual((await menu.labels()).filter(label => label.endsWith(' bookmarks bar')), [command]);
    const row = 'document.querySelector(\'button[data-label="' + command + '"]\')';
    assert.equal(await menu.execute(row + '.getAttribute("role")'), 'menuitem');
    assert.equal(await menu.execute(row + '.querySelector("small").childElementCount'), 0);
    await menu.select(command);
    await until(() => ux('document.querySelector("#bookmark-bar").inert === ' + !show));
    assert.equal(s.settings.toolbarBookmarks, show);
  }
};

checks[59] = async ({ s, lib, settings, click, input, site, nav, open, act, ux }) => {
  const { readSettings } = require('../src/settings.cjs');
  const prefs = await settings('appearance', await open({}));
  const control = '[data-setting=autoFavorites]';
  assert.ok(await prefs('document.querySelector("[data-setting=autoFavorites]").checked'));
  const stored = () => JSON.parse(fs.readFileSync(lib.file));
  lib.saveBookmark({ url: site + '/book', title: 'Bookmark' });
  lib.saveFavorite({ url: site + '/manual', title: 'Manual' });
  lib.recordOpening({}, 'https://pending.example/');
  for (let i = 0; i < 10; i++) lib.recordOpening({}, site + '/test');
  s.publishAll();
  const tiles = () => ux('document.querySelectorAll(".favorite-link").length');
  await until(async () => await tiles() === 2);
  await click(prefs, control);
  await until(async () => await tiles() === 1);
  assert.equal(readSettings(s.settingsPath).autoFavorites, false);
  assert.deepEqual(stored().favoriteVisits, []);
  assert.deepEqual(stored().homeFavorites.map(item => item.title), ['Manual']);
  assert.deepEqual(stored().favorites.map(item => item.title), ['Bookmark']);
  for (let i = 0; i < 10; i++) {
    act('new');
    await nav(site + '/off-' + i);
  }
  lib.flush();
  assert.deepEqual(stored().favoriteVisits, []);
  assert.equal(lib.favorites.length, 1);
  assert.ok(lib.pages.length >= 10);
  await click(prefs, '[data-setting=showFavorites]');
  const row = 'document.querySelector("[data-setting=autoFavorites]").closest("label")';
  await until(() => prefs(row + '.hidden'));
  await input(prefs, 'settings-query', 'autofavourite');
  await click(prefs, '#settings-result-list button');
  assert.match(await prefs(row + '.querySelector(".setting-dependency").textContent'), /Show favorites/);
  await click(prefs, control);
  await until(() => readSettings(s.settingsPath).autoFavorites);
  act('new');
  await nav(site + '/hidden');
  lib.flush();
  assert.deepEqual(stored().favoriteVisits, []);
  await click(prefs, '[data-setting=showFavorites]');
  await until(() => s.settings.showFavorites);
  act('new');
  await nav(site + '/on');
  lib.flush();
  assert.equal(stored().favoriteVisits[0].count, 1);
};

checks[60] = async ({ s, b, win, js, site, nav, act, tab, open, profile, settings }) => {
  const { UpdateSession } = require('../src/update-session.cjs');
  const file = path.join(profile, 'update-session.bin');
  const state = new UpdateSession(file, require('electron').safeStorage);
  s.settings.restoreSession = false;
  await nav(site + '/before');
  await nav(site + '/article');
  await js("scrollTo(0, 1367); draft.value = 'unsaved-secret'");
  act('mute-tab', tab().id);
  act('new');
  await nav(site + '/player');
  await until(() => js('window.clip?.readyState >= 2 && frames[0]?.clip?.readyState >= 2'), 'late media');
  await js(`(async () => {
    panel.scrollTop = 387;
    clip.currentTime = 17.25; clip.volume = 0.4; clip.playbackRate = 1.25;
    frames[0].clip.currentTime = 8.5; frames[0].clip.muted = true;
    await clip.play();
  })()`);
  await settings('about');
  const other = await open({ tabs: ['', site + '/second'], activeIndex: 1 });
  await open({ privateMode: true, tabs: [site + '/private-secret'] });
  const expected = [b.snapshot(), other.snapshot()];
  const rollback = await s.prepareUpdateRestart();
  assert.ok(!fs.readFileSync(file).includes(site));
  const saved = await state.read();
  assert.equal(saved.length, 2);
  assert.deepEqual(saved[0].update.bounds, win.getNormalBounds());
  assert.doesNotMatch(JSON.stringify(saved), /unsaved-secret|private-secret|pageState/);
  assert.equal(saved[0].update.states[1].frames.length, 2);
  const player = saved[0].update.states[1].frames.find(f => f.main).players[0];
  assert.ok(player.playing && player.time >= 17);
  await rollback();
  assert.deepEqual(await state.read(), []);
  for (const entry of s.allWindows()) entry.window.close();
  await until(() => !s.allWindows().length);
  const [restored, second] = await Promise.all(saved.map(entry => open({ ...entry, restoring: true })));
  assert.deepEqual([restored.snapshot(), second.snapshot()], expected);
  assert.equal(restored.activeTab().sections.at(-1), 'about');
  const media = [...s.guests.values()].find(t => t.url === site + '/player');
  assert.ok(media?.view, 'playing background tab woke up behind Settings');
  const run = code => media.view.webContents.executeJavaScript(code);
  await until(() => run('window.clip?.currentTime > ' + player.time + ' && frames[0]?.clip?.currentTime >= 8.49'), 'resume and seek');
  assert.deepEqual(await run('[clip.paused, clip.volume, clip.playbackRate, frames[0].clip.paused, frames[0].clip.muted, panel.scrollTop]'),
    [false, 0.4, 1.25, true, true, 387]);
  assert.ok(await run('clip.currentTime < ' + (player.time + 6)));
  assert.equal(restored.snapshot().activeIndex, 2);
  restored.perform('select', 1);
  const wc = restored.activeTab().view.webContents;
  await until(() => wc.executeJavaScript('scrollY === 1367'), 'article scroll');
  assert.equal(await wc.executeJavaScript('draft.value'), '');
  assert.equal(wc.isAudioMuted(), true);
  assert.equal(wc.navigationHistory.canGoBack(), true);
  wc.navigationHistory.goBack();
  await until(() => wc.getURL() === site + '/before', 'back after update');
};

checks[61] = async ({ s, b, act, tab, nav, site, profile, open }) => {
  const { UpdateSession } = require('../src/update-session.cjs');
  const file = path.join(profile, 'update-session.bin');
  await nav(site + '/print');
  act('view-source');
  await until(() => tab().source && !tab().loading);
  act('select', 1);
  act('print-preview');
  await until(() => tab().documentTitle === 'Print preview' && tab().committed && !tab().loading);
  const previous = tab().url;
  const rollback = await s.prepareUpdateRestart();
  const [saved] = await new UpdateSession(file, require('electron').safeStorage).read();
  await rollback();
  const restored = await open({ ...saved, restoring: true });
  await until(() => restored.activeTab().committed && !restored.activeTab().loading);
  assert.equal(restored.activeTab().documentTitle, 'Print preview');
  assert.notEqual(restored.activeTab().url, previous);
  restored.perform('select', 2);
  await until(() => restored.activeTab().view?.webContents.getURL() === 'view-source:' + site + '/print', 'page source');
  s.settings.clearOnExit = s.settings.clearExitHistory = true;
  assert.equal(await s.prepareUpdateRestart(), undefined);
  assert.equal(fs.existsSync(file), false);
  assert.deepEqual(b.snapshot().tabs, [site + '/print', '', '']);
};

checks[62] = async ({ s, b, site, nav, act, js, win, profile, open, settings }) => {
  const { UpdateSession } = require('../src/update-session.cjs');
  const file = path.join(profile, 'update-session.bin');
  const state = new UpdateSession(file, require('electron').safeStorage);
  await nav(site + '/player');
  await until(() => js('window.clip?.readyState >= 2'));
  await js('clip.currentTime = 29.125');
  act('new');
  await nav(site + '/changed');
  const stale = s.prepareUpdateRestart();
  act('new');
  await assert.rejects(stale, /tabs changed/);
  assert.equal(fs.existsSync(file), false);
  const prefs = await settings('settings');
  win.setSize(780, 500);
  await wait(200);
  const scroll = await prefs('(() => { const panel = document.getElementById("settings-content"); panel.scrollTop=123; return panel.scrollTop })()');
  const rollback = await s.prepareUpdateRestart();
  const [snapshot] = await state.read();
  await rollback();
  assert.ok(scroll > 0 && Math.abs(snapshot.update.states.at(-1).scroll - scroll) < 2);
  const copy = await s.open({ ...snapshot, restoring: true, hidden: true });
  assert.ok(![...s.guests.values()].some(t => t.owner() === copy.window), 'paused tabs stay lazy');
  // A second update before selection must carry over the original deferred state.
  const again = await copy.updateSnapshot({});
  const next = await open({ ...copy.snapshot(), update: again, restoring: true });
  next.perform('select', 1);
  const page = next.activeTab().view.webContents;
  await until(() => page.executeJavaScript('window.clip?.paused && Math.abs(window.clip.currentTime - 29.125) < 0.01'), 'paused media');
  // Chromium suppresses DOM input events for windows parked off screen.
  next.window.setBounds({ x: 42, y: 55, width: 820, height: 614 });
  next.window.show();
  page.focus();
  await until(() => page.executeJavaScript('document.hasFocus() && document.visibilityState === "visible"'));
  await page.executeJavaScript('window.used = false; addEventListener("keydown", e => used = e.isTrusted, true)');
  for (const type of ['keyDown', 'keyUp']) page.sendInputEvent({ type, keyCode: 'A' });
  await until(() => page.executeJavaScript('window.used'), 'keyboard interaction');
  await page.executeJavaScript('clip.currentTime=1; clip.volume=0.25; clip.playbackRate=1.5', true);
  await wait(550);
  assert.equal(await page.executeJavaScript('clip.currentTime < 5 && clip.volume === 0.25 && clip.playbackRate === 1.5'), true);
};

checks[63] = async ({ s, win, ux, click, open, settings, dialogs }) => {
  const { toolbarMenuChecks } = require('./toolbar-menu-smoke.cjs');
  const menu = toolbarMenuChecks(win, until, selector => click(ux, selector));
  const width = 'document.getElementById("menu").offsetWidth';
  const normalWidth = await ux(width);
  await menu.open();
  const normal = await menu.labels();
  assert.equal(normal[0], 'New tab');
  await menu.dismiss();
  const other = await open({});
  const secret = await open({ privateMode: true });
  const available = { version: '0.9.1-beta.1' };
  let checks = 0, installs = 0;
  const updates = s.updates;
  updates.supported = true;
  updates.application = { isPackaged: true };
  updates.available = available;
  updates.check = async () => { checks++; return available; };
  updates.install = async (version, options) => {
    installs++;
    assert.equal(version, available.version);
    assert.equal(options.beforeLaunch, s.prepareUpdateRestart);
  };
  s.publishAll();
  await until(() => ux(width + ' > ' + normalWidth));
  assert.equal(await other.window.webContents.executeJavaScript(width), await ux(width));
  assert.equal(await secret.window.webContents.executeJavaScript(width), normalWidth);
  assert.equal(await ux('document.getElementById("menu-update").innerText'), 'Update');
  await menu.open();
  assert.deepEqual(await menu.labels(), ['Update Paper', ...normal]);
  assert.equal(await menu.execute('document.querySelector("#sheet-actions button").className'), 'menu-update');
  await menu.select('Update Paper');
  const prompt = await dialogs.waitForDialog('Paper update');
  assert.match(prompt.detail, /restart.*Save your work/);
  assert.match(prompt.message, /0\.9\.1-beta\.1/);
  assert.equal(checks, 0, 'open the verified offer without waiting for another lookup');
  await dialogs.respond('Later');
  assert.equal(installs, 0);
  const prefs = await settings('about');
  await click(prefs, '[data-action="update-check"]');
  assert.deepEqual(await dialogs.waitForDialog('Paper update'), prompt);
  await dialogs.respond('Update Paper');
  assert.deepEqual([checks, installs], [1, 1]);
  if (process.platform === 'win32' && process.arch === 'x64') {
    await click(prefs, '[data-setting=hourlyUpdates]');
    await until(() => s.settings.hourlyUpdates === false, 'hourly checks switch');
    assert.notEqual(s.settings.autoUpdates, false, 'startup preference is independent');
  }
  updates.available = null;
  s.publishAll();
  await until(() => ux(width + ' === ' + normalWidth));
  await menu.open();
  assert.deepEqual(await menu.labels(), normal);
  await menu.dismiss();
};

checks[64] = async ({ win, act, tab, ux, site }) => {
  win.setBounds({ x: 50, y: 60, width: 810, height: 590 });
  win.showInactive();
  const first = tab();
  const state = () => ux(`(() => {
    const button = document.querySelector('.tab-select');
    const slot = button.querySelector('.tab-icon');
    const icon = slot.querySelector(':not([hidden])');
    const ring = getComputedStyle(slot, '::after');
    return { loading: button.ariaBusy, width: icon.getBoundingClientRect().width,
      cursor: getComputedStyle(button).cursor, left: button.querySelector('.tab-name').getBoundingClientRect().left,
      spinner: ring.animationName, rotation: ring.rotate, visible: ring.content !== 'none',
      reduced: matchMedia('(prefers-reduced-motion: reduce)').matches, image: icon.tagName === 'IMG' };
  })()`);
  const busy = async () => {
    await until(async () => {
      const status = await state();
      return status.loading === 'true' && status.visible && status.width < 12;
    }, 'shrunken loading icon');
    const status = await state();
    assert.equal(status.cursor, 'pointer');
    if (!status.reduced) {
      assert.equal(status.spinner, 'tab-spin');
      await until(async () => (await state()).rotation !== status.rotation, 'rotating tab ring');
    }
    return status;
  };
  act('navigate', site + '/loading-tab');
  const initial = await busy();
  await until(async () => !first.loading && (await state()).image, 'site favicon after first load');
  await until(async () => (await state()).width === 14);
  assert.equal((await state()).left, initial.left);
  act('reload');
  const reload = await busy();
  assert.ok(reload.image, 'use the known favicon on reload');
  assert.equal(reload.left, initial.left);
  act('new');
  await until(() => ux('document.querySelectorAll(".tab").length === 2'));
  assert.equal((await state()).loading, 'true');
  assert.equal(await ux('document.querySelector(".tab.active .tab-select").ariaBusy'), 'false');
  await until(async () => !(await state()).visible && (await state()).width === 14, 'background ring clears');
  act('select', first.id);
  act('reload-hard');
  await busy();
  act('reload');
  await until(async () => !first.loading && !(await state()).visible, 'stopping reload clears ring');
};

checks[65] = async ({ b, settings, tab, click, act, settingsPage }) => {
  const site = 'https://paper-browser.com/';
  b.browsing.protocol.handle('https', () => new Response('<title>Paper website</title>',
    { headers: { 'Content-Type': 'text/html' } }));
  const about = await settings('about');
  const original = tab().id;
  for (const middle of [false, true]) {
    assert.equal(await about('document.getElementById("paper-website").href'), site);
    if (middle) await about('document.getElementById("paper-website").dispatchEvent(new MouseEvent("auxclick", {button: 1, cancelable: true}))');
    else await click(about, '#paper-website');
    await until(() => tab().id !== original && tab().url === site && tab().committed, 'website in a new Paper tab');
    act('close');
    await until(() => tab().id === original && settingsPage()?.getURL() === 'paper://settings/about', 'About tab preserved');
  }
};

checks[66] = async ({ act, dialogs, site, nav }) => {
  await nav(site + '/popup-motion');
  for (const [trigger, heading] of [['connection', 'Site information'], ['extension-menu', 'Paper menu'], ['menu', 'Paper menu']]) {
    act(trigger, 8);
    await dialogs.waitForDialog(heading);
    const page = dialogs.view().webContents;
    // The regression window sits off screen. Let its compositor run while timing the fades.
    page.setBackgroundThrottling(false);
    const run = source => page.executeJavaScript(source);
    const reduced = await run('matchMedia("(prefers-reduced-motion: reduce)").matches');
    assert.equal(await run('current.toolbarButton'), trigger);
    if (!reduced) {
      assert.deepEqual(await run('fade.effect.getKeyframes().map(frame => Number(frame.opacity))'), [0, 1]);
      await until(() => run('fade.playState === "finished"'), 'menu fade in');
    }
    assert.equal(await run('getComputedStyle(sheet).opacity'), '1');
    if (trigger === 'connection') await dialogs.escape();
    else if (trigger === 'extension-menu') await dialogs.clickOutside(4, 4);
    else {
      act('dismiss-toolbar-popup');
      await until(() => !dialogs.view(), 'toolbar dismissal');
    }
    assert.equal(await run('sheet.open'), false);
    if (!reduced) assert.deepEqual(await run('fade.effect.getKeyframes().map(frame => Number(frame.opacity))'), [1, 0]);
  }
  act('menu');
  await dialogs.waitForDialog('Paper menu');
  act('dismiss-toolbar-popup');
  act('connection');
  await dialogs.waitForDialog('Site information');
  await wait(240);
  assert.equal(await dialogs.view().webContents.executeJavaScript('sheet.open && !sheet.inert'), true,
    'an earlier close never dismisses a new popup');
  await dialogs.escape();
};

checks[67] = async ({ b, win, tab, nav, page, js }) => {
  const { Permissions } = require('../src/permissions.cjs');
  const origin = 'https://copy.test';
  const url = origin + '/buttons';
  const write = 'clipboard-sanitized-write';
  const details = { isMainFrame: true, requestingUrl: url };
  b.browsing.protocol.handle('https', () => new Response(`<!doctype html>
    <button id="plain">Copy text</button><button id="rich">Copy formatted</button>
    <script>
      plain.onclick = () => navigator.clipboard.writeText('Paper test').catch(() => {});
      rich.onclick = () => navigator.clipboard.write([new ClipboardItem({
        'text/plain': 'Paper test', 'text/html': '<strong>Paper test</strong>'
      })]).catch(() => {});
    </script>`, { headers: { 'Content-Type': 'text/html' } }));
  await nav(url);
  win.focus();
  page().focus();
  await until(() => page().isFocused() && win.isFocused(), 'focused clipboard fixture');
  const policy = new Permissions();
  const active = tab();
  assert.equal(await policy.request(active, write, details), true);
  assert.equal(await policy.request(active, write, { ...details, isMainFrame: false }), false);
  assert.equal(await policy.request(active, write, { ...details, requestingUrl: 'https://other.test/' }), false);
  assert.equal(await policy.request({ ...active, isForeground: () => false }, write, details), false);
  assert.equal(await policy.request({ ...active, url: 'http://copy.test/' }, write,
    { ...details, requestingUrl: 'http://copy.test/' }), false);
  assert.equal(policy.check(active, 'clipboard-read', origin, details), false);
  assert.equal(await js('navigator.permissions.query({name:"clipboard-write"}).then(p => p.state)'), 'granted');

  // Observe real Chromium requests, then stop before the OS clipboard is changed.
  const request = Permissions.prototype.request;
  const decisions = [];
  try {
    Permissions.prototype.request = async function (target, name, info) {
      if (name === write) decisions.push(await request.call(this, target, name, info));
      return false;
    };
    for (const button of ['plain', 'rich']) {
      await js('document.getElementById("' + button + '").click()');
      await until(() => decisions.length, 'Chromium clipboard write');
      assert.equal(decisions.shift(), true);
    }
  } finally {
    Permissions.prototype.request = request;
  }
  assert.equal(active.settings.permissions?.[origin]?.clipboard, undefined);
  win.webContents.focus();
  assert.equal(await policy.request(active, write, details), false);
};

checks[68] = async ({ act, ux, win }) => {
  const { screen } = require('electron');
  const hitTest = process.platform === 'win32' && require('koffi').load('user32.dll')
    .func('intptr_t __stdcall SendMessageW(uintptr_t hwnd, uint32_t message, uintptr_t wparam, intptr_t lparam)');
  win.webContents.setBackgroundThrottling(false);
  for (let i = 0; i < 20; i++) act('new');
  if (hitTest) {
    const { x, y } = screen.getPrimaryDisplay().workArea;
    win.setPosition(x + 12, y + 50);
  }
  for (const width of [1000, 640, 760]) {
    win.setContentSize(width, 540);
    await until(async () => {
      const gap = await ux(`(() => {
        const strip = document.getElementById('tabs');
        const plus = document.getElementById('new-tab').getBoundingClientRect();
        const bar = document.querySelector('.tabbar');
        const right = innerWidth - parseFloat(getComputedStyle(bar).paddingRight);
        if (strip.scrollWidth <= strip.clientWidth || document.elementFromPoint(right - 20, 17) !== bar) return;
        return { width: innerWidth, start: plus.right, end: right };
      })()`);
      if (!gap || gap.width !== width || gap.end - gap.start < 39.5) return false;
      if (!hitTest) return true;
      // WM_NCHITTEST must report a caption across the gap and a client area on the button.
      const handle = win.getNativeWindowHandle().readBigUInt64LE();
      const bounds = win.getContentBounds();
      const at = offset => {
        const point = screen.dipToScreenPoint({ x: Math.round(bounds.x + gap.start + offset), y: bounds.y + 17 });
        return Number(hitTest(handle, 0x84, 0, ((point.y & 65535) << 16) | (point.x & 65535)));
      };
      return at(-14) === 1 && [3, 20, 37].every(offset => at(offset) === 2);
    }, 'draggable window gap at width ' + width);
  }
};

// Run in Node. A separate Electron process for each case keeps profiles and windows isolated.
if (require.main === module && !process.versions.electron) {
  const { spawnSync } = require('node:child_process');
  const os = require('node:os');
  const cases = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(checks);
  const failures = [];
  for (const id of cases) {
    assert.ok(Object.hasOwn(checks, id), 'Unknown browser regression ' + id);
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-check-'));
    try {
      const result = spawnSync(require('electron'), ['.', '--paper-smoke-test'], {
        cwd: path.resolve(__dirname, '..'), windowsHide: true, timeout: 90_000, encoding: 'utf8',
        env: { ...process.env, PAPER_CHECK: id, TEMP: scratch, TMP: scratch, TMPDIR: scratch },
      });
      if (result.status !== 0 || !result.stdout?.includes('Passed browser regression ' + id)) {
        failures.push(id);
        console.error('Failed browser regression ' + id, result.error || '', result.stdout, result.stderr);
      } else console.log('Passed browser regression ' + id);
    } finally {
      fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }
  if (failures.length) throw new Error('Failed browser regressions ' + failures.join(', '));
  console.log('All ' + cases.length + ' browser regressions passed.');
}
