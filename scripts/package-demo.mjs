import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { build } from 'vite';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const out = 'output/release/v' + version;
// Build from source in memory. Never reuse a previous Testnet build or local address.
Object.assign(process.env, {
  VITE_APP_MODE: 'demo',
  VITE_PACKAGE_ID: '',
  VITE_POOL_ID: '',
  VITE_GRPC_URL: 'https://fullnode.testnet.sui.io:443',
});
const result = await build({ build: { write: false } });
const assets = result.output;
const scripts = assets.filter((a) => a.type === 'chunk');
const styles = assets.filter((a) => a.fileName.endsWith('.css'));
assert.equal(scripts.length, 1, 'Check offline script dependencies');
assert.equal(styles.length, 1, 'Check offline styles');
const js = scripts[0].code;
const css = styles[0].source.toString();
assert(!/<\/script/i.test(js) && !/<\/style/i.test(css), 'Unsafe inline asset');
let html = assets.find((a) => a.fileName === 'index.html').source.toString();
html = html
  .replace(
    /<script [^>]+src="\/assets\/[^"]+.js"><\/script>/,
    () => '<script type="module">' + js + '</script>',
  )
  .replace(
    /<link rel="stylesheet" [^>]*href="\/assets\/[^"]+.css">/,
    () => '<style>' + css + '</style>',
  );
assert(html.includes(js) && html.includes(css) && html.includes('/LICENSE.txt'));
html = html.replaceAll('/LICENSE.txt', './LICENSE.txt');
for (const name of ['nemo-mark.png', 'yield-spheres.png']) {
  const img = await readFile('web/public/brand/' + name);
  html = html.replaceAll('/brand/' + name, 'data:image/png;base64,' + img.toString('base64'));
}
await mkdir(out, { recursive: true });
const files = {
  'Anemone-Demo.html': Buffer.from(html),
  'LICENSE.txt': await readFile('LICENSE'),
  'RELEASE.md': await readFile('RELEASE.md'),
};
const sums = [];
for (const [name, data] of Object.entries(files)) {
  await writeFile(out + '/' + name, data);
  sums.push(createHash('sha256').update(data).digest('hex') + '  ' + name);
}
await writeFile(out + '/SHA256SUMS', sums.join('\n') + '\n');
console.log('Offline Demo v' + version + ' saved to ' + out);
