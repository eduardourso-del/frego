import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { prisma } from '@frego/db';
import { requireAuth } from '../plugins/auth.js';
import { loadBilling, locationIsOperable, presentBilling } from '../lib/billing.js';
import { normalizeCnpj } from '../lib/cnpj.js';
import { activeEarnKindsForBusiness, type EarnKind } from '../lib/earn-kinds.js';
import { closeToldExpiryNotices } from '../lib/notify/close-told-expiry.js';
import { storeLocationPoint } from '../lib/geocode.js';
import {
  locationAddressData,
  operatingAddressSchema,
  parseOperatingAddress,
  syncBusinessFuso,
} from '../lib/operating-address.js';

const hexColor = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, 'Use hex #RRGGBB');

/** null = não expira; 1–3650 dias a partir do ganho. */
const expireDays = z.number().int().min(1).max(3650).nullable();

const updateBody = z.object({
  name: z.string().min(1).max(80).optional(),
  type: z.string().min(1).max(40).optional(),
  slogan: z.string().max(160).nullable().optional(),
  logoUrl: z.string().url().nullable().optional(),
  heroImageUrl: z.string().url().nullable().optional(),
  primaryColor: hexColor.optional(),
  primaryColorDark: hexColor.optional(),
  /** Reais gastos para ganhar 1 ponto no acúmulo (pool da loja). */
  pointsPerReal: z.number().int().positive().max(1000).optional(),
  cashbackPercent: z.number().int().min(0).max(100).optional(),
  cashbackMaxCents: z.number().int().positive().max(10_000_000).nullable().optional(),
  cashbackMinPurchaseCents: z
    .number()
    .int()
    .positive()
    .max(10_000_000)
    .nullable()
    .optional(),
  /** Múltiplo, from 2 up. Null clears it. */
  cashbackUseMultiple: z.number().int().min(2).max(1_000_000).nullable().optional(),
  stampsExpireDays: expireDays.optional(),
  pointsExpireDays: expireDays.optional(),
  cashbackExpireDays: expireDays.optional(),
  /** Antecedência. Off keeps the day count and sends no wallet Lembrete. */
  expiryNoticeEnabled: z.boolean().optional(),
  expiryNoticeDays: z.number().int().min(1).max(30).optional(),
  slug: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'slug em minúsculas-com-hífen')
    .max(60)
    .nullable()
    .optional(),
  /** Preenchido só se o cadastro ficou sem CNPJ. Não apaga nem troca um já salvo. */
  cnpj: z.string().trim().max(18).optional(),
});

const updateLocationBody = z.object({
  name: z.string().min(2).max(80).optional(),
  address: operatingAddressSchema.optional(),
  isOpen: z.boolean().optional(),
});

function publicBusiness(b: {
  id: string;
  name: string;
  type: string;
  logoUrl: string | null;
  heroImageUrl: string | null;
  primaryColor: string;
  primaryColorDark: string;
  slogan: string | null;
  slug: string | null;
  cnpj: string | null;
  status: string;
  pointsPerReal: number;
  cashbackPercent: number;
  cashbackMaxCents: number | null;
  cashbackMinPurchaseCents: number | null;
  cashbackUseMultiple: number | null;
  stampsExpireDays: number | null;
  pointsExpireDays: number | null;
  cashbackExpireDays: number | null;
  expiryNoticeEnabled: boolean;
  expiryNoticeDays: number;
  timeZone: string | null;
}, activeEarnKinds: EarnKind[] = []) {
  return {
    id: b.id,
    name: b.name,
    type: b.type,
    logoUrl: b.logoUrl,
    heroImageUrl: b.heroImageUrl,
    primaryColor: b.primaryColor,
    primaryColorDark: b.primaryColorDark,
    slogan: b.slogan,
    slug: b.slug,
    cnpj: b.cnpj,
    status: b.status,
    pointsPerReal: b.pointsPerReal,
    cashbackPercent: b.cashbackPercent,
    cashbackMaxCents: b.cashbackMaxCents,
    cashbackMinPurchaseCents: b.cashbackMinPurchaseCents,
    cashbackUseMultiple: b.cashbackUseMultiple,
    stampsExpireDays: b.stampsExpireDays,
    pointsExpireDays: b.pointsExpireDays,
    cashbackExpireDays: b.cashbackExpireDays,
    expiryNoticeEnabled: b.expiryNoticeEnabled,
    expiryNoticeDays: b.expiryNoticeDays,
    timeZone: b.timeZone,
    activeEarnKinds,
  };
}

async function businessForMember(
  auth: { teamMemberId: string; role: string },
  business: Parameters<typeof publicBusiness>[0],
  activeEarnKinds: EarnKind[],
) {
  const [member, loaded] = await Promise.all([
    prisma.teamMember.findUnique({
      where: { id: auth.teamMemberId },
      select: { displayName: true },
    }),
    loadBilling(business.id),
  ]);
  return {
    business: {
      ...publicBusiness(business, activeEarnKinds),
      role: auth.role,
      displayName: member?.displayName ?? null,
      billing: loaded ? presentBilling(loaded.account, loaded.access) : null,
    },
  };
}

