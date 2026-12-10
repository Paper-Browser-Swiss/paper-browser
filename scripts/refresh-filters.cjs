const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');

const directory = path.resolve(__dirname, '..', 'vendor', 'filters');
const sources = ['easylist.txt', 'easyprivacy.txt'];

async function refresh() {
  const downloads = await Promise.all(sources.map(async (file) => {
    const url = new URL(file, 'https://easylist.to/easylist/').href;
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`${url} returned ${response.status}`);
    const contents = (await response.text()).replace(/\r\n/g, '\n');
    if (!contents.startsWith('[Adblock Plus') || contents.length < 100_000) {
      throw new Error(`Invalid filter list returned for ${file}`);
    }
    return { file, url, contents, sha256: createHash('sha256').update(contents).digest('hex') };
  }));

  for (const { file, contents } of downloads) {
    await fs.writeFile(path.join(directory, file), contents);
  }
  const metadata = downloads.map(({ file, url, sha256 }) => ({ file, url, sha256 }));
  await fs.writeFile(path.join(directory, 'sources.json'), JSON.stringify(metadata, null, 2) + '\n');
  console.log('Refreshed bundled EasyList and EasyPrivacy snapshots.');
}

refresh().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
