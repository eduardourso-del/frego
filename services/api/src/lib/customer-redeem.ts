import { prisma } from '@frego/db';
import { membershipMatchesAudience, parseAudienceRules } from './audience.js';
import { consumeCountedCheckIns } from './check-in.js';
import { createVoucherMeta } from './voucher.js';
import { deriveWallet } from './wallet.js';

export type IssuedVoucher = {
  code: string;
  display: string;
  prize: string;
  shop: string;
};

export type IssueVoucherResult =
  | { ok: true; voucher: IssuedVoucher }
  | { ok: false; reason: 'unavailable' | 'open' | 'missing' };

/** One Código for the Cliente, same rules as POST /me/redeem with quantity 1. */
export async function issueCustomerVoucher(input: {
  customerId: string;
  membershipId: string;
  businessId: string;
  campaignId: string;
}): Promise<IssueVoucherResult> {
  const membership = await prisma.membership.findFirst({
    where: {
      id: input.membershipId,
      customerId: input.customerId,
      businessId: input.businessId,
    },
    select: { id: true, business: { select: { name: true } } },
  });
  if (!membership) return { ok: false, reason: 'missing' };

  const campaign = await prisma.campaign.findFirst({
    where: {
      id: input.campaignId,
      businessId: input.businessId,
      OR: [
        {
          status: 'active',
          type: { in: ['stamps', 'spend', 'birthday', 'promo', 'checkin'] },
        },
        { status: 'paused', type: 'checkin' },
      ],
    },
    include: { audienceSegment: { select: { id: true, rules: true } } },
  });
  if (!campaign) return { ok: false, reason: 'unavailable' };

  if (campaign.audienceSegment) {
    const rules = parseAudienceRules(campaign.audienceSegment.rules);
    const eligible = await membershipMatchesAudience(
      membership.id,
      input.businessId,
      rules,
    );
    if (!eligible) return { ok: false, reason: 'unavailable' };
  }

  const wallet = await deriveWallet(membership.id, input.businessId);
  const entry = wallet.campaigns.find((row) => row.campaignId === campaign.id);
  if (!entry || entry.rewardsAvailable < 1 || !entry.canRedeem) {
    return {
      ok: false,
      reason: entry?.lockedReason === 'open_voucher' ? 'open' : 'unavailable',
    };
  }

  const location =
    (await prisma.location.findFirst({
      where: { businessId: input.businessId, isOpen: true },
      orderBy: { createdAt: 'asc' },
    })) ??
    (await prisma.location.findFirst({
      where: { businessId: input.businessId },
      orderBy: { createdAt: 'asc' },
    }));
  if (!location) return { ok: false, reason: 'unavailable' };

  const voucher = createVoucherMeta();
  const needed = campaign.stampsNeeded ?? 1;
  const data = {
    businessId: input.businessId,
    membershipId: membership.id,
    campaignId: campaign.id,
    locationId: location.id,
    actorTeamMemberId: null,
    actorCustomerId: input.customerId,
    type: 'redeem' as const,
    quantity: 1,
    unitKind: null,
    metadata: voucher,
  };

  const tx =
    campaign.type === 'checkin'
      ? await prisma
          .$transaction(async (db) => {
            const consumed = await consumeCountedCheckIns(db, {
              campaignId: campaign.id,
              membershipId: membership.id,
              count: needed,
            });
            if (!consumed) throw new Error('NO_REWARD_AVAILABLE');
            return db.transaction.create({ data });
          })
          .catch((err: unknown) => {
            if (err instanceof Error && err.message === 'NO_REWARD_AVAILABLE') return null;
            throw err;
          })
      : await prisma.transaction.create({ data });
  if (!tx) return { ok: false, reason: 'unavailable' };

  return {
    ok: true,
    voucher: {
      code: voucher.voucherCode,
      display: voucher.voucherDisplay,
      prize: campaign.rewardTitle?.trim() || campaign.name,
      shop: membership.business.name,
    },
  };
}