export const businessRoutes: FastifyPluginAsync = async (app) => {
  /** Perfil + branding do tenant autenticado — só este negócio. */
  app.get('/business', async (request) => {
    const auth = requireAuth(request);
    const business = await prisma.business.findUniqueOrThrow({
      where: { id: auth.businessId },
    });
    const activeEarnKinds = await activeEarnKindsForBusiness(business.id);
    return businessForMember(auth, business, activeEarnKinds);
  });

  /** Atualiza experiência da loja (nome, cores, logo, slogan). Owner/manager. */
  app.patch('/business', async (request, reply) => {
    const auth = requireAuth(request);
    if (auth.role === 'employee') {
      return reply.code(403).send({ error: 'FORBIDDEN' });
    }
    const body = updateBody.parse(request.body);

    if (body.slug) {
      const taken = await prisma.business.findFirst({
        where: { slug: body.slug, NOT: { id: auth.businessId } },
      });
      if (taken) {
        return reply.code(409).send({ error: 'SLUG_TAKEN' });
      }
    }

    let closeExpiry = false;
    if (body.expiryNoticeEnabled === false) {
      const current = await prisma.business.findUniqueOrThrow({
        where: { id: auth.businessId },
        select: { expiryNoticeEnabled: true },
      });
      closeExpiry = current.expiryNoticeEnabled;
    }

    let cnpj: string | undefined;
    if (body.cnpj?.trim()) {
      const parsed = normalizeCnpj(body.cnpj);
      if (parsed === 'invalid' || !parsed) {
        return reply.code(400).send({ error: 'INVALID_TAX_ID' });
      }
      const current = await prisma.business.findUniqueOrThrow({
        where: { id: auth.businessId },
        select: { cnpj: true },
      });
      if (current.cnpj && current.cnpj !== parsed) {
        return reply.code(409).send({ error: 'CNPJ_ALREADY_SET' });
      }
      if (!current.cnpj) {
        const taken = await prisma.business.findUnique({
          where: { cnpj: parsed },
        });
        if (taken) {
          return reply.code(409).send({ error: 'TAX_ID_TAKEN' });
        }
        cnpj = parsed;
      }
    }

    const business = await prisma.business.update({
      where: { id: auth.businessId },
      data: {
        name: body.name,
        type: body.type,
        slogan: body.slogan === undefined ? undefined : body.slogan,
        logoUrl: body.logoUrl === undefined ? undefined : body.logoUrl,
        heroImageUrl:
          body.heroImageUrl === undefined ? undefined : body.heroImageUrl,
        primaryColor: body.primaryColor,
        primaryColorDark: body.primaryColorDark,
        pointsPerReal: body.pointsPerReal,
        cashbackPercent: body.cashbackPercent,
        cashbackMaxCents:
          body.cashbackMaxCents === undefined
            ? undefined
            : body.cashbackMaxCents,
        cashbackMinPurchaseCents:
          body.cashbackMinPurchaseCents === undefined
            ? undefined
            : body.cashbackMinPurchaseCents,
        cashbackUseMultiple:
          body.cashbackUseMultiple === undefined
            ? undefined
            : body.cashbackUseMultiple,
        stampsExpireDays:
          body.stampsExpireDays === undefined
            ? undefined
            : body.stampsExpireDays,
        pointsExpireDays:
          body.pointsExpireDays === undefined
            ? undefined
            : body.pointsExpireDays,
        cashbackExpireDays:
          body.cashbackExpireDays === undefined
            ? undefined
            : body.cashbackExpireDays,
        expiryNoticeEnabled: body.expiryNoticeEnabled,
        expiryNoticeDays: body.expiryNoticeDays,
        slug: body.slug === undefined ? undefined : body.slug,
        cnpj,
      },
    });

    if (closeExpiry) await closeToldExpiryNotices(auth.businessId);

    const activeEarnKinds = await activeEarnKindsForBusiness(business.id);
    return businessForMember(auth, business, activeEarnKinds);
  });

  /** Unidades (endereço) do negócio autenticado. */
  app.get('/business/locations', async (request) => {
    const auth = requireAuth(request);
    const locations = await prisma.location.findMany({
      where: { businessId: auth.businessId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        name: true,
        address: true,
        postalCode: true,
        street: true,
        streetNumber: true,
        complement: true,
        neighborhood: true,
        city: true,
        state: true,
        isOpen: true,
      },
    });
    return { locations };
  });

  /** Atualiza nome/endereço de uma unidade. Owner/manager. */
  app.patch('/business/locations/:locationId', async (request, reply) => {
    const auth = requireAuth(request);
    if (auth.role === 'employee') {
      return reply.code(403).send({ error: 'FORBIDDEN' });
    }
    const { locationId } = request.params as { locationId: string };
    const body = updateLocationBody.parse(request.body);
    const parsedAddress = body.address
      ? parseOperatingAddress(body.address)
      : null;
    if (parsedAddress && !parsedAddress.ok) {
      return reply.code(400).send({ error: parsedAddress.error });
    }

    const existing = await prisma.location.findFirst({
      where: { id: locationId, businessId: auth.businessId },
    });
    if (!existing) {
      return reply.code(404).send({ error: 'LOCATION_NOT_FOUND' });
    }
    const billing = await loadBilling(auth.businessId);
    if (
      billing &&
      !(await locationIsOperable(auth.businessId, existing.id, billing.access))
    ) {
      return reply.code(403).send({ error: 'PLAN_REQUIRED', feature: 'extraLocations' });
    }

    const location = await prisma.location.update({
      where: { id: locationId },
      data: {
        name: body.name,
        ...(parsedAddress?.ok
          ? {
              ...locationAddressData(parsedAddress.address),
              latitude: null,
              longitude: null,
            }
          : {}),
        isOpen: body.isOpen,
      },
      select: {
        id: true,
        name: true,
        address: true,
        postalCode: true,
        street: true,
        streetNumber: true,
        complement: true,
        neighborhood: true,
        city: true,
        state: true,
        isOpen: true,
      },
    });

    if (parsedAddress?.ok) {
      await syncBusinessFuso(auth.businessId);
      await storeLocationPoint(location.id);
    }

    return { location };
  });
};
