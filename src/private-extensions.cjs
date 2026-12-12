const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { webURL } = require('./urls.cjs');

// Electron cannot load native extensions into an in-memory session. Only run
// explicit static declarations, with no link back to the normal extension host.
const pattern = /^(https?|\*):\/\/(\*|(?:\*\.)?[a-z0-9.-]+)(\/.*)$/;
const supported = value => typeof value === 'string' && (value === '<all_urls>' || pattern.test(value));
function privateSupport({ manifest }) {
  if (manifest.incognito === 'not_allowed') return 'forbidden';
  const scripts = manifest.content_scripts;
  if (!Array.isArray(scripts) || !scripts.length || scripts.length > 64) return 'unsupported';
  for (const script of scripts) {
    if (!Array.isArray(script?.matches) || !script.matches.length || !script.matches.every(supported) ||
        (script.exclude_matches && (!Array.isArray(script.exclude_matches) || !script.exclude_matches.every(supported))) ||
        script.include_globs || script.exclude_globs || script.match_origin_as_fallback ||
        script.match_about_blank || (script.world && script.world !== 'ISOLATED') ||
        (script.js && !Array.isArray(script.js)) || (script.css && !Array.isArray(script.css)) ||
        (!script.js?.length && !script.css?.length)) return 'unsupported';
  }
  return 'content';
}

// Chrome match patterns use '*' as the only wildcard in the path. Match
// literals in order without compiling extension-controlled regular expressions.
function matches(value, url) {
  if (value === '<all_urls>') return true;
  const [, scheme, host, pathname] = pattern.exec(value);
  if (scheme !== '*' && scheme + ':' !== url.protocol) return false;
  if (host !== '*' && host !== url.hostname &&
      !(host.startsWith('*.') && (url.hostname === host.slice(2) || url.hostname.endsWith(host.slice(1))))) return false;
  const actual = url.pathname + url.search;
  const parts = pathname.split('*');
  if (parts.length === 1) return actual === pathname;
  const first = parts.shift(), last = parts.pop();
  if (!actual.startsWith(first) || !actual.endsWith(last)) return false;
  let cursor = first.length;
  for (const part of parts) {
    cursor = actual.indexOf(part, cursor);
    if (cursor < 0) return false;
    cursor += part.length;
  }
  return cursor <= actual.length - last.length;
}

function scriptsFor(entries, address, mainFrame) {
  const url = webURL(address);
  if (!url || ['chromewebstore.google.com', 'chrome.google.com'].includes(url.hostname.replace(/\.+$/, ''))) return [];
  const result = [];
  for (const { scripts, world } of entries) {
    for (const script of scripts) {
      if (!mainFrame && !script.all_frames) continue;
      if (script.matches.some(value => matches(value, url)) &&
          !script.exclude_matches?.some(value => matches(value, url))) {
        result.push({ world, css: script.css, js: script.js, when: script.run_at });
      }
    }
  }
  return result;
}

async function readContent(extension) {
  if (privateSupport(extension) !== 'content') throw new Error('Unsupported extension.');
  const root = await fs.realpath(extension.path);
  let remaining = 2 * 1024 * 1024;
  const read = async (files = []) => {
    const result = [];
    for (const file of files) {
      if (typeof file !== 'string' || file.split('/').some(part => !part || part === '..' || /[:\\\0]/.test(part))) {
        throw new Error('Invalid extension path.');
      }
      const source = await fs.realpath(path.join(root, file));
      const relative = path.relative(root, source);
      if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('Invalid extension path.');
      const stat = await fs.stat(source);
      if (!stat.isFile() || stat.size > remaining) throw new Error('Invalid extension resource.');
      const bytes = await fs.readFile(source);
      remaining -= bytes.length;
      if (remaining < 0) throw new Error('Invalid extension resource.');
      result.push(bytes.toString('utf8'));
    }
    return result;
  };
  const scripts = [];
  for (const script of extension.manifest.content_scripts) {
    scripts.push({ ...script, css: await read(script.css), js: await read(script.js) });
  }
  const digest = createHash('sha256').update(JSON.stringify([extension.id, root, extension.version, scripts])).digest('hex');
  return { scripts, digest };
}

class PrivateExtensions {
  #active = new Map();
  #preloads = new WeakMap();
  #nextWorld = 2000;

  constructor(sessions) { this.sessions = sessions; }
  has(id) { return this.#active.has(id); }

  async restore(extension, approval) {
    if (!approval) return;
    const content = await readContent(extension).catch(() => null);
    if (content?.digest === approval) this.set(extension.id, content);
  }

  configure(session) {
    const current = this.#preloads.get(session);
    if (!current && this.#active.size && session.storagePath === null) {
      const token = session.registerPreloadScript({ type: 'frame', matches: ['http://*/*', 'https://*/*'],
        filePath: path.join(__dirname, 'private-content-preload.cjs') });
      this.#preloads.set(session, token);
    } else if (current && !this.#active.size) {
      session.unregisterPreloadScript(current);
      this.#preloads.delete(session);
    }
  }

  set(id, content) {
    if (content) this.#active.set(id, { scripts: content.scripts, world: this.#nextWorld++ });
    else if (!this.#active.delete(id)) return;
    for (const session of this.sessions()) this.configure(session);
  }

  forFrame(event, tab) {
    const frame = event.senderFrame;
    if (!tab?.privateMode || tab.source || !this.#preloads.has(event.sender.session) ||
        !frame || frame.detached || frame.top !== event.sender.mainFrame) return [];
    return scriptsFor(this.#active.values(), frame.url, frame === frame.top);
  }
}

module.exports = { PrivateExtensions, privateSupport, readContent, scriptsFor };
