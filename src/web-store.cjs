const fs = require('node:fs/promises');
const { createWriteStream } = require('node:fs');
const { createHash, createPublicKey, verify } = require('node:crypto');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const { webURL } = require('./urls.cjs');
const { fetchAsset } = require('./network-asset.cjs');

const WEB_STORE = 'https://chromewebstore.google.com';
const STORE_HOSTS = new Set(['clients2.google.com', 'clients2.googleusercontent.com']);
const ID = /^[a-p]{32}$/;
const SIGNING_CONTEXT = Buffer.from('CRX3 SignedData\0');
// SHA-256 of Chromium's production Chrome Web Store publisher key.
const PUBLISHER_KEY = '61f7f2a6bfcf74cd0bc1fe2497cc9b04254c658f79f2145392867ea8366367cf';

function storeExtensionId(address) {
  const url = typeof address === 'string' && webURL(address);
  return url?.origin === WEB_STORE && /^\/detail\/(?:[^/]+\/)?([a-p]{32})\/?$/.exec(url.pathname)?.[1] || '';
}

function extensionAccess(manifest) {
  const values = (array) => Array.isArray(array) ? array.filter((value) => typeof value === 'string') : [];
  const scripts = Array.isArray(manifest.content_scripts) ? manifest.content_scripts : [];
  const required = values(manifest.permissions);
  const isSite = (value) => value === '<all_urls>' || value.includes('://');
  return {
    permissions: [...new Set(required.filter((value) => !isSite(value)))],
    sites: [...new Set([...required.filter(isSite), ...values(manifest.host_permissions),
      ...scripts.flatMap((script) => values(script?.matches))])],
    optional: [...new Set([...values(manifest.optional_permissions), ...values(manifest.optional_host_permissions)])],
  };
}

function crxFields(bytes) {
  const fields = new Map();
  let cursor = 0;
  const integer = () => {
    let value = 0;
    for (let shift = 0; cursor < bytes.length && shift <= 28; shift += 7) {
      const byte = bytes[cursor++];
      value += (byte & 127) * 2 ** shift;
      if (byte < 128 && value <= 0xffffffff) return value;
    }
    throw new Error('Invalid extension header.');
  };
  while (cursor < bytes.length) {
    const tag = integer();
    if ((tag & 7) !== 2 || tag < 8) throw new Error('Invalid extension header field.');
    const length = integer();
    const end = cursor + length;
    if (end > bytes.length) throw new Error('Truncated extension header.');
    const field = tag >>> 3;
    if (!fields.has(field)) fields.set(field, []);
    fields.get(field).push(bytes.subarray(cursor, end));
    cursor = end;
  }
  return fields;
}

function only(fields, field) {
  const values = fields.get(field);
  if (values?.length !== 1 || !values[0].length) throw new Error('Missing extension signing information.');
  return values[0];
}

function verifyCRX(bytes, id) {
  if (!ID.test(id) || bytes.length < 12 || bytes.toString('ascii', 0, 4) !== 'Cr24' || bytes.readUInt32LE(4) !== 3) {
    throw new Error('The store did not return a CRX3 extension.');
  }
  const boundary = 12 + bytes.readUInt32LE(8);
  if (boundary > 12 + 256 * 1024 || boundary >= bytes.length) throw new Error('Invalid extension header length.');
  const headers = crxFields(bytes.subarray(12, boundary));
  const signed = only(headers, 10000);
  const expected = Buffer.from(id.replace(/[a-p]/g, (letter) => (letter.charCodeAt(0) - 97).toString(16)), 'hex');
  if (!only(crxFields(signed), 1).equals(expected)) throw new Error('The extension ID did not match the store listing.');

  const size = Buffer.alloc(4);
  size.writeUInt32LE(signed.length);
  const archive = bytes.subarray(boundary);
  const payload = Buffer.concat([SIGNING_CONTEXT, size, signed, archive]);
  let developerKey;
  let published = false;
  for (const [field, type] of [[2, 'rsa'], [3, 'ec']]) {
    for (const proof of headers.get(field) || []) {
      const parts = crxFields(proof);
      const der = only(parts, 1);
      const digest = createHash('sha256').update(der).digest();
      const key = createPublicKey({ key: der, type: 'spki', format: 'der' });
      if (key.asymmetricKeyType !== type || !verify('sha256', payload, key, only(parts, 2))) {
        throw new Error('The extension signature did not verify.');
      }
      if (digest.subarray(0, 16).equals(expected)) developerKey = der.toString('base64');
      if (digest.toString('hex') === PUBLISHER_KEY) published = true;
    }
  }
  if (!developerKey || !published) throw new Error('The extension is missing a trusted Chrome Web Store signature.');
  return { archive, developerKey };
}

