const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const homeURL = 'paper://start/';
const limit = 5 * 1024 * 1024;
const headers = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-DNS-Prefetch-Control': 'off',
  'Content-Security-Policy': "sandbox allow-scripts; default-src 'none'; base-uri 'none'; form-action 'none'; " +
    "frame-ancestors 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:",
};

async function readHTML(file) {
  if (!/\.html?$/i.test(file)) throw new Error('Invalid file type');
  const handle = await fs.open(file, 'r');
  try {
    const info = await handle.stat();
    if (!info.isFile() || !info.size || info.size > limit) throw new Error('Invalid size');
    const data = Buffer.alloc(info.size);
    const { bytesRead } = await handle.read(data);
    if (bytesRead !== info.size || data.includes(0)) throw new Error('Invalid data');
    const text = new TextDecoder('utf-8', { fatal: true }).decode(data);
    if (!/<(?:!doctype\s+html|[a-z][\w-]*)[\s/>]/i.test(text)) throw new Error('Missing markup');
    return text;
  } finally {
    await handle.close();
  }
}

class CustomHome {
  #html;
  #session;
  constructor(file) { this.file = file; }
  get enabled() { return Boolean(this.#html); }
  async load() { this.#html = await readHTML(this.file).catch(() => undefined); }

  async import(source) {
    const html = await readHTML(source);
    const temp = this.file + '.' + randomUUID();
    try {
      await fs.writeFile(temp, html, { flag: 'wx', mode: 0o600 });
      await fs.rename(temp, this.file);
      this.#html = html;
    } finally {
      await fs.unlink(temp).catch(() => {});
    }
  }

  async reset() {
    await fs.rm(this.file, { force: true });
    this.#html = undefined;
  }

  // No browser cookies, extensions, filesystem origin or privileged Paper pages.
  get session() {
    if (this.#session) return this.#session;
    const local = require('electron').session.fromPartition('paper-custom-home', { cache: false });
    local.setPermissionCheckHandler(() => false);
    local.setPermissionRequestHandler((_page, _name, respond) => respond(false));
    local.on('will-download', event => event.preventDefault());
    local.webRequest.onBeforeRequest(({ url, resourceType }, respond) =>
      respond({ cancel: url !== homeURL || resourceType !== 'mainFrame' }));
    local.protocol.handle('paper', request => request.url === homeURL && this.enabled ?
      new Response(this.#html, { headers }) : new Response(null, { status: 404 }));
    this.#session = local;
    return local;
  }
}

module.exports = { CustomHome, homeURL };
