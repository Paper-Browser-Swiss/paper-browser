const assert = require('node:assert/strict');
const { X509Certificate } = require('node:crypto');
const https = require('node:https');
const { setTimeout: wait } = require('node:timers/promises');
const { testCertificate } = require('./password-smoke.cjs');

async function runVideoFilterChecks({ activeTab, until, navigate, click, tabCount, toggleSite }) {
  const window = activeTab().owner();
  const wasVisible = window.isVisible();
  const wasOnTop = window.isAlwaysOnTop();
  const browser = activeTab().view.webContents.session;
  const host = 'm.youtube.com';
  const fixture = await testCertificate([host]);
  const fingerprint = new X509Certificate(fixture.cert).fingerprint256;
  const received = [];
  const titleRequests = [];
  const firstId = 'AbCdEf01234';
  const nextId = 'AbCdEf01235';
  const cardId = 'AbCdEf01236';
  const missingId = 'AbCdEf01237';
  const originalTrack = '251;' + Buffer.from('acont\x12\x08original').toString('base64');
  const dubbedTrack = '251;' + Buffer.from('acont\x12\x0bdubbed-auto').toString('base64');
  const server = https.createServer(fixture, (request, response) => {
    received.push(request.url);
    response.setHeader('Cache-Control', 'no-store');
    const target = new URL(request.url, 'https://' + host);
    if (target.pathname === '/oembed') {
      const video = new URL(target.searchParams.get('url')).searchParams.get('v');
      titleRequests.push({ video, cookie: request.headers.cookie, referrer: request.headers.referer });
      response.setHeader('Content-Type', 'application/json');
      if (video === missingId) { response.writeHead(401); response.end('{}'); return; }
      response.end(JSON.stringify({ title: 'Original title ' + video }));
      return;
    }
    if (request.url.endsWith('.js')) {
      response.setHeader('Content-Type', 'text/javascript');
      response.end('');
      return;
    }
    response.setHeader('Content-Type', 'text/html');
    response.setHeader('Set-Cookie', 'language-fixture=1; Secure');
    response.end(`<!doctype html><title>Translated title</title>
      <style>yt-formatted-string[is-empty] { display:none }</style>
      <ytd-watch-flexy video-id="${target.searchParams.get('v') || firstId}">
        <ytd-watch-metadata><h1><yt-formatted-string>Translated title</yt-formatted-string></h1></ytd-watch-metadata>
      </ytd-watch-flexy>
      <a id="video-title" href="/watch?v=${cardId}"><span class="ytAttributedStringHost">Translated recommendation</span></a>
      <div id="movie_player"></div><script>
      window.ytInitialPlayerResponse = { adPlacements: [1], playerAds: [2], adSlots: [3], videoDetails: 'test clip' };
      window.initialPlayer = JSON.stringify(window.ytInitialPlayerResponse);
      window.decodedPlayer = JSON.stringify(JSON.parse('{"adPlacements":[1],"videoDetails":"test clip"}'));
      const player = document.getElementById('movie_player');
      window.heading = document.querySelector('h1 yt-formatted-string');
      window.titleNode = heading.firstChild;
      window.cardNode = document.querySelector('#video-title span');
      const tracks = [{ id: ${JSON.stringify(dubbedTrack)} }, { id: ${JSON.stringify(originalTrack)} }];
      let currentAudio = tracks[0];
      let playingId = ${JSON.stringify(target.searchParams.get('v') || firstId)};
      player.getAudioTrack = () => currentAudio;
      player.getAvailableAudioTracks = () => tracks;
      player.getVideoData = () => ({ video_id: playingId });
      player.setAudioTrack = (track) => { currentAudio = track; };
      window.chooseDub = () => player.setAudioTrack(tracks[0]);
      window.changeVideo = (id) => {
        history.pushState(null, '', '/watch?v=' + id);
        playingId = id;
        window.chooseDub();
        document.title = 'New translated title';
        document.dispatchEvent(new Event('yt-navigate-finish'));
      };
      window.finishVideo = () => {
        document.querySelector('ytd-watch-flexy').setAttribute('video-id', playingId);
        heading.textContent = 'New translated title';
        heading.removeAttribute('is-empty');
      };
      </script><script src="/player.js"></script>`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  browser.setCertificateVerifyProc(({ hostname, certificate }, decide) => {
    const matches = hostname === host && new X509Certificate(certificate.data).fingerprint256 === fingerprint;
    decide(matches ? 0 : -3);
  });
  const watch = (id) => 'https://' + host + ':' + server.address().port + '/watch?v=' + id;
  let url = watch(firstId);
  const loaded = () => activeTab().url === url && activeTab().committed && !activeTab().loading;
  const inspect = (script) => activeTab().view.webContents.executeJavaScript(script);
  async function playerData() {
    const page = activeTab().view.webContents;
    return page.executeJavaScript('[JSON.parse(window.initialPlayer), JSON.parse(window.decodedPlayer)]');
  }
  try {
    window.show();
    window.setAlwaysOnTop(true);
    window.moveTop();
    await click('#new-tab');
    await until(() => tabCount(3), 'new video-filter fixture tab');
    await navigate(url);
    await until(loaded, 'video-filter fixture');
    await until(() => inspect("document.visibilityState === 'visible'"), 'visible recommendations in the fixture window');
    assert.deepEqual(await playerData(), [{ videoDetails: 'test clip' }, { videoDetails: 'test clip' }]);
    assert.ok(received.includes('/player.js'));
    await until(() => inspect(`document.title === 'Original title ${firstId} - YouTube' &&
      document.querySelector('h1').textContent === 'Original title ${firstId}'`), 'original watch title');
    await until(() => inspect(`document.getElementById('video-title').textContent === 'Original title ${cardId}'`),
      'original visible recommendation');
    assert.ok(await inspect('titleNode.isConnected && cardNode.isConnected'), 'keep the text and card elements YouTube manages');
    await until(() => inspect(`document.getElementById('movie_player').getAudioTrack().id === ${JSON.stringify(originalTrack)}`),
      'original audio track');
    assert.ok(titleRequests.every(({ cookie, referrer }) => !cookie && !referrer), 'title lookups omit cookies and referrers');

    await inspect("window.chooseDub(); document.dispatchEvent(new Event('yt-player-updated'));");
    await wait(350);
    assert.equal(await inspect("document.querySelector('#movie_player').getAudioTrack().id"), dubbedTrack,
      'a manual audio choice remains available');
    // A clicked recommendation already has a cached title. YouTube advances
    // the URL first, then reuses the previous watch heading for the new video.
    await inspect('window.changeVideo(' + JSON.stringify(cardId) + ')');
    await wait(420);
    assert.equal(await inspect('heading.innerText'), 'Original title ' + firstId, 'leave the outgoing heading alone');
    await inspect('finishVideo()');
    await until(() => inspect(`heading.innerText === 'Original title ${cardId}'`), 'cached watch title');
    await inspect("heading.setAttribute('is-empty','')");
    await until(() => inspect("heading.getBoundingClientRect().height > 0"), 'populated heading stays visible');
    await inspect('window.changeVideo(' + JSON.stringify(missingId) + '); finishVideo()');
    await until(() => titleRequests.some(item => item.video === missingId), 'unavailable title');
    await wait(350);
    assert.equal(await inspect('heading.innerText'), 'New translated title', 'keep YouTube fallback on lookup failure');
    await inspect('window.changeVideo(' + JSON.stringify(nextId) + '); finishVideo()');
    url = watch(nextId);
    await until(() => inspect(`document.title === 'Original title ${nextId} - YouTube' && heading.innerText === 'Original title ${nextId}' &&
      document.getElementById('movie_player').getAudioTrack().id === ${JSON.stringify(originalTrack)}`),
      'original language after YouTube navigates within its page');

    const titleRequestCount = titleRequests.length;
    activeTab().settings.originalVideoTitles = false;
    url = watch(firstId);
    await navigate(url);
    await until(loaded, 'video with title lookups disabled');
    await wait(450);
    assert.equal(titleRequests.length, titleRequestCount);
    assert.equal(await inspect('document.title'), 'Translated title');
    assert.deepEqual(await playerData(), [{ videoDetails: 'test clip' }, { videoDetails: 'test clip' }]);
    activeTab().settings.originalVideoTitles = true;
    toggleSite(activeTab());
    await until(loaded, 'YouTube site exception');
    assert.deepEqual(await playerData(), [
      { adPlacements: [1], playerAds: [2], adSlots: [3], videoDetails: 'test clip' },
      { adPlacements: [1], videoDetails: 'test clip' },
    ]);
    await wait(350);
    assert.equal(await inspect('document.title'), 'Translated title');
    assert.equal(await inspect("document.querySelector('#movie_player').getAudioTrack().id"), dubbedTrack);
    assert.equal(titleRequests.length, titleRequestCount);
    toggleSite(activeTab());
    await until(loaded, 'restored YouTube Shields');
    assert.deepEqual(await playerData(), [{ videoDetails: 'test clip' }, { videoDetails: 'test clip' }]);
    await until(() => inspect(`document.title === 'Original title ${firstId} - YouTube' &&
      document.getElementById('movie_player').getAudioTrack().id === ${JSON.stringify(originalTrack)}`),
      'original language resumes with protection');
    await click('.tab.active .tab-close');
    await until(() => tabCount(2), 'closed video-filter fixture');
  } finally {
    window.setAlwaysOnTop(wasOnTop);
    if (!wasVisible) window.hide();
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
