import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { prisma, CampaignStatus, CampaignType } from '@frego/db';
import { requireAuth } from '../plugins/auth.js';
import { loadBilling } from '../lib/billing.js';
import {
  computeCampaignPerformance,
  countMembershipsByRules,
  parseAudienceRules,
} from '../lib/audience.js';
import {
  queueCampaignAudiencePush,
  shouldQueueCampaignAudiencePush,
} from '../lib/push/campaign-notify.js';
import { civilYmd, normalizeWeekdays } from '../lib/promo.js';
import {
  nextActivatedAt,
  resolveCartelaWrite,
} from '../lib/stamp-destination.js';
import { endOpenCheckIns, newCheckInToken, publicCheckIn, removeOneCheckIn, rotateCheckInToken } from '../lib/check-in.js';

function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function addDays(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

function performanceRange(range: '7d' | '30d' | '90d', now = new Date()) {
  const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
  const to = now;
  const from = addDays(startOfDay(now), -(days - 1));
  return { from, to, days };
}

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const campaignFields = z.object({
  name: z.string().min(1).max(80),
  type: z
    .enum(['stamps', 'spend', 'birthday', 'cashback', 'promo', 'checkin'])
    .default('stamps'),
  status: z.nativeEnum(CampaignStatus).optional(),
  stampsNeeded: z.number().int().positive().max(10_000).optional(),
  pointsPerReal: z.number().int().positive().max(1000).optional(),
  rewardTitle: z.string().max(80).optional(),
  rewardDescription: z
    .union([z.string().max(200), z.null()])
    .optional()
    .transform((v) => {
      if (v == null) return v;
      const trimmed = v.trim();
      return trimmed.length ? trimmed : null;
    }),
  rewardImageUrl: z
    .union([z.string().url().max(2000), z.literal(''), z.null()])
    .optional()
    .transform((v) => (v === '' || v === undefined ? undefined : v)),
  locationIds: z.array(z.string()).optional(),
  cashbackPercent: z.number().int().min(0).max(100).optional(),
  audienceSegmentId: z
    .union([z.string().min(1), z.literal(''), z.null()])
    .optional()
    .transform((v) => (v === '' ? null : v === undefined ? undefined : v)),
  startsOn: z
    .union([isoDay, z.literal(''), z.null()])
    .optional()
    .transform((v) => (v === '' || v === undefined ? undefined : v)),
  endsOn: z
    .union([isoDay, z.literal(''), z.null()])
    .optional()
    .transform((v) => (v === '' || v === undefined ? undefined : v)),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  redeemMax: z
    .union([z.number().int().min(1).max(999), z.null()])
    .optional(),
  redeemPeriod: z
    .union([
      z.enum(['day', 'week', 'month', 'year', 'campaign']),
      z.null(),
    ])
    .optional(),
  cartela: z.boolean().optional(),
  birthdayWindow: z.enum(['days', 'month']).optional(),
  birthdayWindowDays: z.number().int().min(1).max(90).optional(),
});

function parseDateOnly(value: string | null | undefined): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return new Date(`${value}T00:00:00.000Z`);
}

function noMetaType(type: string) {
  return type === 'birthday' || type === 'cashback' || type === 'promo';
}

function birthdayWindowWrite(
  body: {
    type?: string;
    birthdayWindow?: 'days' | 'month';
    birthdayWindowDays?: number;
  },
  existing?: {
    type: string;
    birthdayWindow: 'days' | 'month';
    birthdayWindowDays: number;
  } | null,
): { birthdayWindow: 'days' | 'month'; birthdayWindowDays: number } | null {
  const type = body.type ?? existing?.type;
  if (type !== 'birthday') return null;
  const treatAsCreate = !existing || existing.type !== 'birthday';
  return {
    birthdayWindow:
      body.birthdayWindow ??
      (treatAsCreate ? 'days' : existing.birthdayWindow),
    birthdayWindowDays:
      body.birthdayWindowDays ??
      (treatAsCreate ? 7 : existing.birthdayWindowDays),
  };
}

