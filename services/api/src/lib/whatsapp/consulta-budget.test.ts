import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { consultaBudget, consultaCapsFromEnv } from './consulta-budget.js';

describe('consultaBudget', () => {
  const caps = { day: 20, burst: 6 };

  it('allows a normal question', () => {
    assert.equal(consultaBudget(3, 1, caps), 'ok');
  });

  it('warns once on the reply that reaches either cap', () => {
    assert.equal(consultaBudget(20, 2, caps), 'notice-day');
    assert.equal(consultaBudget(4, 6, caps), 'notice-burst');
    assert.equal(consultaBudget(20, 6, caps), 'notice-day');
  });

  it('stays quiet after that warning', () => {
    assert.equal(consultaBudget(21, 2, caps), 'stop');
    assert.equal(consultaBudget(8, 7, caps), 'stop');
  });

  it('reads a positive override and ignores a blank one', () => {
    assert.deepEqual(
      consultaCapsFromEnv({ CONSULTA_DAILY_REPLIES: '12', CONSULTA_BURST_REPLIES: '' }),
      { day: 12, burst: 10 },
    );
  });
});