async function unpackExtension(archive, directory) {
  const { fromBufferPromise } = require('yauzl');
  const zip = await fromBufferPromise(archive, { lazyEntries: true, strictFileNames: true });
  let total = 0;
  try {
    if (zip.entryCount > 8192) throw new Error('The extension contains too many files.');
    for await (const entry of zip.eachEntry()) {
      const isDirectory = entry.fileName.endsWith('/');
      const parts = (isDirectory ? entry.fileName.slice(0, -1) : entry.fileName).split('/');
      const type = (entry.externalFileAttributes >>> 16) & 0o170000;
      if (parts.some((part) => !part || /[<>:"\\|?*\x00-\x1f]|[. ]$/.test(part) ||
          /^(?:con(?:in\$|out\$)?|prn|aux|nul|(?:com|lpt)[1-9¹²³])(?:\.|$)/i.test(part)) ||
          (type && type !== (isDirectory ? 0o040000 : 0o100000))) {
        throw new Error('The extension contains an invalid archive path.');
      }
      total += entry.uncompressedSize;
      if (total > 160 * 1024 * 1024) throw new Error('The unpacked extension is too large.');
      if (parts[0].toLowerCase() === '_metadata') continue;
      const destination = path.join(directory, ...parts);
      if (isDirectory) await fs.mkdir(destination, { recursive: true });
      else {
        await fs.mkdir(path.dirname(destination), { recursive: true });
        await pipeline(await zip.openReadStreamPromise(entry), createWriteStream(destination, { flags: 'wx' }));
      }
    }
  } finally {
    zip.close();
  }
}

function storeDirectoryId(root, directory) {
  const target = path.resolve(directory);
  return path.dirname(target) === path.resolve(root) && /^([a-p]{32})-[a-zA-Z0-9]{6}$/.exec(path.basename(target))?.[1] || '';
}

async function removeStoreDirectory(root, directory) {
  if (storeDirectoryId(root, directory)) await fs.rm(path.resolve(directory), { recursive: true, force: true });
}

function newerVersion(candidate, current) {
  const parts = (version) => {
    const numbers = version.split('.');
    if (numbers.length > 4 || numbers.some(value => !/^(0|[1-9][0-9]{0,4})$/.test(value) || Number(value) > 65535)) {
      throw new Error('Invalid extension manifest.');
    }
    return numbers.map(Number);
  };
  const next = parts(candidate), installed = parts(current);
  for (let i = 0; i < 4; i++) {
    const difference = (next[i] || 0) - (installed[i] || 0);
    if (difference) return difference > 0;
  }
  return false;
}

async function stageStoreExtension(root, id, chromiumVersion, fetch = fetchAsset) {
  if (!ID.test(id)) throw new Error('Open a Chrome Web Store extension listing first.');
  const request = new URL('https://clients2.google.com/service/update2/crx');
  request.search = new URLSearchParams({ response: 'redirect', prodversion: chromiumVersion,
    acceptformat: 'crx3', x: `id=${id}&uc` });
  const bytes = await fetch(request, { allowed: STORE_HOSTS, limit: 48 * 1024 * 1024, signal: AbortSignal.timeout(45_000) });
  const { archive, developerKey } = verifyCRX(bytes, id);
  await fs.mkdir(root, { recursive: true });
  const directory = await fs.mkdtemp(path.join(root, id + '-'));
  try {
    await unpackExtension(archive, directory);
    const file = path.join(directory, 'manifest.json');
    if ((await fs.stat(file)).size > 1024 * 1024) throw new Error('The extension manifest is too large.');
    const manifest = JSON.parse(await fs.readFile(file, 'utf8'));
    if (typeof manifest?.name !== 'string' || typeof manifest.version !== 'string') throw new Error('Invalid extension manifest.');
    const message = /^__MSG_(\w+)__$/.exec(manifest.name)?.[1];
    let name = manifest.name;
    if (message && /^[\w-]+$/.test(manifest.default_locale)) {
      const messages = path.join(directory, '_locales', manifest.default_locale, 'messages.json');
      const translations = JSON.parse(await fs.readFile(messages, 'utf8'));
      name = translations[message]?.message || name;
    }
    await fs.writeFile(file, JSON.stringify({ ...manifest, key: developerKey }));
    const { permissions, sites, optional } = extensionAccess(manifest);
    const access = [...permissions, ...sites];
    return { directory, name: String(name).slice(0, 120), version: manifest.version.slice(0, 40), access, optional };
  } catch (error) {
    await removeStoreDirectory(root, directory);
    throw error;
  }
}

module.exports = { WEB_STORE, storeExtensionId, storeDirectoryId, extensionAccess, newerVersion,
  stageStoreExtension, removeStoreDirectory, verifyCRX };
