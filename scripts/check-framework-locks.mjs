import { readFileSync } from 'node:fs';
const revision = '6f6f095c246733e7b155abebb63a4e64d64e17b9';
for (const file of ['anemone_savings/Move.toml', 'anemone_savings/Move.lock']) {
  const content = readFileSync(file, 'utf8');
  const revisions = [...content.matchAll(/rev = "([^"]+)"/g)].map((m) => m[1]);
  if (revisions.length < 3 || revisions.some((r) => r !== revision))
    throw new Error(`${file}: framework drift or missing locked dependencies`);
}
console.log(`PASS: Core manifest and lock pin framework revision ${revision}.`);
