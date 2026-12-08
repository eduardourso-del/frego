import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { prisma } from '@frego/db';
import { requireAuth, requireCustomerAuth } from '../plugins/auth.js';
import { activeEarnKindsByBusinessIds } from '../lib/earn-kinds.js';
import {
  aggregateCustomerStats,
  progressFromWallet,
} from '../lib/customer-stats.js';
import { deriveWallet } from '../lib/wallet.js';
import { createVoucherMeta, voucherFromMetadata } from '../lib/voucher.js';
import { isPesquisaCredit, metaString, shouldOmitFromLedger } from '../lib/ledger-meta.js';
import {
  membershipMatchesAudience,
  parseAudienceRules,
  resolveMembershipRecognition,
} from '../lib/audience.js';
import {
  deleteCustomerDeviceTokens,
  replaceCustomerDeviceToken,
} from '../lib/push/device-token.js';
import { deleteCustomerAccount } from '../lib/delete-customer.js';
import { loadBilling, presentBilling } from '../lib/billing.js';
import { setCustomerFavorite } from '../lib/favorite.js';
import { findCity } from '../lib/city.js';
import { displayKmFrom } from '../lib/exploration.js';
import { parseOrigin, type LatLng } from '../lib/geo.js';
import { listMunicipalities } from '../lib/municipalities.js';
import { consumeCountedCheckIns, recordCheckIn } from '../lib/check-in.js';

const locationSelect = {
  id: true,
  name: true,
  address: true,
  city: true,
  state: true,
  latitude: true,
  longitude: true,
  isOpen: true,
} as const;

function presentLocations<
  T extends {
    id: string;
    name: string;
    address: string | null;
    city: string | null;
    state: string | null;
    latitude: number | null;
    longitude: number | null;
    isOpen: boolean;
  },
>(locations: T[], origin: LatLng | null) {
  return locations.map((location) => {
    const distanceKm = origin ? displayKmFrom(location, origin) : null;
    return {
      id: location.id,
      name: location.name,
      address: location.address,
      isOpen: location.isOpen,
      ...(distanceKm == null ? {} : { city: location.city, distanceKm }),
    };
  });
}

function presentBusiness<T extends { locations: Parameters<typeof presentLocations>[0] }>(
  business: T,
  origin: LatLng | null,
) {
  return {
    ...business,
    locations: presentLocations(business.locations, origin),
  };
}

const redeemBody = z.object({
  businessId: z.string().min(1),
  campaignId: z.string().min(1),
  quantity: z.number().int().positive().max(10).optional(),
});

const updateCustomerBody = z.object({
  displayName: z.string().max(80).nullable().optional(),
  birthday: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD')
    .nullable()
    .optional(),
  /** Marca o onboarding do app como concluído. */
  onboardingCompleted: z.boolean().optional(),
  notificationsEnabled: z.boolean().optional(),
  boasVindasEnabled: z.boolean().optional(),
  entradaEnabled: z.boolean().optional(),
  /** Cidade. Both fields together. Cannot be cleared. */
  city: z.string().trim().min(1).max(80).optional(),
  state: z.string().trim().min(2).max(2).optional(),
});

const deviceTokenBody = z.object({
  token: z.string().min(10).max(4096),
  platform: z.enum(['ios', 'android']),
});

const deleteDeviceTokenBody = z.object({
  token: z.string().min(10).max(4096),
});

const customerPublicSelect = {
  id: true,
  displayName: true,
  phoneE164: true,
  birthday: true,
  onboardingCompleted: true,
  notificationsEnabled: true,
  boasVindasEnabled: true,
  entradaEnabled: true,
  city: true,
  state: true,
  browseCity: true,
  browseState: true,
  browseCityChosen: true,
  createdAt: true,
} as const;

