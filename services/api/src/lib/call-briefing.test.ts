import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { foldCallBriefing } from './call-briefing.js';

describe('call briefing', () => {
  it('counts visits, returns, purchases, and a delivered prize', () => {
    const briefing = foldCallBriefing({
      business: {
        id: 'biz',
        name: 'Casa',
        timeZone: 'America/Sao_Paulo',
      },
      from: '2026-10-08',
      to: '2026-10-14',
      whatsappConnected: true,
      members: [
        { id: 'a', hasApp: true },
        { id: 'b', hasApp: false },
        { id: 'c', hasApp: true },
      ],
      campaigns: [
        {
          id: 'points',
          name: 'Pontos',
          type: 'spend',
          status: 'active',
          rewardTitle: 'Café',
          stampsNeeded: null,
          pointsPerReal: 1,
          cashbackPercent: null,
          cartela: false,
          startsOn: null,
          endsOn: null,
          activatedOn: '2026-10-08',
        },
      ],
      transactions: [
        {
          membershipId: 'a',
          type: 'stamp',
          quantity: 100,
          unitKind: 'points',
          amountCents: 10_000,
          createdAt: new Date('2026-10-08T15:00:00.000Z'),
          campaignId: 'points',
          metadata: null,
        },
        {
          membershipId: 'a',
          type: 'stamp',
          quantity: 50,
          unitKind: 'points',
          amountCents: 5_000,
          createdAt: new Date('2026-10-10T15:00:00.000Z'),
          campaignId: 'points',
          metadata: null,
        },
        {
          membershipId: 'a',
          type: 'redeem',
          quantity: 1,
          unitKind: null,
          amountCents: null,
          createdAt: new Date('2026-10-10T18:00:00.000Z'),
          campaignId: 'points',
          metadata: { voucherCode: 'K7M2PQ', usedAt: '2026-10-10T19:00:00.000Z' },
        },
        {
          membershipId: 'b',
          type: 'stamp',
          quantity: 1,
          unitKind: 'stamps',
          amountCents: null,
          createdAt: new Date('2026-10-12T15:00:00.000Z'),
          campaignId: 'points',
          metadata: { reversedAt: '2026-10-12T16:00:00.000Z' },
        },
      ],
      checkIns: [
        {
          membershipId: 'b',
          campaignId: 'points',
          civilDate: '2026-10-12',
        },
      ],
    });

    assert.equal(briefing.customers.total, 3);
    assert.equal(briefing.customers.withApp, 2);
    assert.equal(briefing.customers.visited, 2);
    assert.equal(briefing.customers.visitedPct, 67);
    assert.equal(briefing.frequency.average, 1.5);
    assert.equal(briefing.frequency.median, 1.5);
    assert.equal(briefing.returns.customers, 1);
    assert.equal(briefing.returns.ratePct, 50);
    assert.equal(briefing.revenue.earnCents, 15_000);
    assert.equal(briefing.revenue.purchases, 2);
    assert.equal(briefing.revenue.pointsPurchases, 2);
    assert.equal(briefing.revenue.pointsStartedOn, '2026-10-08');
    assert.equal(briefing.hub.weekdays, 3);
    assert.equal(briefing.redeems.count, 1);
    assert.equal(briefing.redeems.delivered, 1);
    assert.equal(briefing.checkIns.count, 1);
    assert.equal(briefing.hub.activeDays, 3);
    assert.equal(briefing.hub.posts, 3);
    assert.equal(briefing.redeems.loose.length, 0);
    assert.equal(briefing.campaigns[0]?.earns, 2);
    assert.equal(briefing.campaigns[0]?.checkIns, 1);
  });
});
