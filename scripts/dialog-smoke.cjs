function dialogChecks(window, until) {
  const view = () => window.contentView.children.find((child) =>
    child.webContents?.getURL().endsWith('/dialog.html'));

  async function waitForDialog(title) {
    let active;
    await until(async () => {
      active = view();
      return active && active.webContents.executeJavaScript(
        'document.querySelector("dialog")?.open && document.querySelector("h1").textContent === ' + JSON.stringify(title),
      );
    }, title + ' inside the main window');
    return active.webContents.executeJavaScript(`({
      detail: document.querySelector('#sheet-detail').textContent,
      message: document.querySelector('#sheet-message').textContent,
      rows: Object.fromEntries([...document.querySelectorAll('#sheet-rows dt')].map((label) =>
        [label.textContent, label.nextElementSibling.textContent])),
      focused: document.activeElement.textContent,
    })`);
  }

  async function respond(label) {
    await view().webContents.executeJavaScript(
      '[...document.querySelectorAll("#sheet-actions button")].find((button) => button.textContent === ' +
      JSON.stringify(label) + ').click()',
    );
    await until(() => !view(), 'in-window panel closed');
  }

  return { waitForDialog, respond, view };
}

module.exports = { dialogChecks };
