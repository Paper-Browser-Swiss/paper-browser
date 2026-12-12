// Run with Electron from the repository root after compiling the protection lists.
const { app } = require('electron');
const smoke = require('./smoke.cjs');

if (app.isPackaged) throw new Error('Benchmarks require a development checkout');

function measure(operation) {
  const start = performance.now();
  operation();
  return Math.round((performance.now() - start) * 10) / 10;
}

async function benchmark({ window, services }) {
  const startupMs = Math.round(performance.now() - started);
  const { library } = services;
  const url = index => 'https://www.site' + index + '.example/foo/bar';
  library.importBookmarks(Array.from({ length: 2000 }, (_, index) => ({
    title: 'Test bookmark ' + index, url: url(index),
  })));
  library.pages = Array.from({ length: 2500 }, (_, index) => ({
    title: 'Test page ' + index, id: String(index), url: url(index), used: index,
  }));
  library.suggest('si');
  const queries = ['sit', 'site1', 'te', 'ex', 'site5'];
  const suggestionsMs = measure(() => {
    for (let i = 0; i < 100; i++) library.suggest(queries[i % queries.length]);
  });
  const visitsMs = measure(() => {
    for (let i = 0; i < 20; i++) library.visit('https://www.site' + i + '.example/');
  });

  const browser = services.allWindows()[0];
  const ui = window.webContents;
  const send = ui.send;
  let bookmarkRecords = 0;
  let stateMessages = 0;
  ui.send = function (channel, payload, ...rest) {
    if (channel === 'paper:state') {
      stateMessages++;
      bookmarkRecords += payload.bookmarks?.length || 0;
    }
    return send.call(this, channel, payload, ...rest);
  };
  try {
    const publishMs = measure(() => {
      for (let i = 0; i < 40; i++) browser.publish();
    });
    await ui.executeJavaScript('document.title');
    const elapsedMs = Math.round(performance.now() - started);
    console.log(JSON.stringify({ startupMs, suggestionsMs, visitsMs, publishMs, bookmarkRecords, stateMessages, elapsedMs }));
  } finally {
    ui.send = send;
  }
}

// Use Paper's temporary profile and hidden window without running the interaction suite.
smoke.runSmokeTest = benchmark;
process.argv.push('--paper-smoke-test');
const started = performance.now();
require('../src/main.cjs');
