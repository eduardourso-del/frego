import { prisma } from '@frego/db';
import { DEFAULT_FUSO } from './br-fuso.js';
import { isCashbackUnit } from './customer-stats.js';
import { shouldOmitFromLedger } from './ledger-meta.js';
import { civilYmd, startOfWeekMonday } from './promo.js';
import { voucherFromMetadata } from './voucher.js';
import { addCivilDays, ymdInTimeZone, zonedMidnight } from './zoned-day.js';

export type BriefingCampaign = {
  id: string;
  name: string;
  type: string;
  status: string;
  rewardTitle: string | null;
  stampsNeeded: number | null;
  pointsPerReal: number | null;
  cashbackPercent: number | null;
  cartela: boolean;
  startsOn: string | null;
  endsOn: string | null;
  activatedOn: string | null;
  earns: number;
  earnPeople: number;
  redeems: number;
  redeemPeople: number;
  delivered: number;
  checkIns: number;
  checkInPeople: number;
};

export type BriefingWeek = {
  weekStart: string;
  people: number;
  visits: number;
  purchases: number;
  spendCents: number;
};

export type CallBriefing = {
  business: { id: string; name: string; timeZone: string };
  period: {
    from: string;
    to: string;
    days: number;
    firstCycle: boolean;
    endsToday: boolean;
  };
  customers: {
    total: number;
    withApp: number;
    visited: number;
    visitedPct: number;
  };
  frequency: {
    average: number;
    median: number;
    max: number;
    buckets: { one: number; twoOrThree: number; fourToSeven: number; eightPlus: number };
  };
  campaigns: BriefingCampaign[];
  redeems: {
    count: number;
    people: number;
    delivered: number;
    loose: Array<{ date: string; amountCents: number | null; delivered: boolean }>;
  };
  returns: { customers: number; ratePct: number };
  revenue: {
    earnCents: number;
    purchases: number;
    purchasePeople: number;
    ticketCents: number;
    pointsCents: number;
    pointsPurchases: number;
    pointsPeople: number;
    pointsStartedOn: string | null;
    redeemCents: number;
    redeemPurchases: number;
    cashbackEarnedCents: number;
    cashbackSpentCents: number;
  };
  checkIns: { count: number; people: number };
  hub: {
    activeDays: number;
    posts: number;
    weekdays: number;
    whatsappConnected: boolean;
    weeks: BriefingWeek[];
  };
};

type Member = { id: string; hasApp: boolean };
type Tx = {
  membershipId: string;
  type: string;
  quantity: number;
  unitKind: string | null;
  amountCents: number | null;
  createdAt: Date;
  campaignId: string | null;
  metadata: unknown;
};
type CheckInRow = {
  membershipId: string;
  campaignId: string;
  civilDate: string;
};
type CampaignRow = {
  id: string;
  name: string;
  type: string;
  status: string;
  rewardTitle: string | null;
  stampsNeeded: number | null;
  pointsPerReal: number | null;
  cashbackPercent: number | null;
  cartela: boolean;
  startsOn: string | null;
  endsOn: string | null;
  activatedOn: string | null;
};

function inRange(ymd: string, from: string, to: string) {
  return ymd >= from && ymd <= to;
}

function inclusiveDays(from: string, to: string) {
  let days = 0;
  for (let ymd = from; ymd <= to; ymd = addCivilDays(ymd, 1)) days += 1;
  return days;
}

function median(values: number[]) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function round1(value: number) {
  return Math.round(value * 10) / 10;
}

function deliveredRedeem(tx: Tx) {
  return voucherFromMetadata(tx.metadata, { createdAt: tx.createdAt })?.status === 'used';
}

