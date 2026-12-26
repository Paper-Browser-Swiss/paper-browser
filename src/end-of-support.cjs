const { translate } = require('./ui/language.js');

async function confirmStartup(dialog, language) {
  const t = key => translate(language, key);
  const { response } = await dialog.showMessageBox({
    type: 'warning',
    title: 'Paper',
    message: t('The Electron version of Paper is no longer maintained'),
    detail: t('This version will no longer receive security updates. Stop using it for browsing and switch to a supported browser. You can still open Paper to export your data.'),
    buttons: [t('Exit'), t('Open anyway')],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  });
  return response === 1;
}

module.exports = { confirmStartup };
