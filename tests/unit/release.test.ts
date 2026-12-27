import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { MAX_TERM_EPOCHS } from '../../sdk/domain';
import { version } from '../../package.json';

const source = (path: string) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

it('uses one version in npm and Core', () => {
  const lock = JSON.parse(source('package-lock.json'));
  expect(lock.version).toBe(version);
  expect(lock.packages[''].version).toBe(version);
  expect(source('anemone_savings/Move.toml').match(/^version = "([^"]+)"$/m)?.[1]).toBe(version);
  const contract = source('anemone_savings/sources/position.move');
  expect(
    BigInt(contract.match(/const MAX_TERM_EPOCHS: u64 = ([\d_]+);/)![1].replaceAll('_', '')),
  ).toBe(MAX_TERM_EPOCHS);
  expect(MAX_TERM_EPOCHS).toBe(1460n);
});

it('matches release notes, specifications and bundled license', () => {
  const tag = 'v' + version;
  for (const path of ['README.md', 'RELEASE.md', 'SPEC.md', 'docs/DELIVERY.md']) {
    expect(source(path), path).toContain(tag);
  }
  expect(source('LICENSE')).toContain('MIT License');
  expect(source('web/public/LICENSE.txt')).toBe(source('LICENSE'));
});

it('keeps the web and CLI instructions in sync with a fresh output path', () => {
  const example = source('web/src/recover-command.txt').trim();
  expect(source('docs/RECOVERY.md')).toContain(example);
  expect(example).toContain('mktemp -d');
  expect(
    example
      .split('\n')
      .slice(2, -1)
      .every((line) => line.endsWith(' \\')),
  ).toBe(true);
});

it('loads the documented environment directory in Vite development and production', async () => {
  const { resolveConfig } = await import('vite');
  const { resolve } = await import('node:path');
  for (const command of ['serve', 'build'] as const) {
    const config = await resolveConfig({}, command);
    expect(config.envDir && resolve(config.envDir)).toBe(resolve('.'));
  }
});