function promoError(
  body: {
    type: string;
    startsOn?: string | null;
    endsOn?: string | null;
    redeemMax?: number | null;
    redeemPeriod?: string | null;
    rewardTitle?: string;
  },
): string | null {
  if (body.type === 'promo' && !(body.rewardTitle?.trim())) {
    return 'REWARD_TITLE_REQUIRED';
  }
  const start = body.startsOn ?? null;
  const end = body.endsOn ?? null;
  if (start && end && start > end) return 'INVALID_PROMO_DATES';
  if (body.type !== 'promo' && body.type !== 'stamps' && body.type !== 'checkin') {
    return null;
  }
  if (body.redeemMax != null && !body.redeemPeriod) {
    return 'REDEEM_PERIOD_REQUIRED';
  }
  return null;
}

type RedeemPeriod = 'day' | 'week' | 'month' | 'year' | 'campaign';

function asRedeemPeriod(value: string | null | undefined): RedeemPeriod | null {
  if (
    value === 'day' ||
    value === 'week' ||
    value === 'month' ||
    value === 'year' ||
    value === 'campaign'
  ) {
    return value;
  }
  return null;
}

function stampQuotaWrite(
  body: {
    redeemMax?: number | null;
    redeemPeriod?: RedeemPeriod | null;
  },
  existing?: {
    type: string;
    redeemMax: number | null;
    redeemPeriod: string | null;
  },
) {
  const treatAsCreate =
    !existing || (existing.type !== 'stamps' && existing.type !== 'checkin');
  if (body.redeemMax === null) {
    return { redeemMax: null as number | null, redeemPeriod: null as RedeemPeriod | null };
  }
  if (body.redeemMax === undefined && body.redeemPeriod === undefined) {
    if (treatAsCreate) {
      return { redeemMax: null as number | null, redeemPeriod: null as RedeemPeriod | null };
    }
    return {
      redeemMax: existing.redeemMax,
      redeemPeriod: asRedeemPeriod(existing.redeemPeriod),
    };
  }
  const redeemMax =
    body.redeemMax !== undefined ? body.redeemMax : (existing?.redeemMax ?? null);
  const redeemPeriod =
    redeemMax == null
      ? null
      : body.redeemPeriod !== undefined
        ? body.redeemPeriod
        : asRedeemPeriod(existing?.redeemPeriod);
  return { redeemMax, redeemPeriod };
}

function scheduleDates(
  body: { startsOn?: string | null; endsOn?: string | null },
  existing?: { startsOn: Date | null; endsOn: Date | null },
) {
  return {
    startsOn:
      body.startsOn !== undefined
        ? (parseDateOnly(body.startsOn) ?? null)
        : (existing?.startsOn ?? null),
    endsOn:
      body.endsOn !== undefined
        ? (parseDateOnly(body.endsOn) ?? null)
        : (existing?.endsOn ?? null),
  };
}

function promoWriteData(
  body: {
    type?: string;
    startsOn?: string | null;
    endsOn?: string | null;
    weekdays?: number[];
    redeemMax?: number | null;
    redeemPeriod?: 'day' | 'week' | 'month' | 'year' | 'campaign' | null;
  },
  existing?: {
    type: string;
    startsOn: Date | null;
    endsOn: Date | null;
    weekdays: number[];
    redeemMax: number | null;
    redeemPeriod: string | null;
  },
) {
  const type = body.type ?? existing?.type ?? 'stamps';
  const dates = scheduleDates(body, existing);
  if (type === 'stamps' || type === 'checkin') {
    const quota = stampQuotaWrite(body, existing);
    if (type === 'checkin') {
      return {
        startsOn: null,
        endsOn: null,
        weekdays: [] as number[],
        redeemMax: quota.redeemMax,
        redeemPeriod: quota.redeemPeriod,
      };
    }
    return {
      ...dates,
      weekdays: [] as number[],
      redeemMax: quota.redeemMax,
      redeemPeriod: quota.redeemPeriod,
    };
  }
  if (type !== 'promo') {
    return {
      ...dates,
      weekdays: [] as number[],
      redeemMax: null as number | null,
      redeemPeriod: null as null,
    };
  }

  const treatAsCreate = !existing || existing.type !== 'promo';
  const weekdays =
    body.weekdays !== undefined
      ? normalizeWeekdays(body.weekdays)
      : treatAsCreate
        ? []
        : normalizeWeekdays(existing.weekdays);
  const defaultLimit =
    treatAsCreate && body.redeemMax === undefined && body.redeemPeriod === undefined;
  const redeemMax =
    body.redeemMax !== undefined
      ? body.redeemMax
      : defaultLimit
        ? 1
        : treatAsCreate
          ? 1
          : existing.redeemMax;
  const redeemPeriod =
    body.redeemMax === null
      ? null
      : body.redeemPeriod !== undefined
        ? body.redeemPeriod
        : defaultLimit || treatAsCreate
          ? 'campaign'
          : (existing.redeemPeriod as
              | 'day'
              | 'week'
              | 'month'
              | 'year'
              | 'campaign'
              | null);

  return { ...dates, weekdays, redeemMax, redeemPeriod };
}