export const meRoutes: FastifyPluginAsync = async (app) => {
  /** Lojas em que o staff autenticado é membro ativo. */
  app.get('/me/businesses', async (request) => {
    const auth = requireAuth(request);

    const member = await prisma.teamMember.findUnique({
      where: { id: auth.teamMemberId },
    });

    const members = await prisma.teamMember.findMany({
      where: {
        status: 'active',
        OR: [
          { firebaseUid: auth.firebaseUid },
          ...(member?.email ? [{ email: member.email }] : []),
        ],
      },
      include: {
        business: {
          select: {
            id: true,
            name: true,
            logoUrl: true,
            heroImageUrl: true,
            primaryColor: true,
            primaryColorDark: true,
            slogan: true,
            slug: true,
            type: true,
            status: true,
            pointsPerReal: true,
            cashbackPercent: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    const seen = new Set<string>();
    const uniqueIds: string[] = [];
    for (const m of members) {
      if (seen.has(m.businessId)) continue;
      seen.add(m.businessId);
      uniqueIds.push(m.businessId);
    }
    const earnKinds = await activeEarnKindsByBusinessIds(uniqueIds);

    const businesses = [];
    const pushed = new Set<string>();
    for (const m of members) {
      if (pushed.has(m.businessId)) continue;
      pushed.add(m.businessId);
      const loaded = await loadBilling(m.businessId);
      businesses.push({
        ...m.business,
        role: m.role,
        teamMemberId: m.id,
        displayName: m.displayName,
        activeEarnKinds: earnKinds.get(m.businessId) ?? [],
        billing: loaded ? presentBilling(loaded.account, loaded.access) : null,
      });
    }

    return {
      businesses,
      currentBusinessId: auth.businessId,
    };
  });

  /** Perfil do cliente autenticado (app). Telefone OTP já vincula/mescla o Customer. */
  app.get('/me/cities', async (request) => {
    requireCustomerAuth(request);
    return { cities: listMunicipalities() };
  });

  app.get('/me/customer', async (request) => {
    const auth = requireCustomerAuth(request);
    const customer = await prisma.customer.findUniqueOrThrow({
      where: { id: auth.customerId },
      select: customerPublicSelect,
    });
    const membershipCount = await prisma.membership.count({
      where: { customerId: auth.customerId },
    });
    return {
      customer,
      membershipCount,
      needsOnboarding: !customer.onboardingCompleted,
      linkedByPhone: true,
    };
  });

  /** Completa / atualiza perfil após o OTP. */
  app.patch('/me/customer', async (request, reply) => {
    const auth = requireCustomerAuth(request);
    const body = updateCustomerBody.parse(request.body);
    if (
      body.displayName === undefined &&
      body.birthday === undefined &&
      body.onboardingCompleted === undefined &&
      body.notificationsEnabled === undefined &&
      body.boasVindasEnabled === undefined &&
      body.entradaEnabled === undefined &&
      body.city === undefined &&
      body.state === undefined
    ) {
      return reply.code(400).send({ error: 'NOTHING_TO_UPDATE' });
    }
    if ((body.city === undefined) !== (body.state === undefined)) {
      return reply.code(400).send({ error: 'CITY_INCOMPLETE' });
    }

    let cidade: { city: string; state: string } | undefined;
    if (body.city !== undefined && body.state !== undefined) {
      const match = findCity(listMunicipalities(), body.city, body.state);
      if (!match) {
        return reply.code(400).send({ error: 'CITY_UNKNOWN' });
      }
      cidade = match;
    }

    const customer = await prisma.customer.update({
      where: { id: auth.customerId },
      data: {
        ...(body.displayName !== undefined
          ? { displayName: body.displayName?.trim() || null }
          : {}),
        ...(body.birthday !== undefined
          ? {
              birthday: body.birthday ? new Date(body.birthday) : null,
            }
          : {}),
        ...(body.onboardingCompleted !== undefined
          ? { onboardingCompleted: body.onboardingCompleted }
          : {}),
        ...(body.notificationsEnabled !== undefined
          ? { notificationsEnabled: body.notificationsEnabled }
          : {}),
        ...(body.boasVindasEnabled !== undefined
          ? { boasVindasEnabled: body.boasVindasEnabled }
          : {}),
        ...(body.entradaEnabled !== undefined
          ? { entradaEnabled: body.entradaEnabled }
          : {}),
        ...(cidade
          ? { city: cidade.city, state: cidade.state }
          : {}),
      },
      select: customerPublicSelect,
    });

    if (body.notificationsEnabled === false) {
      await deleteCustomerDeviceTokens(auth.customerId);
    }

    const membershipCount = await prisma.membership.count({
      where: { customerId: auth.customerId },
    });

    return {
      customer,
      membershipCount,
      needsOnboarding: !customer.onboardingCompleted,
    };
  });

  /** App Store 5.1.1(v): in-app account deletion. */
  app.delete('/me/customer', async (request) => {
    const auth = requireCustomerAuth(request);
    await deleteCustomerAccount({
      customerId: auth.customerId,
      firebaseUid: auth.firebaseUid,
    });
    return { ok: true };
  });

  /** Register or replace this customer's FCM token for the platform. */
  app.put('/me/device-token', async (request) => {
    const auth = requireCustomerAuth(request);
    const body = deviceTokenBody.parse(request.body);
    const deviceToken = await replaceCustomerDeviceToken({
      customerId: auth.customerId,
      token: body.token,
      platform: body.platform,
    });
    request.log.info(
      {
        customerId: auth.customerId,
        platform: body.platform,
        tokenId: deviceToken.id,
      },
      'device_token_upserted',
    );
    return { deviceToken };
  });

  /** Drop this device's FCM token (logout). */
  app.delete('/me/device-token', async (request) => {
    const auth = requireCustomerAuth(request);
    const body = deleteDeviceTokenBody.parse(request.body);
    await prisma.deviceToken.deleteMany({
      where: { token: body.token, customerId: auth.customerId },
    });
    return { ok: true };
  });

  /** Memberships do cliente (lojas) + pools de carimbos/pontos. */
  app.get('/me/memberships', async (request) => {
    const auth = requireCustomerAuth(request);
    const query = request.query as { lat?: unknown; lng?: unknown };
    const origin = parseOrigin(query.lat, query.lng);
    const memberships = await prisma.membership.findMany({
      where: { customerId: auth.customerId },
      include: {
        business: {
          select: {
            id: true,
            name: true,
            logoUrl: true,
            heroImageUrl: true,
            primaryColor: true,
            primaryColorDark: true,
            slogan: true,
            pointsPerReal: true,
            cashbackPercent: true,
            stampsExpireDays: true,
            pointsExpireDays: true,
            status: true,
            type: true,
            locations: {
              select: locationSelect,
              orderBy: { createdAt: 'asc' },
            },
          },
        },
      },
      orderBy: { associatedAt: 'desc' },
    });

    const withPools = await Promise.all(
      memberships.map(async (m) => {
        const baseWallet = await deriveWallet(m.id, m.businessId);
        const { badges, campaigns } = await resolveMembershipRecognition(
          m.id,
          m.businessId,
          baseWallet,
        );
        const wallet = { ...baseWallet, campaigns };
        const redeemable = wallet.campaigns.filter((c) => c.canRedeem).length;
        const progress = progressFromWallet(wallet);
        const birthday = wallet.campaigns.find((c) => c.type === 'birthday');
        return {
          id: m.id,
          businessId: m.businessId,
          isVip: m.isVip,
          isFavorite: m.isFavorite,
          associatedAt: m.associatedAt,
          business: presentBusiness(m.business, origin),
          pools: wallet.pools,
          stampDestinations: wallet.stampDestinations,
          stampsExpireDays: wallet.stampsExpireDays,
          pointsExpireDays: wallet.pointsExpireDays,
          lots: wallet.lots,
          campaigns: wallet.campaigns,
          badges,
          activeCampaigns: wallet.campaigns.length,
          redeemableCampaigns: redeemable,
          progress,
          birthday: birthday
            ? {
                campaignId: birthday.campaignId,
                canRedeem: birthday.canRedeem,
                daysUntilBirthday: birthday.daysUntilBirthday ?? null,
                lockedReason: birthday.lockedReason ?? null,
                rewardTitle: birthday.rewardTitle,
              }
            : null,
        };
      }),
    );

    withPools.sort((a, b) => {
      if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
      if (b.redeemableCampaigns !== a.redeemableCampaigns) {
        return b.redeemableCampaigns - a.redeemableCampaigns;
      }
      return (
        new Date(b.associatedAt).getTime() - new Date(a.associatedAt).getTime()
      );
    });

    return { memberships: withPools };
  });

  /** Marca / desmarca loja favorita do cliente. */
  app.patch('/me/memberships/:businessId/favorite', async (request, reply) => {
    const auth = requireCustomerAuth(request);
    const { businessId } = request.params as { businessId: string };
    const body = z.object({ isFavorite: z.boolean() }).parse(request.body);

    const membership = await prisma.membership.findFirst({
      where: { customerId: auth.customerId, businessId },
    });
    if (!membership) {
      return reply.code(404).send({ error: 'MEMBERSHIP_NOT_FOUND' });
    }

    const updated = await setCustomerFavorite(
      auth.customerId,
      businessId,
      body.isFavorite,
    );
    if (!updated) {
      return reply.code(404).send({ error: 'NOT_FOUND' });
    }

    return {
      id: membership.id,
      businessId: updated.businessId,
      isFavorite: updated.isFavorite,
    };
  });

  /**
   * Resumo de uso do cliente (todas as lojas).
   * Visitas = dias únicos com alguma transação.
   */
  app.get('/me/stats', async (request) => {
    const auth = requireCustomerAuth(request);
    const stats = await aggregateCustomerStats(auth.customerId);
    return {
      shops: stats.shops,
      visits: stats.visits,
      lastVisitAt: stats.lastVisitAt,
      stampsEarned: stats.stampsEarned,
      pointsEarned: stats.pointsEarned,
      redeems: stats.redeems,
      spendCents: stats.spendCents,
      cashbackEarnedCents: stats.cashbackEarnedCents,
      cashbackSpentCents: stats.cashbackSpentCents,
      redeemableNow: stats.redeemableNow,
      nextReward: stats.nextReward,
    };
  });

  /**
   * Carteira do cliente em uma loja.
   * Query: businessId (obrigatório se tiver mais de um membership).
   */
  app.get('/me/wallet', async (request, reply) => {
    const auth = requireCustomerAuth(request);
    const query = request.query as { businessId?: string; lat?: unknown; lng?: unknown };
    const origin = parseOrigin(query.lat, query.lng);

    const memberships = await prisma.membership.findMany({
      where: { customerId: auth.customerId },
      include: {
        business: {
          select: {
            id: true,
            name: true,
            logoUrl: true,
            heroImageUrl: true,
            primaryColor: true,
            primaryColorDark: true,
            slogan: true,
            pointsPerReal: true,
            cashbackPercent: true,
            stampsExpireDays: true,
            pointsExpireDays: true,
            type: true,
            locations: {
              select: locationSelect,
              orderBy: { createdAt: 'asc' },
            },
          },
        },
      },
      orderBy: { associatedAt: 'desc' },
    });

    if (memberships.length === 0) {
      return reply.code(404).send({ error: 'NO_MEMBERSHIP' });
    }

    let membership = query.businessId
      ? memberships.find((m) => m.businessId === query.businessId)
      : memberships[0];

    if (!membership) {
      return reply.code(404).send({ error: 'MEMBERSHIP_NOT_FOUND' });
    }

    const baseWallet = await deriveWallet(membership.id, membership.businessId);
    const { badges, campaigns } = await resolveMembershipRecognition(
      membership.id,
      membership.businessId,
      baseWallet,
    );
    const wallet = { ...baseWallet, campaigns };

    return {
      business: presentBusiness(membership.business, origin),
      membership: {
        id: membership.id,
        isVip: membership.isVip,
        isFavorite: membership.isFavorite,
      },
      badges,
      wallet,
      pools: wallet.pools,
      stampDestinations: wallet.stampDestinations,
      campaigns: wallet.campaigns,
      memberships: memberships.map((m) => ({
        id: m.id,
        businessId: m.businessId,
        name: m.business.name,
        logoUrl: m.business.logoUrl,
        isFavorite: m.isFavorite,
      })),
    };
  });

  /** Cliente escolhe campanha e resgata do pool. */
  app.post('/me/check-in', async (request, reply) => {
    const auth = requireCustomerAuth(request);
    const body = z.object({ token: z.string().min(8).max(80) }).parse(request.body);
    const result = await recordCheckIn({
      token: body.token,
      customerId: auth.customerId,
    });
    if (!result.ok) {
      const status = result.error === 'NOT_FOUND' ? 404 : 409;
      return reply.code(status).send({ error: result.error, status: result.status });
    }
    const wallet = await deriveWallet(result.membershipId, result.businessId);
    return {
      created: result.created,
      alreadyToday: result.alreadyToday,
      openedClube: result.openedClube,
      counted: result.counted,
      needed: result.needed,
      civilDate: result.civilDate,
      campaignId: result.campaignId,
      campaignName: result.campaignName,
      businessId: result.businessId,
      businessName: result.businessName,
      rewardTitle: result.rewardTitle,
      wallet,
    };
  });

  app.post('/me/redeem', async (request, reply) => {
    const auth = requireCustomerAuth(request);
    const body = redeemBody.parse(request.body);
    const quantity = body.quantity ?? 1;

    const membership = await prisma.membership.findFirst({
      where: {
        customerId: auth.customerId,
        businessId: body.businessId,
      },
    });
    if (!membership) {
      return reply.code(404).send({ error: 'MEMBERSHIP_NOT_FOUND' });
    }

    const campaign = await prisma.campaign.findFirst({
      where: {
        id: body.campaignId,
        businessId: body.businessId,
        OR: [
          {
            status: 'active',
            type: { in: ['stamps', 'spend', 'birthday', 'promo', 'checkin'] },
          },
          { status: 'paused', type: 'checkin' },
        ],
      },
      include: {
        audienceSegment: { select: { id: true, rules: true } },
      },
    });
    if (!campaign) {
      return reply.code(400).send({ error: 'INVALID_CAMPAIGN' });
    }

    if (campaign.audienceSegment) {
      const rules = parseAudienceRules(campaign.audienceSegment.rules);
      const eligible = await membershipMatchesAudience(
        membership.id,
        body.businessId,
        rules,
      );
      if (!eligible) {
        return reply.code(403).send({
          error: 'AUDIENCE_NOT_ELIGIBLE',
          audienceSegmentId: campaign.audienceSegment.id,
        });
      }
    }

    if (
      (campaign.type === 'birthday' || campaign.type === 'promo') &&
      quantity !== 1
    ) {
      return reply.code(400).send({
        error:
          campaign.type === 'promo'
            ? 'PROMO_QUANTITY_MUST_BE_ONE'
            : 'BIRTHDAY_QUANTITY_MUST_BE_ONE',
      });
    }

    const wallet = await deriveWallet(membership.id, body.businessId);
    const entry = wallet.campaigns.find((c) => c.campaignId === campaign.id);
    if (!entry || entry.rewardsAvailable < quantity || !entry.canRedeem) {
      return reply.code(409).send({
        error:
          entry?.lockedReason === 'no_birthday'
            ? 'BIRTHDAY_REQUIRED'
            : entry?.lockedReason === 'already_redeemed'
              ? 'BIRTHDAY_ALREADY_REDEEMED'
              : entry?.lockedReason === 'outside_window'
                ? 'BIRTHDAY_OUTSIDE_WINDOW'
                : entry?.lockedReason === 'audience'
                  ? 'AUDIENCE_NOT_ELIGIBLE'
                  : entry?.lockedReason === 'outside_dates'
                    ? 'PROMO_OUTSIDE_DATES'
                    : entry?.lockedReason === 'wrong_weekday'
                      ? 'PROMO_WRONG_WEEKDAY'
                      : entry?.lockedReason === 'quota_exhausted'
                        ? 'PROMO_QUOTA_EXHAUSTED'
                        : entry?.lockedReason === 'open_voucher'
                          ? 'PROMO_OPEN_VOUCHER'
                          : 'NO_REWARD_AVAILABLE',
        lockedReason: entry?.lockedReason ?? null,
        unlocksAt: entry?.unlocksAt ?? null,
        wallet,
        pools: wallet.pools,
      });
    }

    const location =
      (await prisma.location.findFirst({
        where: { businessId: body.businessId, isOpen: true },
        orderBy: { createdAt: 'asc' },
      })) ??
      (await prisma.location.findFirst({
        where: { businessId: body.businessId },
        orderBy: { createdAt: 'asc' },
      }));
    if (!location) {
      return reply.code(400).send({ error: 'NO_LOCATION' });
    }

    const voucher = createVoucherMeta();
    const needed = campaign.stampsNeeded ?? 1;

    const tx =
      campaign.type === 'checkin'
        ? await prisma.$transaction(async (db) => {
            const consumed = await consumeCountedCheckIns(db, {
              campaignId: campaign.id,
              membershipId: membership.id,
              count: quantity * needed,
            });
            if (!consumed) {
              throw new Error('NO_REWARD_AVAILABLE');
            }
            return db.transaction.create({
              data: {
                businessId: body.businessId,
                membershipId: membership.id,
                campaignId: campaign.id,
                locationId: location.id,
                actorTeamMemberId: null,
                actorCustomerId: auth.customerId,
                type: 'redeem',
                quantity,
                unitKind: null,
                metadata: voucher,
              },
            });
          }).catch((err: unknown) => {
            if (err instanceof Error && err.message === 'NO_REWARD_AVAILABLE') {
              return null;
            }
            throw err;
          })
        : await prisma.transaction.create({
            data: {
              businessId: body.businessId,
              membershipId: membership.id,
              campaignId: campaign.id,
              locationId: location.id,
              actorTeamMemberId: null,
              actorCustomerId: auth.customerId,
              type: 'redeem',
              quantity,
              unitKind: null,
              metadata: voucher,
            },
          });
    if (!tx) {
      return reply.code(409).send({ error: 'NO_REWARD_AVAILABLE' });
    }

    const next = await deriveWallet(membership.id, body.businessId);
    const rewardTitle = campaign.rewardTitle ?? campaign.name;

    return reply.code(201).send({
      transaction: tx,
      voucherCode: voucher.voucherCode,
      voucherDisplay: voucher.voucherDisplay,
      voucherExpiresAt: voucher.expiresAt,
      voucherStatus: 'open' as const,
      rewardTitle,
      campaignName: campaign.name,
      businessId: body.businessId,
      wallet: next,
      pools: next.pools,
      campaigns: next.campaigns,
      message: `Resgatou: ${rewardTitle}`,
    });
  });

  /**
   * Histórico do cliente (todas as lojas).
   * Query: `limit` (default 50, max 100).
   * Também devolve `lots`: saldo restante por lote (ganho + validade) em todas as lojas.
   */
  app.get('/me/history', async (request) => {
    const auth = requireCustomerAuth(request);
    const query = request.query as { limit?: string };
    const limit = Math.min(
      Math.max(Number.parseInt(query.limit ?? '50', 10) || 50, 1),
      100,
    );

    const memberships = await prisma.membership.findMany({
      where: { customerId: auth.customerId },
      select: {
        id: true,
        businessId: true,
        business: {
          select: {
            id: true,
            name: true,
            logoUrl: true,
            primaryColor: true,
            stampsExpireDays: true,
            pointsExpireDays: true,
            cashbackExpireDays: true,
          },
        },
      },
    });
    const membershipIds = memberships.map((m) => m.id);
    if (membershipIds.length === 0) {
      return { items: [], lots: [] };
    }

    const [txs, wallets] = await Promise.all([
      prisma.transaction.findMany({
        where: { membershipId: { in: membershipIds } },
        orderBy: { createdAt: 'desc' },
        take: limit,
        include: {
          business: {
            select: {
              id: true,
              name: true,
              logoUrl: true,
              primaryColor: true,
              stampsExpireDays: true,
              pointsExpireDays: true,
              cashbackExpireDays: true,
            },
          },
          campaign: {
            select: { name: true, rewardTitle: true, type: true },
          },
          location: { select: { name: true } },
          actorTeamMember: { select: { displayName: true } },
        },
      }),
      Promise.all(
        memberships.map(async (m) => ({
          membership: m,
          wallet: await deriveWallet(m.id, m.businessId),
        })),
      ),
    ]);

    const lots = wallets
      .flatMap(({ membership, wallet }) =>
        wallet.lots.map((lot) => ({
          ...lot,
          businessId: membership.businessId,
          business: {
            id: membership.business.id,
            name: membership.business.name,
            logoUrl: membership.business.logoUrl,
            primaryColor: membership.business.primaryColor,
          },
        })),
      )
      .sort((a, b) => {
        if (a.expiresAt == null && b.expiresAt == null) {
          return a.earnedAt.localeCompare(b.earnedAt);
        }
        if (a.expiresAt == null) return 1;
        if (b.expiresAt == null) return -1;
        return a.expiresAt.localeCompare(b.expiresAt);
      });

    const items = txs
      .filter((tx) => !shouldOmitFromLedger(tx.metadata))
      .map((tx) => {
      const voucher = voucherFromMetadata(tx.metadata, {
        createdAt: tx.createdAt,
      });
      const pesquisa = isPesquisaCredit(tx.metadata);
      const expireDays =
        tx.unitKind === 'points'
          ? tx.business.pointsExpireDays
          : tx.unitKind === 'cashback_cents'
            ? tx.business.cashbackExpireDays
            : tx.unitKind === 'stamps'
              ? tx.business.stampsExpireDays
              : tx.amountCents != null && tx.amountCents > 0
                ? tx.business.pointsExpireDays
                : tx.business.stampsExpireDays;
      let expiresAt: string | null = null;
      if (tx.type === 'stamp' && expireDays != null && expireDays > 0) {
        const earned = new Date(tx.createdAt);
        const day = new Date(
          Date.UTC(
            earned.getUTCFullYear(),
            earned.getUTCMonth(),
            earned.getUTCDate(),
          ),
        );
        day.setUTCDate(day.getUTCDate() + expireDays);
        expiresAt = day.toISOString().slice(0, 10);
      }
      return {
        id: tx.id,
        type: tx.type,
        quantity: tx.quantity,
        unitKind: tx.unitKind,
        amountCents: tx.amountCents,
        createdAt: tx.createdAt,
        expiresAt,
        business: {
          id: tx.business.id,
          name: tx.business.name,
          logoUrl: tx.business.logoUrl,
          primaryColor: tx.business.primaryColor,
        },
        campaign: tx.campaign,
        location: tx.location,
        actorName: tx.actorTeamMember?.displayName ?? null,
        voucherCode: voucher?.voucherCode ?? null,
        voucherDisplay: voucher?.voucherDisplay ?? null,
        voucherStatus: voucher?.status ?? null,
        voucherUsedAt: voucher?.usedAt ?? null,
        voucherExpiresAt: voucher?.expiresAt ?? null,
        rewardTitle:
          tx.campaign?.rewardTitle ?? tx.campaign?.name ?? null,
        source: pesquisa ? 'pesquisa' : null,
        sourceLabel: pesquisa ? metaString(tx.metadata, 'label') : null,
      };
    });

    return { items, lots };
  });
};
