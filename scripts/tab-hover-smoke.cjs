const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { webContents } = require('electron');
const { setTimeout: wait } = require('node:timers/promises');

async function checkTabHover({ services, site, until, artifacts }) {
  const backgroundURL = site + '/tab-hover-title';
  const browser = await services.open({ hidden: true, tabs: [site, backgroundURL, ''], activeIndex: 0 });
  const { window } = browser;
  const ui = window.webContents;
  const card = () => window.contentView.children.find((view) => view.webContents?.getURL().endsWith('/tab-card.html'));
  const move = (x, y) => ui.sendInputEvent({ type: 'mouseMove', x, y });
  const point = (index) => ui.executeJavaScript(`(() => {
    const rect = document.querySelectorAll('.tab-select')[${index}].getBoundingClientRect();
    return [Math.round(rect.left + 24), Math.round(rect.top + 12)];
  })()`);
  try {
    window.show();
    window.focus();
    await until(() => window.isFocused() && browser.activeTab()?.committed, 'the tab hover fixture is focused');
    const active = browser.activeTab();
    const background = () => [...services.guests.values()].find((tab) => tab.url === backgroundURL && tab.committed && !tab.loading);
    await until(background, 'the background tab is loaded');
    const title = 'Reading a long title in Paper · '.repeat(10) + 'The final words';
    const guest = background().view.webContents;
    await guest.executeJavaScript('document.title = ' + JSON.stringify(title));
    await until(() => guest.getTitle() === title, 'untruncated website title');
    active.view.webContents.focus();
    move(10, 53);
    move(...await point(1));
    await until(() => card()?.webContents.executeJavaScript('document.querySelector("#title").textContent === ' +
      JSON.stringify(title)), 'hovering a background tab shows its complete title');
    const details = (id) => card().webContents.executeJavaScript('document.getElementById(' + JSON.stringify(id) + ').textContent');
    assert.equal(await details('memory-label'), 'Estimated tab RAM');
    assert.match(await details('memory-value'), /^[1-9][\d.,]* (?:MB|GB)$/);
    const bounds = card().getBounds();
    assert.equal(bounds.y, 34);
    assert.ok(bounds.height > 80 && bounds.x + bounds.width <= window.getContentSize()[0]);
    assert.equal(browser.activeTab(), active);
    assert.equal(webContents.getFocusedWebContents(), active.view.webContents, 'hovering preserves webpage focus');
    if (process.env.PAPER_SMOKE_TAB_CARD_PREVIEW === '1') {
      await fs.writeFile(path.join(artifacts, 'tab-card-preview.png'), (await card().webContents.capturePage()).toPNG());
    }
    move(...await point(2));
    await until(() => card()?.webContents.executeJavaScript('document.querySelector("#memory-label").textContent === "Shared browser RAM"'),
      'New Tab identifies shared browser memory');
    assert.equal(await details('title'), 'New tab');
    const close = await ui.executeJavaScript(`(() => {
      const rect = document.querySelectorAll('.tab-close')[2].getBoundingClientRect();
      return [Math.round(rect.left + rect.width / 2), Math.round(rect.top + rect.height / 2)];
    })()`);
    const shown = card();
    move(...close);
    await wait(300);
    assert.equal(card(), shown, 'the close button is still part of the hovered tab');
    move(...await point(1));
    await until(() => card() && details('title').then(value => value === title), 'return to the neighboring tab');
    await wait(600);
    assert.equal(card(), shown, 'the neighboring tab keeps the card while the pointer rests');
    assert.equal(await details('title'), title);
    assert.match(await details('memory-value'), /^[1-9][\d.,]* (?:MB|GB)$/);
    active.view.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    await until(() => !card(), 'Escape dismisses the card while the page has focus');
    move(20, 55);
    move(...await point(0));
    await until(() => Boolean(card()), 'hovering again after dismissal');
    move(20, 55);
    await until(() => !card(), 'leaving the strip dismisses the card');
    console.log('Tab hover verified the complete background title, measured RAM, shared browser memory, focus and dismissal.');
  } finally {
    window.close();
  }
}

module.exports = { checkTabHover };
