const { settingsPage, parseSettingsURL } = require('../src/settings-pages.cjs');

function settingsChecks(window, until) {
  const page = () => window.contentView.children.find((view) => parseSettingsURL(view.webContents?.getURL()))?.webContents;
  const inspect = (source) => page()?.executeJavaScript(source);
  const click = (selector) => inspect('document.querySelector(' + JSON.stringify(selector) + ').click()');
  const visible = (section) => inspect(!section ? 'Boolean(document.querySelector(".settings-pane:not([hidden])"))' :
    'location.href === ' + JSON.stringify(settingsPage(section).url) +
    ' && !document.getElementById(' + JSON.stringify(section) + ').hidden');
  const select = async (section) => {
    await click('[data-section="' + section + '"]');
    await until(() => visible(section), 'settings section ' + section);
  };
  return { page, inspect, click, visible, select };
}

module.exports = { settingsChecks };