export function foldCallBriefing(input: {
  business: { id: string; name: string; timeZone: string };
  from: string;
  to: string;
  whatsappConnected: boolean;
  members: Member[];
  campaigns: CampaignRow[];
  transactions: Tx[];
  checkIns: CheckInRow[];
}): CallBriefing {
  const { from, to } = input;
  const zone = input.business.timeZone;
  const memberIds = new Set(input.members.map((member) => member.id));
  const daysByMember = new Map<string, Set<string>>();
  const activeDays = new Set<string>();

  function touch(membershipId: string, ymd: string) {
    if (!memberIds.has(membershipId) || !inRange(ymd, from, to)) return;
    let days = daysByMember.get(membershipId);
    if (!days) {
      days = new Set();
      daysByMember.set(membershipId, days);
    }
    days.add(ymd);
    activeDays.add(ymd);
  }

  type Camp = BriefingCampaign & {
    earnIds: Set<string>;
    redeemIds: Set<string>;
    checkIds: Set<string>;
    firstOn: string | null;
    lastOn: string | null;
  };
  const byCampaign = new Map<string, Camp>();
  function camp(id: string): Camp | null {
    const row = input.campaigns.find((item) => item.id === id);
    if (!row) return null;
    let current = byCampaign.get(id);
    if (!current) {
      current = {
        ...row,
        earns: 0,
        earnPeople: 0,
        redeems: 0,
        redeemPeople: 0,
        delivered: 0,
        checkIns: 0,
        checkInPeople: 0,
        cartela: row.cartela,
        startsOn: row.startsOn,
        endsOn: row.endsOn,
        activatedOn: row.activatedOn,
        firstOn: null as string | null,
        lastOn: null as string | null,
        earnIds: new Set(),
        redeemIds: new Set(),
        checkIds: new Set(),
      };
      byCampaign.set(id, current);
    }
    return current;
  }
  for (const row of input.campaigns) {
    if (row.status === 'active') camp(row.id);
  }

  let redeems = 0;
  const redeemPeople = new Set<string>();
  let delivered = 0;
  let earnCents = 0;
  let purchases = 0;
  const purchasePeople = new Set<string>();
  let redeemCents = 0;
  let redeemPurchases = 0;
  let cashbackEarnedCents = 0;
  let cashbackSpentCents = 0;
  let posts = 0;
  let pointsCents = 0;
  let pointsPurchases = 0;
  const pointsPeople = new Set<string>();
  let pointsStartedOn: string | null = null;
  const looseRedeems: CallBriefing['redeems']['loose'] = [];
  const weekPurchases = new Map<string, { purchases: number; spendCents: number }>();

  for (const tx of input.transactions) {
    if (shouldOmitFromLedger(tx.metadata)) continue;
    const ymd = ymdInTimeZone(tx.createdAt, zone);
    if (!inRange(ymd, from, to)) continue;
    posts += 1;
    touch(tx.membershipId, ymd);
    const week = startOfWeekMonday(ymd);
    if (isCashbackUnit(tx.unitKind)) {
      if (tx.type === 'redeem') cashbackSpentCents += tx.quantity;
      else cashbackEarnedCents += tx.quantity;
      continue;
    }
    if (tx.type === 'redeem') {
      const qty = Math.max(1, tx.quantity);
      redeems += qty;
      redeemPeople.add(tx.membershipId);
      if (deliveredRedeem(tx)) delivered += qty;
      if (tx.campaignId) {
        const bucket = camp(tx.campaignId);
        if (bucket) {
          bucket.redeems += qty;
          bucket.redeemIds.add(tx.membershipId);
          if (deliveredRedeem(tx)) bucket.delivered += qty;
        }
      }
      if ((tx.amountCents ?? 0) > 0) {
        redeemCents += tx.amountCents ?? 0;
        redeemPurchases += 1;
      }
      if (!tx.campaignId) {
        looseRedeems.push({
          date: ymd,
          amountCents: tx.amountCents,
          delivered: deliveredRedeem(tx),
        });
      }
      continue;
    }
    if (tx.campaignId) {
      const bucket = camp(tx.campaignId);
      if (bucket) {
        bucket.earns += 1;
        bucket.earnIds.add(tx.membershipId);
        if (!bucket.firstOn || ymd < bucket.firstOn) bucket.firstOn = ymd;
        if (!bucket.lastOn || ymd > bucket.lastOn) bucket.lastOn = ymd;
      }
    }
    if ((tx.amountCents ?? 0) > 0) {
      const cents = tx.amountCents ?? 0;
      earnCents += cents;
      purchases += 1;
      purchasePeople.add(tx.membershipId);
      const current = weekPurchases.get(week) ?? { purchases: 0, spendCents: 0 };
      current.purchases += 1;
      current.spendCents += cents;
      weekPurchases.set(week, current);
      const campaignType = tx.campaignId
        ? input.campaigns.find((item) => item.id === tx.campaignId)?.type
        : null;
      if (tx.unitKind === 'points' || campaignType === 'spend') {
        pointsCents += cents;
        pointsPurchases += 1;
        pointsPeople.add(tx.membershipId);
        if (!pointsStartedOn || ymd < pointsStartedOn) pointsStartedOn = ymd;
      }
    }
  }

  const checkPeople = new Set<string>();
  let checkIns = 0;
  for (const row of input.checkIns) {
    if (!inRange(row.civilDate, from, to)) continue;
    checkIns += 1;
    checkPeople.add(row.membershipId);
    touch(row.membershipId, row.civilDate);
    const bucket = camp(row.campaignId);
    if (bucket) {
      bucket.checkIns += 1;
      bucket.checkIds.add(row.membershipId);
      if (!bucket.firstOn || row.civilDate < bucket.firstOn) bucket.firstOn = row.civilDate;
      if (!bucket.lastOn || row.civilDate > bucket.lastOn) bucket.lastOn = row.civilDate;
    }
  }

  const visitCounts = [...daysByMember.values()].map((days) => days.size);
  const visited = visitCounts.length;
  const returned = visitCounts.filter((count) => count >= 2).length;
  const buckets = { one: 0, twoOrThree: 0, fourToSeven: 0, eightPlus: 0 };
  for (const count of visitCounts) {
    if (count <= 1) buckets.one += 1;
    else if (count <= 3) buckets.twoOrThree += 1;
    else if (count <= 7) buckets.fourToSeven += 1;
    else buckets.eightPlus += 1;
  }

  const weeks: BriefingWeek[] = [];
  for (
    let weekStart = startOfWeekMonday(from);
    weekStart <= to;
    weekStart = addCivilDays(weekStart, 7)
  ) {
    const weekEnd = addCivilDays(weekStart, 6);
    const people = new Set<string>();
    let visits = 0;
    for (const [membershipId, days] of daysByMember) {
      let hit = 0;
      for (const day of days) {
        if (day >= weekStart && day <= weekEnd && day >= from && day <= to) hit += 1;
      }
      if (hit > 0) {
        people.add(membershipId);
        visits += hit;
      }
    }
    const money = weekPurchases.get(weekStart) ?? { purchases: 0, spendCents: 0 };
    weeks.push({
      weekStart,
      people: people.size,
      visits,
      purchases: money.purchases,
      spendCents: money.spendCents,
    });
  }

  const campaigns = [...byCampaign.values()]
    .map((bucket) => ({
      id: bucket.id,
      name: bucket.name.trim(),
      type: bucket.type,
      status: bucket.status,
      rewardTitle: bucket.rewardTitle,
      stampsNeeded: bucket.stampsNeeded,
      pointsPerReal: bucket.pointsPerReal,
      cashbackPercent: bucket.cashbackPercent,
      cartela: bucket.cartela,
      startsOn: bucket.startsOn ?? bucket.firstOn,
      endsOn:
        bucket.endsOn ??
        (bucket.status === 'paused' || bucket.status === 'archived'
          ? bucket.lastOn
          : null),
      activatedOn: bucket.activatedOn,
      earns: bucket.earns,
      earnPeople: bucket.earnIds.size,
      redeems: bucket.redeems,
      redeemPeople: bucket.redeemIds.size,
      delivered: bucket.delivered,
      checkIns: bucket.checkIns,
      checkInPeople: bucket.checkIds.size,
    }))
    .filter(
      (bucket) =>
        bucket.status !== 'draft' ||
        bucket.earns > 0 ||
        bucket.redeems > 0 ||
        bucket.checkIns > 0,
    )
    .sort(
      (a, b) =>
        b.redeems + b.earns + b.checkIns - (a.redeems + a.earns + a.checkIns) ||
        a.name.localeCompare(b.name, 'pt-BR'),
    );

  const total = input.members.length;
  return {
    business: input.business,
    period: {
      from,
      to,
      days: inclusiveDays(from, to),
      firstCycle: false,
      endsToday: false,
    },
    customers: {
      total,
      withApp: input.members.filter((member) => member.hasApp).length,
      visited,
      visitedPct: total === 0 ? 0 : Math.round((visited / total) * 100),
    },
    frequency: {
      average:
        visited === 0
          ? 0
          : round1(visitCounts.reduce((sum, count) => sum + count, 0) / visited),
      median: round1(median(visitCounts)),
      max: visitCounts.reduce((max, count) => Math.max(max, count), 0),
      buckets,
    },
    campaigns,
    redeems: {
      count: redeems,
      people: redeemPeople.size,
      delivered,
      loose: looseRedeems,
    },
    returns: {
      customers: returned,
      ratePct: visited === 0 ? 0 : Math.round((returned / visited) * 100),
    },
    revenue: {
      earnCents,
      purchases,
      purchasePeople: purchasePeople.size,
      ticketCents: purchases === 0 ? 0 : Math.round(earnCents / purchases),
      pointsCents,
      pointsPurchases,
      pointsPeople: pointsPeople.size,
      pointsStartedOn,
      redeemCents,
      redeemPurchases,
      cashbackEarnedCents,
      cashbackSpentCents,
    },
    checkIns: { count: checkIns, people: checkPeople.size },
    hub: {
      activeDays: activeDays.size,
      posts,
      weekdays: new Set(
        [...activeDays].map((ymd) => {
          const [year, month, day] = ymd.split('-').map(Number);
          return new Date(Date.UTC(year!, (month ?? 1) - 1, day)).getUTCDay();
        }),
      ).size,
      whatsappConnected: input.whatsappConnected,
      weeks,
    },
  };
}

