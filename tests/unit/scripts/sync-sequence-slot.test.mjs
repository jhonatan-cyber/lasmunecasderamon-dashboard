import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { nextSequenceValue, quoteIdentifier } from '../../../scripts/sync/sequence-slot.mjs';

describe('distributed sequence slots', () => {
  it('starts on the configured parity above both existing rows and sequence state', () => {
    assert.equal(
      nextSequenceValue({
        currentMaximum: '1000',
        lastValue: '1000',
        wasCalled: true,
        minimumValue: '1',
        maximumValue: '2147483647',
        slot: 1
      }),
      '1001'
    );
    assert.equal(
      nextSequenceValue({
        currentMaximum: '1000',
        lastValue: '1000',
        wasCalled: true,
        minimumValue: '1',
        maximumValue: '2147483647',
        slot: 0
      }),
      '1002'
    );
  });

  it('reuses an unused current value when it matches the node slot', () => {
    assert.equal(
      nextSequenceValue({
        currentMaximum: null,
        lastValue: '1',
        wasCalled: false,
        minimumValue: '1',
        maximumValue: '32767',
        slot: 1
      }),
      '1'
    );
  });

  it('fails before exhausting a sequence and safely quotes catalog identifiers', () => {
    assert.throws(
      () =>
        nextSequenceValue({
          currentMaximum: '2147483646',
          lastValue: '2147483646',
          wasCalled: true,
          minimumValue: '1',
          maximumValue: '2147483647',
          slot: 0
        }),
      /no remaining IDs/
    );
    assert.equal(quoteIdentifier('table"name'), '"table""name"');
  });
});