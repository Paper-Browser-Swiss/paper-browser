const fs = require('node:fs/promises');
const https = require('node:https');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { filterLists, filterResources, threatLists } = require('../src/filter-sources.cjs');

const directory = path.resolve(__dirname, '..', 'vendor', 'filters');
const sources = [
  ...filterLists,
  filterResources,
  ...threatLists,
  ['LICENSE-uAssets', 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/LICENSE'],
];

function download(url) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, { timeout: 30_000 }, async (response) => {
      try {
        if (response.statusCode !== 200) {
          response.resume();
          throw new Error(url + ' returned ' + response.statusCode);
        }
        response.setEncoding('utf8');
        let contents = '';
        for await (const chunk of response) {
          contents += chunk;
          if (contents.length > 8_000_000) throw new Error('Filter asset is too large: ' + url);
        }
        resolve(contents.replace(/\r\n/g, '\n'));
      } catch (error) {
        reject(error);
      }
    });
    request.on('timeout', () => request.destroy(new Error('Timed out downloading ' + url)));
    request.on('error', reject);
  });
}

async function refresh() {
  const downloads = await Promise.all(sources.map(async ([file, url]) => {
    const contents = await download(url);
    if (file === 'phishing-domains.txt') require('../src/protection.cjs').activePhishingDomains(contents);
    const valid = file.endsWith('.json') ? Object.hasOwn(JSON.parse(contents), 'scriptlets') :
      file === 'LICENSE-phishing-filter' ? contents.includes('MIT License') :
      file.startsWith('LICENSE') ? contents.includes('GNU GENERAL PUBLIC LICENSE') :
      /^(!|#|\[Adblock Plus)/.test(contents) && contents.length > 10_000;
    if (!valid) throw new Error(`Invalid filter asset returned for ${file}`);
    return { file, url, contents, sha256: createHash('sha256').update(contents).digest('hex') };
  }));

  for (const { file, contents } of downloads) {
    await fs.writeFile(path.join(directory, file), contents);
  }
  const metadata = downloads.map(({ file, url, sha256 }) => ({ file, url, sha256 }));
  await fs.writeFile(path.join(directory, 'sources.json'), JSON.stringify(metadata, null, 2) + '\n');
  console.log('Refreshed bundled ad and tracker lists and resources.');
}

refresh().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