export async function loadCallBriefing(
  businessId: string,
  range: { from?: string; to?: string },
) {
  const business = await prisma.business.findUnique({
    where: { id: businessId },
    select: {
      id: true,
      name: true,
      timeZone: true,
      createdAt: true,
      whatsapp: { select: { status: true } },
    },
  });
  if (!business) return null;
  const timeZone =
    business.timeZone && business.timeZone.length > 0
      ? business.timeZone
      : DEFAULT_FUSO;
  const today = ymdInTimeZone(new Date(), timeZone);
  const from = range.from ?? ymdInTimeZone(business.createdAt, timeZone);
  const to = range.to ?? today;
  if (from > to) return { error: 'INVALID_RANGE' as const };

  const start = zonedMidnight(from, timeZone);
  const end = zonedMidnight(addCivilDays(to, 1), timeZone);
  const [members, campaigns, transactions, checkIns] = await Promise.all([
    prisma.membership.findMany({
      where: {
        businessId,
        associatedAt: { lt: end },
        customer: { deletedAt: null },
      },
      select: {
        id: true,
        customer: { select: { firebaseUid: true } },
      },
    }),
    prisma.campaign.findMany({
      where: { businessId },
      select: {
        id: true,
        name: true,
        type: true,
        status: true,
        rewardTitle: true,
        stampsNeeded: true,
        pointsPerReal: true,
        cashbackPercent: true,
        cartela: true,
        startsOn: true,
        endsOn: true,
        activatedAt: true,
      },
    }),
    prisma.transaction.findMany({
      where: { businessId, createdAt: { gte: start, lt: end } },
      select: {
        membershipId: true,
        type: true,
        quantity: true,
        unitKind: true,
        amountCents: true,
        createdAt: true,
        campaignId: true,
        metadata: true,
      },
    }),
    prisma.checkIn.findMany({
      where: {
        businessId,
        status: { not: 'removed' },
        civilDate: { gte: from, lte: to },
      },
      select: { membershipId: true, campaignId: true, civilDate: true },
    }),
  ]);

  const briefing = foldCallBriefing({
    business: { id: business.id, name: business.name, timeZone },
    from,
    to,
    whatsappConnected: business.whatsapp?.status === 'connected',
    members: members.map((member) => ({
      id: member.id,
      hasApp: member.customer.firebaseUid != null,
    })),
    campaigns: campaigns.map((campaign) => ({
      id: campaign.id,
      name: campaign.name,
      type: campaign.type,
      status: campaign.status,
      rewardTitle: campaign.rewardTitle,
      stampsNeeded: campaign.stampsNeeded,
      pointsPerReal: campaign.pointsPerReal,
      cashbackPercent: campaign.cashbackPercent,
      cartela: campaign.cartela,
      startsOn: civilYmd(campaign.startsOn),
      endsOn: civilYmd(campaign.endsOn),
      activatedOn: campaign.activatedAt
        ? ymdInTimeZone(campaign.activatedAt, timeZone)
        : null,
    })),
    transactions,
    checkIns,
  });
  briefing.period.firstCycle = from === ymdInTimeZone(business.createdAt, timeZone);
  briefing.period.endsToday = to === today;
  return briefing;
}
