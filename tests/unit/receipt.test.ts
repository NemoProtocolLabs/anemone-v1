import { describe, expect, it } from 'vitest';
import { PositionOpened, openedPosition, savingsReceipt } from '../../sdk/receipt';
import { demoPosition } from '../../web/src/demo';
import { version } from '../../package.json';

const pkg = '0x' + 'c'.repeat(64),
  digest = '1'.repeat(32);
const position = demoPosition(3, '1200.000000001', '120', '1460');
const event = {
  eventType: pkg + '::position::PositionOpened',
  bcs: PositionOpened.serialize(position).toBytes(),
};

describe('savings receipt', () => {
  it('only links a single matching opening event with consistent epochs', () => {
    expect(openedPosition([event], pkg, position.owner)).toEqual(position);
    expect(openedPosition([event], pkg, pkg)).toBeUndefined();
    expect(openedPosition([event], position.owner, position.owner)).toBeUndefined();
    const wrong = PositionOpened.serialize({ ...position, unlockEpoch: '100' }).toBytes();
    for (const events of [
      undefined,
      [],
      [event, event],
      [{ ...event, bcs: wrong }],
      [{ ...event, bcs: event.bcs.slice(1) }],
    ]) {
      expect(openedPosition(events, pkg, position.owner)).toBeUndefined();
    }
  });
  it('preserves exact amounts and separates object history from an opening digest', () => {
    const record = savingsReceipt({ ...position, previousTransaction: digest }, version, pkg);
    expect(record).toMatchObject({
      principalMist: '1200000000001',
      principalSui: '1200.000000001',
      lastObjectTransaction: digest,
      openingTransaction: null,
      termEpochs: '1460',
      unlockEpoch: '1580',
    });
    expect(savingsReceipt(position, version, pkg, digest).openingTransaction).toBe(digest);
    expect(savingsReceipt(position, version, undefined, digest).openingTransaction).toBeNull();
  });
});