async function assertAudienceBelongs(
  businessId: string,
  audienceSegmentId: string | null | undefined,
) {
  if (!audienceSegmentId) return true;
  const seg = await prisma.audienceSegment.findFirst({
    where: { id: audienceSegmentId, businessId },
    select: { id: true },
  });
  return Boolean(seg);
}

async function assertSingleActiveOfType(
  businessId: string,
  status: CampaignStatus | string | undefined,
  type: string,
  onlyType: 'birthday' | 'cashback' | 'checkin',
  excludeId?: string,
) {
  if (type !== onlyType || status !== 'active') return null;
  const existing = await prisma.campaign.findFirst({
    where: {
      businessId,
      type: onlyType,
      status: 'active',
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true, name: true },
  });
  return existing;
}

async function assertSingleActiveBirthday(
  businessId: string,
  status: CampaignStatus | string | undefined,
  type: string,
  excludeId?: string,
) {
  return assertSingleActiveOfType(
    businessId,
    status,
    type,
    'birthday',
    excludeId,
  );
}

export async function patchBusinessCampaign(input: {
  businessId: string;
  campaignId: string;
  body: unknown;
  log?: (msg: string, extra?: Record<string, unknown>) => void;
}) {
  const body = campaignFields.partial().parse(input.body);
  const existing = await prisma.campaign.findFirst({
    where: { id: input.campaignId, businessId: input.businessId },
  });
  if (!existing) {
    return { ok: false as const, status: 404, body: { error: 'NOT_FOUND' } };
  }

  const nextType = body.type ?? existing.type;
  const nextStatus = body.status ?? existing.status;

  if (
    nextType === 'spend' &&
    nextStatus === 'active' &&
    body.pointsPerReal == null &&
    existing.pointsPerReal == null
  ) {
    return {
      ok: false as const,
      status: 400,
      body: { error: 'POINTS_PER_REAL_REQUIRED' },
    };
  }

  const nextCashbackPercent =
    body.cashbackPercent !== undefined
      ? body.cashbackPercent
      : existing.cashbackPercent;
  if (
    nextType === 'cashback' &&
    nextStatus === 'active' &&
    !(nextCashbackPercent && nextCashbackPercent > 0)
  ) {
    return {
      ok: false as const,
      status: 400,
      body: { error: 'CASHBACK_PERCENT_REQUIRED' },
    };
  }

  const nextReward =
    body.rewardTitle !== undefined ? body.rewardTitle : existing.rewardTitle;
  if (
    (nextType === 'birthday' || nextType === 'promo') &&
    !(nextReward?.trim())
  ) {
    return {
      ok: false as const,
      status: 400,
      body: { error: 'REWARD_TITLE_REQUIRED' },
    };
  }
  const promoErr = promoError({
    type: nextType,
    startsOn:
      body.startsOn !== undefined ? body.startsOn : civilYmd(existing.startsOn),
    endsOn:
      body.endsOn !== undefined ? body.endsOn : civilYmd(existing.endsOn),
    redeemMax:
      body.redeemMax !== undefined ? body.redeemMax : existing.redeemMax,
    redeemPeriod:
      body.redeemPeriod !== undefined
        ? body.redeemPeriod
        : existing.redeemPeriod,
    rewardTitle: nextReward ?? undefined,
  });
  if (promoErr) {
    return { ok: false as const, status: 400, body: { error: promoErr } };
  }

  if (
    body.audienceSegmentId &&
    !(await assertAudienceBelongs(input.businessId, body.audienceSegmentId))
  ) {
    return {
      ok: false as const,
      status: 400,
      body: { error: 'INVALID_AUDIENCE' },
    };
  }

  const dupBirthday = await assertSingleActiveBirthday(
    input.businessId,
    nextStatus,
    nextType,
    input.campaignId,
  );
  if (dupBirthday) {
    return {
      ok: false as const,
      status: 409,
      body: {
        error: 'BIRTHDAY_CAMPAIGN_EXISTS',
        existingId: dupBirthday.id,
        existingName: dupBirthday.name,
      },
    };
  }

  if (
    existing.activatedAt &&
    existing.type === 'checkin' &&
    nextType !== 'checkin'
  ) {
    return {
      ok: false as const,
      status: 409,
      body: { error: 'CHECKIN_PROMISE_LOCKED' },
    };
  }
  if (existing.activatedAt && nextType === 'checkin') {
    const nextNeeded = body.stampsNeeded ?? existing.stampsNeeded;
    const nextTitle =
      body.rewardTitle !== undefined ? body.rewardTitle : existing.rewardTitle;
    const nextDescription =
      body.rewardDescription !== undefined
        ? body.rewardDescription
        : existing.rewardDescription;
    const nextImage =
      body.rewardImageUrl !== undefined
        ? body.rewardImageUrl
        : existing.rewardImageUrl;
    if (
      nextNeeded !== existing.stampsNeeded ||
      (nextTitle ?? '') !== (existing.rewardTitle ?? '') ||
      (nextDescription ?? null) !== (existing.rewardDescription ?? null) ||
      (nextImage ?? null) !== (existing.rewardImageUrl ?? null)
    ) {
      return {
        ok: false as const,
        status: 409,
        body: { error: 'CHECKIN_PROMISE_LOCKED' },
      };
    }
  }
  if (nextType === 'checkin') {
    const audience =
      body.audienceSegmentId !== undefined
        ? body.audienceSegmentId
        : existing.audienceSegmentId;
    if (audience) {
      return {
        ok: false as const,
        status: 400,
        body: { error: 'CHECKIN_NO_AUDIENCE' },
      };
    }
    if (nextStatus === 'active') {
      const title =
        body.rewardTitle !== undefined ? body.rewardTitle : existing.rewardTitle;
      const needed = body.stampsNeeded ?? existing.stampsNeeded;
      if (!title?.trim()) {
        return {
          ok: false as const,
          status: 400,
          body: { error: 'REWARD_TITLE_REQUIRED' },
        };
      }
      if (!needed || needed < 1) {
        return {
          ok: false as const,
          status: 400,
          body: { error: 'CHECKIN_COUNT_REQUIRED' },
        };
      }
    }
  }

  const dupCheckIn = await assertSingleActiveOfType(
    input.businessId,
    nextStatus,
    nextType,
    'checkin',
    input.campaignId,
  );
  if (dupCheckIn) {
    return {
      ok: false as const,
      status: 409,
      body: {
        error: 'CHECKIN_CAMPAIGN_EXISTS',
        existingId: dupCheckIn.id,
        existingName: dupCheckIn.name,
      },
    };
  }

  const {
    locationIds,
    audienceSegmentId,
    startsOn: _startsOn,
    endsOn: _endsOn,
    weekdays: _weekdays,
    redeemMax: _redeemMax,
    redeemPeriod: _redeemPeriod,
    cartela: requestedCartela,
    birthdayWindow: _birthdayWindow,
    birthdayWindowDays: _birthdayWindowDays,
    ...data
  } = body;
  const cartelaWrite = resolveCartelaWrite({
    nextType,
    requested: requestedCartela,
    existing: {
      type: existing.type,
      cartela: existing.cartela,
      activatedAt: existing.activatedAt,
    },
  });
  if (!cartelaWrite.ok) {
    return {
      ok: false as const,
      status: cartelaWrite.error === 'CARTELA_LOCKED' ? 409 : 400,
      body: { error: cartelaWrite.error, message: cartelaWrite.message },
    };
  }
  const promo = promoWriteData({ ...body, type: nextType }, existing);
  const birthday = birthdayWindowWrite({ ...body, type: nextType }, existing);
  const campaign = await prisma.$transaction(async (tx) => {
    const clearLocations = nextType === 'checkin';
    if (locationIds || clearLocations) {
      await tx.campaignLocation.deleteMany({
        where: { campaignId: input.campaignId },
      });
      if (!clearLocations && locationIds?.length) {
        await tx.campaignLocation.createMany({
          data: locationIds.map((locationId: string) => ({
            campaignId: input.campaignId,
            locationId,
          })),
        });
      }
    }
    if (
      nextType === 'checkin' &&
      nextStatus === 'archived' &&
      existing.status !== 'archived'
    ) {
      await endOpenCheckIns(tx, input.campaignId);
    }
    return tx.campaign.update({
      where: { id: input.campaignId },
      data: {
        ...data,
        type: data.type as CampaignType | undefined,
        stampsNeeded: noMetaType(nextType)
          ? 1
          : (data.stampsNeeded ?? existing.stampsNeeded),
        pointsPerReal:
          nextType === 'stamps' ||
          nextType === 'birthday' ||
          nextType === 'cashback' ||
          nextType === 'promo' ||
          nextType === 'checkin'
            ? null
            : (data.pointsPerReal ?? existing.pointsPerReal ?? 1),
        cashbackPercent:
          nextType === 'cashback'
            ? (data.cashbackPercent ?? existing.cashbackPercent ?? 0)
            : null,
        startsOn: promo.startsOn,
        endsOn: promo.endsOn,
        weekdays: promo.weekdays,
        redeemMax: promo.redeemMax,
        redeemPeriod: promo.redeemPeriod,
        ...(birthday ?? {}),
        ...(nextType === 'checkin'
          ? { audienceSegmentId: null }
          : audienceSegmentId !== undefined
            ? { audienceSegmentId }
            : {}),
        ...(nextType === 'checkin' && !existing.checkInToken
          ? { checkInToken: newCheckInToken() }
          : {}),
        cartela: cartelaWrite.cartela,
        activatedAt: nextActivatedAt(existing.activatedAt, nextStatus),
      },
      include: {
        locations: true,
        audienceSegment: { select: { id: true, name: true } },
      },
    });
  });

  const nextAudienceId =
    audienceSegmentId !== undefined
      ? audienceSegmentId
      : existing.audienceSegmentId;
  if (
    shouldQueueCampaignAudiencePush({
      previousStatus: existing.status,
      nextStatus: campaign.status,
      audienceSegmentId: nextAudienceId,
      alreadySent: Boolean(existing.audiencePushSentAt),
    })
  ) {
    queueCampaignAudiencePush({
      campaignId: campaign.id,
      businessId: input.businessId,
      log: input.log ?? (() => {}),
    });
  }

  return { ok: true as const, campaign };
}

