import { spawnSync } from 'node:child_process';
const result = spawnSync('sui', ['move', 'build', '--path', 'tests/negative-transfer'], {
  encoding: 'utf8',
});
if (result.error) throw result.error;
const output = `${result.stdout}\n${result.stderr}`;
if (
  result.status === 0 ||
  !output.includes('store') ||
  !output.includes('Position') ||
  !output.includes('public_transfer')
) {
  console.error(output);
  throw new Error(
    'Expected external Position transfer to fail specifically on missing store ability',
  );
}
console.log('PASS: third-party public_transfer(Position) rejected by Move store ability check.');
