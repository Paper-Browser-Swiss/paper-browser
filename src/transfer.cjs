const fs = require('node:fs/promises');
const { dialog } = require('electron');

const LIMIT = 12 * 1024 * 1024;

async function chooseText(window, extensions, label = 'Browser data') {
  const result = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: [{ name: label, extensions }] });
  if (result.canceled || !result.filePaths[0] || window.isDestroyed()) return;
  const file = result.filePaths[0];
  if ((await fs.stat(file)).size > LIMIT) throw new Error('Choose a browser export under 12 MB.');
  return { file, text: await fs.readFile(file, 'utf8') };
}

async function saveText(window, name, text) {
  const result = await dialog.showSaveDialog(window, { defaultPath: name });
  if (result.canceled || !result.filePath || window.isDestroyed()) return false;
  await fs.writeFile(result.filePath, text, { mode: 0o600 });
  return true;
}

function readBookmarks(text) {
  const { parse } = require('parse5');
  const records = [];
  const content = (node) => (node.childNodes || []).map((child) => child.value ?? content(child)).join('');
  function visit(node, folder = '', depth = 0) {
    if (depth > 40 || records.length >= 2000) return;
    let next = folder;
    for (const child of node.childNodes || []) {
      if (child.tagName === 'h3') { next = [folder, content(child)].filter(Boolean).join(' / '); continue; }
      if (child.tagName === 'a') {
        const url = child.attrs.find(({ name }) => name === 'href')?.value;
        if (url) records.push({ url, title: content(child), folder });
      } else visit(child, child.tagName === 'dl' ? next : folder, depth + 1);
      if (records.length >= 2000) return;
    }
  }
  visit(parse(text));
  return records;
}

function writeBookmarks(items) {
  const escape = (text) => String(text).replaceAll('&', '&amp;').replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const list = (entries) => entries.map(({ url, title }) => '<DT><A HREF="' + escape(url) + '">' + escape(title) + '</A>').join('\n');
  const folders = new Set(items.map(({ folder }) => folder).filter(Boolean));
  const groups = [...folders].map((folder) => `<DT><H3>${escape(folder)}</H3>\n<DL><p>\n${list(items.filter((item) => item.folder === folder))}\n</DL><p>`);
  return '<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>Bookmarks</TITLE>\n' +
    '<H1>Bookmarks</H1>\n<DL><p>\n' + [list(items.filter(({ folder }) => !folder)), ...groups].join('\n') + '\n</DL><p>\n';
}

function readLogins(text, file) {
  if (file.toLowerCase().endsWith('.json')) {
    const value = JSON.parse(text);
    if (value?.version !== 1 || !Array.isArray(value.logins)) throw new Error('Choose a Paper password export or a browser CSV.');
    return value.logins;
  }
  const { parse: parseCSV } = require('csv-parse/sync');
  return parseCSV(text, { bom: true, columns: (columns) => columns.map((name) => name.toLowerCase().trim()), skip_empty_lines: true,
    max_record_size: 32_768 }).map(({ url, origin, username, password }) => ({ origin: origin || url, username, password }));
}

module.exports = { chooseText, saveText, readBookmarks, writeBookmarks, readLogins };