export const campaignRoutes: FastifyPluginAsync = async (app) => {
  app.get('/campaigns', async (request) => {
    const auth = requireAuth(request);
    const campaigns = await prisma.campaign.findMany({
      where: { businessId: auth.businessId },
      include: {
        locations: true,
        audienceSegment: {
          select: { id: true, name: true, rules: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const withAudience = await Promise.all(
      campaigns.map(async (c) => {
        let audienceMemberCount: number | null = null;
        if (c.audienceSegment) {
          audienceMemberCount = await countMembershipsByRules(
            auth.businessId,
            parseAudienceRules(c.audienceSegment.rules),
          );
        }
        return {
          ...c,
          audienceSegment: c.audienceSegment
            ? {
                id: c.audienceSegment.id,
                name: c.audienceSegment.name,
                memberCount: audienceMemberCount,
              }
            : null,
          audienceMemberCount,
        };
      }),
    );

    return { campaigns: withAudience };
  });

  app.get('/campaigns/:id/performance', async (request, reply) => {
    const auth = requireAuth(request);
    const { id } = request.params as { id: string };
    const { range } = z
      .object({ range: z.enum(['7d', '30d', '90d']).default('30d') })
      .parse(request.query);
    const window = performanceRange(range);
    const performance = await computeCampaignPerformance(
      auth.businessId,
      id,
      window,
    );
    if (!performance) {
      return reply.code(404).send({ error: 'NOT_FOUND' });
    }
    return {
      range,
      from: window.from.toISOString(),
      to: window.to.toISOString(),
      performance,
    };
  });

  app.post('/campaigns', async (request, reply) => {
    const auth = requireAuth(request);
    if (auth.role === 'employee') {
      return reply.code(403).send({ error: 'FORBIDDEN' });
    }
    const body = campaignFields.parse(request.body);
    const status = body.status ?? CampaignStatus.draft;

    if (body.type === 'spend' && status === 'active' && !body.pointsPerReal) {
      return reply.code(400).send({ error: 'POINTS_PER_REAL_REQUIRED' });
    }
    if (body.type === 'cashback' && status === 'active' && !(body.cashbackPercent && body.cashbackPercent > 0)) {
      return reply.code(400).send({ error: 'CASHBACK_PERCENT_REQUIRED' });
    }
    if (body.type === 'birthday' && !(body.rewardTitle?.trim())) {
      return reply.code(400).send({ error: 'REWARD_TITLE_REQUIRED' });
    }
    const promoErr = promoError(body);
    if (promoErr) {
      return reply.code(400).send({ error: promoErr });
    }

    if (
      body.audienceSegmentId &&
      !(await assertAudienceBelongs(auth.businessId, body.audienceSegmentId))
    ) {
      return reply.code(400).send({ error: 'INVALID_AUDIENCE' });
    }
    if (body.audienceSegmentId) {
      const billing = await loadBilling(auth.businessId);
      if (billing && !billing.access.features.audiences) {
        return reply.code(403).send({ error: 'PLAN_REQUIRED', feature: 'audiences' });
      }
    }

    const dupBirthday = await assertSingleActiveBirthday(
      auth.businessId,
      status,
      body.type,
    );
    if (dupBirthday) {
      return reply.code(409).send({
        error: 'BIRTHDAY_CAMPAIGN_EXISTS',
        existingId: dupBirthday.id,
        existingName: dupBirthday.name,
      });
    }
    if (body.type === 'checkin' && body.audienceSegmentId) {
      return reply.code(400).send({ error: 'CHECKIN_NO_AUDIENCE' });
    }
    if (body.type === 'checkin' && status === 'active') {
      if (!body.rewardTitle?.trim()) {
        return reply.code(400).send({ error: 'REWARD_TITLE_REQUIRED' });
      }
      if (!body.stampsNeeded || body.stampsNeeded < 1) {
        return reply.code(400).send({ error: 'CHECKIN_COUNT_REQUIRED' });
      }
    }
    const dupCheckIn = await assertSingleActiveOfType(
      auth.businessId,
      status,
      body.type,
      'checkin',
    );
    if (dupCheckIn) {
      return reply.code(409).send({
        error: 'CHECKIN_CAMPAIGN_EXISTS',
        existingId: dupCheckIn.id,
        existingName: dupCheckIn.name,
      });
    }

    const stampsNeeded = noMetaType(body.type)
      ? 1
      : (body.stampsNeeded ?? (body.type === 'spend' ? 100 : 10));
    const promo = promoWriteData(body);
    const birthday = birthdayWindowWrite(body);
    const cartelaWrite = resolveCartelaWrite({
      nextType: body.type,
      requested: body.cartela,
      existing: null,
    });
    if (!cartelaWrite.ok) {
      return reply.code(400).send({
        error: cartelaWrite.error,
        message: cartelaWrite.message,
      });
    }

    const campaign = await prisma.campaign.create({
      data: {
        businessId: auth.businessId,
        name: body.name,
        type: body.type as CampaignType,
        status,
        cartela: cartelaWrite.cartela,
        activatedAt: nextActivatedAt(null, status),
        stampsNeeded,
        pointsPerReal:
          body.type === 'spend' ? (body.pointsPerReal ?? 1) : null,
        cashbackPercent:
          body.type === 'cashback' ? (body.cashbackPercent ?? 0) : null,
        rewardTitle: body.rewardTitle,
        rewardDescription: body.rewardDescription,
        rewardImageUrl:
          body.rewardImageUrl === undefined ? undefined : body.rewardImageUrl,
        audienceSegmentId:
          body.type === 'checkin' ? null : (body.audienceSegmentId ?? null),
        checkInToken: body.type === 'checkin' ? newCheckInToken() : null,
        startsOn: promo.startsOn,
        endsOn: promo.endsOn,
        weekdays: promo.weekdays,
        redeemMax: promo.redeemMax,
        redeemPeriod: promo.redeemPeriod,
        ...(birthday ?? {}),
        locations:
          body.type === 'checkin' || !body.locationIds?.length
            ? undefined
            : {
                create: body.locationIds.map((locationId) => ({ locationId })),
              },
      },
      include: {
        locations: true,
        audienceSegment: { select: { id: true, name: true } },
      },
    });

    if (
      shouldQueueCampaignAudiencePush({
        previousStatus: null,
        nextStatus: campaign.status,
        audienceSegmentId: campaign.audienceSegmentId,
      })
    ) {
      queueCampaignAudiencePush({
        campaignId: campaign.id,
        businessId: auth.businessId,
        log: (msg, extra) => request.log.info(extra ?? {}, msg),
      });
    }

    return reply.code(201).send({ campaign });
  });

  app.patch('/campaigns/:id', async (request, reply) => {
    const auth = requireAuth(request);
    if (auth.role === 'employee') {
      return reply.code(403).send({ error: 'FORBIDDEN' });
    }
    const { id } = request.params as { id: string };
    const audienceId = (
      request.body as { audienceSegmentId?: string | null } | null
    )?.audienceSegmentId;
    if (audienceId) {
      const billing = await loadBilling(auth.businessId);
      if (billing && !billing.access.features.audiences) {
        return reply.code(403).send({ error: 'PLAN_REQUIRED', feature: 'audiences' });
      }
    }
    const result = await patchBusinessCampaign({
      businessId: auth.businessId,
      campaignId: id,
      body: request.body,
      log: (msg, extra) => request.log.info(extra ?? {}, msg),
    });
    if (!result.ok) return reply.code(result.status).send(result.body);
    return { campaign: result.campaign };
  });

  app.delete('/campaigns/:id', async (request, reply) => {
    const auth = requireAuth(request);
    if (auth.role === 'employee') {
      return reply.code(403).send({ error: 'FORBIDDEN' });
    }
    const { id } = request.params as { id: string };
    const existing = await prisma.campaign.findFirst({
      where: { id, businessId: auth.businessId },
    });
    if (!existing) {
      return reply.code(404).send({ error: 'NOT_FOUND' });
    }
    if (existing.cartela) {
      const txs = await prisma.transaction.count({
        where: { campaignId: id },
      });
      if (txs > 0) {
        return reply.code(409).send({
          error: 'CARTELA_KEEP',
          message:
            'Arquive a cartela. Os carimbos dela não voltam para o saldo compartilhado.',
        });
      }
    }
    await prisma.campaign.delete({ where: { id } });
    return { ok: true };
  });

  app.post('/campaigns/:id/check-in-token', async (request, reply) => {
    const auth = requireAuth(request);
    if (auth.role === 'employee') {
      return reply.code(403).send({ error: 'FORBIDDEN' });
    }
    const { id } = request.params as { id: string };
    const existing = await prisma.campaign.findFirst({
      where: { id, businessId: auth.businessId, type: 'checkin' },
      select: { id: true },
    });
    if (!existing) return reply.code(404).send({ error: 'NOT_FOUND' });
    return rotateCheckInToken(id);
  });

  app.post('/campaigns/:id/check-ins/remove', async (request, reply) => {
    const auth = requireAuth(request);
    const { id } = request.params as { id: string };
    const body = z
      .object({ membershipId: z.string().min(1) })
      .parse(request.body);
    const campaign = await prisma.campaign.findFirst({
      where: { id, businessId: auth.businessId, type: 'checkin' },
      select: { id: true },
    });
    if (!campaign) return reply.code(404).send({ error: 'NOT_FOUND' });
    const membership = await prisma.membership.findFirst({
      where: { id: body.membershipId, businessId: auth.businessId },
      select: { id: true },
    });
    if (!membership) {
      return reply.code(404).send({ error: 'MEMBERSHIP_NOT_FOUND' });
    }
    const removed = await removeOneCheckIn({
      businessId: auth.businessId,
      campaignId: id,
      membershipId: membership.id,
    });
    if (!removed) return reply.code(404).send({ error: 'NOTHING_TO_REMOVE' });
    return removed;
  });

  app.get('/public/check-ins/:token', async (request, reply) => {
    const { token } = request.params as { token: string };
    const card = await publicCheckIn(token);
    if (!card) return reply.code(404).send({ error: 'NOT_FOUND' });
    return card;
  });
};
