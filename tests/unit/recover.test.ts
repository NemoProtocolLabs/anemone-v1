import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

describe('standalone unsigned redemption CLI', () => {
  let directory: string;
  let output: string;
  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'anemone-recovery-'));
    output = join(directory, 'transaction.json');
  });
  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  function run(scenario: string) {
    const result = spawnSync(
      process.execPath,
      [
        '--import',
        'tsx',
        '--import',
        './tests/unit/recovery-fixture.ts',
        'scripts/recover.ts',
        '--rpc',
        'http://127.0.0.1:1',
        '--package',
        '0x' + 'c'.repeat(64),
        '--position',
        '0x' + 'E'.repeat(64),
        '--owner',
        '0x' + (scenario === 'wrong-owner' ? '9' : 'a').repeat(64),
        '--out',
        output,
      ],
      { env: { ...process.env, RECOVERY_CASE: scenario }, encoding: 'utf8', timeout: 10_000 },
    );
    if (result.error) throw result.error;
    return result;
  }

  it('uses the exact reviewed IDs after normalization at maturity', () => {
    const result = run('mature');
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(readFileSync(output, 'utf8'))).toMatchObject({
      positionId: '0x' + 'e'.repeat(64),
      owner: '0x' + 'a'.repeat(64),
      stakeId: '0x' + 'd'.repeat(64),
      unlockEpoch: '11',
      readEpoch: '11',
      transactionBytes: Buffer.from('test placeholder').toString('base64'),
    });
  });

  it.each([
    ['wrong-both', 'Position ID does not match'],
    ['wrong-object', 'Position ID does not match'],
    ['wrong-content', 'Position ID does not match'],
    ['early', 'not matured'],
    ['wrong-owner', 'Only the position owner'],
    ['wrong-chain', 'not Sui Testnet'],
    ['failed', 'Fixture simulation failed'],
  ])('writes no file for %s', (scenario, reason) => {
    const result = run(scenario);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(reason);
    expect(existsSync(output)).toBe(false);
  });

  it('preserves an existing output file', () => {
    writeFileSync(output, 'existing');
    const result = run('mature');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('EEXIST');
    expect(readFileSync(output, 'utf8')).toBe('existing');
  });
});
