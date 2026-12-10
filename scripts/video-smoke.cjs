const assert = require('node:assert/strict');
const { X509Certificate } = require('node:crypto');
const https = require('node:https');
const { testCertificate } = require('./password-smoke.cjs');

async function runVideoFilterChecks({ activeTab, until, navigate, click, tabCount, toggleSite }) {
  const browser = activeTab().view.webContents.session;
  const host = 'm.youtube.com';
  const fixture = await testCertificate([host]);
  const fingerprint = new X509Certificate(fixture.cert).fingerprint256;
  const received = [];
  const server = https.createServer(fixture, (request, response) => {
    received.push(request.url);
    response.setHeader('Cache-Control', 'no-store');
    if (request.url.endsWith('.js')) {
      response.setHeader('Content-Type', 'text/javascript');
      response.end('');
      return;
    }
    response.setHeader('Content-Type', 'text/html');
    response.end(`<!doctype html><title>Paper video-filter fixture</title><script>
      window.ytInitialPlayerResponse = { adPlacements: [1], playerAds: [2], adSlots: [3], videoDetails: 'test clip' };
      window.initialPlayer = JSON.stringify(window.ytInitialPlayerResponse);
      window.decodedPlayer = JSON.stringify(JSON.parse('{"adPlacements":[1],"videoDetails":"test clip"}'));
      </script><script src="/player.js"></script>`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  browser.setCertificateVerifyProc(({ hostname, certificate }, decide) => {
    const matches = hostname === host && new X509Certificate(certificate.data).fingerprint256 === fingerprint;
    decide(matches ? 0 : -3);
  });
  const url = 'https://' + host + ':' + server.address().port + '/watch?test=fixture';
  const loaded = () => activeTab().url === url && activeTab().committed && !activeTab().loading;
  async function playerData() {
    const page = activeTab().view.webContents;
    return page.executeJavaScript('[JSON.parse(window.initialPlayer), JSON.parse(window.decodedPlayer)]');
  }
  try {
    await click('#new-tab');
    await until(() => tabCount(3), 'new video-filter fixture tab');
    await navigate(url);
    await until(loaded, 'video-filter fixture');
    assert.deepEqual(await playerData(), [{ videoDetails: 'test clip' }, { videoDetails: 'test clip' }]);
    assert.ok(received.includes('/player.js'));

    toggleSite(activeTab());
    await until(loaded, 'YouTube site exception');
    assert.deepEqual(await playerData(), [
      { adPlacements: [1], playerAds: [2], adSlots: [3], videoDetails: 'test clip' },
      { adPlacements: [1], videoDetails: 'test clip' },
    ]);
    toggleSite(activeTab());
    await until(loaded, 'restored YouTube Shields');
    assert.deepEqual(await playerData(), [{ videoDetails: 'test clip' }, { videoDetails: 'test clip' }]);
    await click('.tab.active .tab-close');
    await until(() => tabCount(2), 'closed video-filter fixture');
    console.log('YouTube filter fixture verified document-start player rules, ordinary player loading, and the site exception.');
  } finally {
    browser.setCertificateVerifyProc(null);
    server.closeAllConnections();
    server.close();
  }
}

async function runLiveYouTubeCheck({ window, activeTab, until, navigate, click, tabCount }) {
  const url = new URL(process.env.PAPER_SMOKE_YOUTUBE_URL);
  assert.equal(url.origin + url.pathname, 'https://www.youtube.com/watch');
  await click('#new-tab');
  await until(() => tabCount(3), 'new YouTube tab');
  const tab = activeTab();
  await navigate(url.href);
  await until(() => tab.view, 'YouTube tab content');
  const page = tab.view.webContents;
  window.show();
  page.focus();
  try {
    await until(() => tab.committed && new URL(tab.url).hostname.endsWith('youtube.com'), 'live YouTube page');
    await until(() => page.executeJavaScript(`(() => {
      const reject = [...document.querySelectorAll('button')].find((button) =>
        /^(reject all|alle ablehnen)$/i.test(button.textContent.trim()));
      if (reject) { reject.click(); return false; }
      return !!document.querySelector('#movie_player video');
    })()`, true).catch(() => false), 'YouTube video player');
    await page.executeJavaScript(`(() => {
      const video = document.querySelector('#movie_player video');
      video.muted = true;
      return video.play().then(() => true, () => false);
    })()`, true);
    await until(() => page.executeJavaScript(`(() => {
      const video = document.querySelector('#movie_player video');
      return video && video.readyState >= 2 && video.currentTime > 0.1 &&
        !document.getElementById('movie_player').classList.contains('ad-showing');
    })()`), 'actual YouTube video playback');
    const point = await page.executeJavaScript(`(() => {
      window.paperTestClicks = [];
      for (const type of ['click', 'dblclick', 'fullscreenchange', 'fullscreenerror']) {
        document.addEventListener(type, (event) => window.paperTestClicks.push([type, event.composedPath().slice(0, 5).map((node) =>
          [node.tagName, node.id, node.className?.toString()]), event.detail]), true);
      }
      const rect = document.getElementById('movie_player').getBoundingClientRect();
      return { x: Math.round(rect.x + rect.width * 0.32), y: Math.round(rect.y + rect.height * 0.4) };
    })()`);
    for (const clickCount of [1, 2]) {
      await page.debugger.sendCommand('Input.dispatchMouseEvent', { ...point, type: 'mousePressed', button: 'left', clickCount });
      await page.debugger.sendCommand('Input.dispatchMouseEvent', { ...point, type: 'mouseReleased', button: 'left', clickCount });
    }
    await until(() => window.isFullScreen() && tab.view.getBounds().y === 0, 'live YouTube double-click fullscreen');
    page.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    page.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    await until(() => !window.isFullScreen() && tab.view.getBounds().y === 76, 'live YouTube Escape exits fullscreen');
    console.log('Live YouTube video played and entered fullscreen on a player double-click.');
  } catch (error) {
    const details = await page.executeJavaScript(`(() => {
      const video = document.querySelector('#movie_player video');
      return { title: document.title, player: document.querySelector('.ytp-error')?.textContent?.trim().slice(0, 200),
        state: document.querySelector('#movie_player')?.getPlayerState?.(),
        ad: document.querySelector('#movie_player')?.classList.contains('ad-showing'),
        clicks: window.paperTestClicks,
        video: video && { ready: video.readyState, paused: video.paused, time: video.currentTime } };
    })()`).catch(() => null);
    throw new Error(error.message + ' ' + JSON.stringify(details));
  } finally {
    window.hide();
  }
  await click('.tab.active .tab-close');
  await until(() => tabCount(2), 'closed live YouTube tab');
}

module.exports = { runLiveYouTubeCheck, runVideoFilterChecks };
