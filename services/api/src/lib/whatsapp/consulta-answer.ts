import { prisma } from '@frego/db';
import { resolveMembershipRecognition } from '../audience.js';
import { issueCustomerVoucher } from '../customer-redeem.js';
import { toE164 } from '../phone.js';
import { deriveWallet, type CampaignWalletEntry, type WalletSnapshot } from '../wallet.js';
import { releaseConsultaSlot, takeConsultaSlot } from './consulta-budget.js';
import {
  sendWhatsAppCta,
  sendWhatsAppImage,
  sendWhatsAppList,
  sendWhatsAppText,
} from './client.js';
import { voucherQrPng } from './consulta-qr.js';
import {
  CONSULTA_APP_BUTTON,
  CONSULTA_APP_URL,
  CONSULTA_BURST_LIMIT,
  CONSULTA_DAILY_LIMIT,
  CONSULTA_NO_CLUBE,
  CONSULTA_SHOP_BUTTON,
  CONSULTA_UNKNOWN,
  CONSULTA_UNKNOWN_PLACE,
  consultaHello,
  consultaOpenVoucherText,
  consultaRedeemAsk,
  consultaRedeemText,
  consultaUsesAppButton,
  shopImageUrl,
  shopPageUrl,
  withShopPage,
  availablePrizeNames,
  consultaClubeText,
  consultaIntent,
  consultaListIntro,
  consultaListRows,
  expiringAnswer,
  walletAnswer,
  lookedForPlace,
  mentionedPlaces,
  mentionedRewards,
  parseRedeemListId,
  prizesAnswer,
  redeemListId,
  type ConsultaCampanha,
  type ConsultaClubeView,
  type ConsultaPlace,
} from './consulta-reply.js';

export type ConsultaInbound = {
  from: string;
  text?: string;
  listId?: string;
};

type Sender = {
  accessToken: string;
  phoneNumberId: string;
};

export function readConsultaInbound(message: {
  from?: string;
  text?: { body?: string };
  interactive?: { list_reply?: { id?: string } };
}): ConsultaInbound | null {
  const from = message.from?.trim();
  if (!from) return null;
  return {
    from,
    text: message.text?.body?.trim() || undefined,
    listId: message.interactive?.list_reply?.id?.trim() || undefined,
  };
}

export async function answerConsulta(
  inbound: ConsultaInbound,
  log?: (msg: string, extra?: Record<string, unknown>) => void,
): Promise<void> {
  const accessToken = process.env.WHATSAPP_FREGO_ACCESS_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_FREGO_PHONE_NUMBER_ID?.trim();
  if (!accessToken || !phoneNumberId) return;
  const sender = { accessToken, phoneNumberId };

  let phone: string;
  try {
    phone = toE164(inbound.from.startsWith('+') ? inbound.from : `+${inbound.from}`);
  } catch {
    await sendText(sender, inbound.from, inbound.from, CONSULTA_UNKNOWN, log);
    return;
  }

  const customer = await prisma.customer.findFirst({
    where: { phoneE164: phone, deletedAt: null },
    select: {
      id: true,
      _count: { select: { deviceTokens: true } },
    },
  });
  if (!customer) {
    await sendText(sender, inbound.from, phone, CONSULTA_UNKNOWN, log);
    return;
  }

  const memberships = await prisma.membership.findMany({
    where: { customerId: customer.id },
    select: {
      id: true,
      businessId: true,
      business: {
        select: {
          name: true,
          slug: true,
          logoUrl: true,
          heroImageUrl: true,
          locations: {
            select: { city: true, neighborhood: true },
            orderBy: { createdAt: 'asc' },
          },
        },
      },
    },
    orderBy: { business: { name: 'asc' } },
  });
  if (memberships.length === 0) {
    await sendText(sender, inbound.from, phone, CONSULTA_NO_CLUBE, log);
    return;
  }

  const hasApp = customer._count.deviceTokens > 0;
  const text = inbound.text ?? '';

  if (inbound.listId) {
    const redeem = parseRedeemListId(inbound.listId);
    if (redeem) {
      const membership = memberships.find((row) => row.id === redeem.membershipId);
      if (!membership) {
        await sendList(sender, inbound.from, phone, memberships, log);
        return;
      }
      await sendIssued(sender, inbound.from, phone, {
        customerId: customer.id,
        membershipId: membership.id,
        businessId: membership.businessId,
        campaignId: redeem.campaignId,
      }, log);
      return;
    }
    const chosen = memberships.find((membership) => membership.id === inbound.listId);
    if (!chosen) {
      await sendList(sender, inbound.from, phone, memberships, log);
      return;
    }
    await replyText(sender, inbound.from, phone, await clubeText(chosen, hasApp), log, shopOf(chosen.business));
    return;
  }

  const intent = consultaIntent(text);
  if (intent === 'list') {
    const hello = consultaHello(text);
    if (memberships.length === 1) {
      const body = [hello, await clubeText(memberships[0]!, hasApp)].filter(Boolean).join('\n\n');
      await replyText(
        sender,
        inbound.from,
        phone,
        body,
        log,
        shopOf(memberships[0]!.business),
      );
      return;
    }
    await sendList(sender, inbound.from, phone, memberships, log, hello);
    return;
  }

  const places = memberships.map((membership) => ({
    membership,
    name: membership.business.name,
  }));
  const matches = mentionedPlaces(places, text);
  if (intent === 'redeem') {
    await answerRedeem(
      sender,
      inbound.from,
      phone,
      matches.length > 0 ? matches : places,
      text,
      log,
    );
    return;
  }

  if (intent === 'clube') {
    if (lookedForPlace(text) && matches.length === 0) {
      await sendText(sender, inbound.from, phone, CONSULTA_UNKNOWN_PLACE, log);
      await sendList(sender, inbound.from, phone, memberships, log);
      return;
    }
    const targets = matches.length > 0 ? matches : places;
    if (targets.length === 1) {
      await replyText(
        sender,
        inbound.from,
        phone,
        await clubeText(targets[0]!.membership, hasApp),
        log,
        shopOf(targets[0]!.membership.business),
      );
      return;
    }
    await sendList(
      sender,
      inbound.from,
      phone,
      targets.map((place) => place.membership),
      log,
    );
    return;
  }

  const targets = matches.length > 0 ? matches : places;
  const views = await Promise.all(
    targets.map(async (place) => clubeView(place.membership, hasApp)),
  );
  const named = matches.length > 0;
  const expiringUnit =
    intent === 'expiring-points'
      ? 'points'
      : intent === 'expiring-cashback'
        ? 'cashback_cents'
        : intent === 'expiring-stamps'
          ? 'stamps'
          : 'all';
  const body =
    intent === 'prizes'
      ? prizesAnswer(
          views.map((view) => ({
            name: view.name,
            prizes: availablePrizeNames(view.campaigns),
          })),
          hasApp,
          named,
        )
      : intent === 'expiring' ||
          intent === 'expiring-points' ||
          intent === 'expiring-cashback' ||
          intent === 'expiring-stamps'
        ? expiringAnswer(
            views.map((view) => ({ name: view.name, lots: view.lots })),
            named,
            expiringUnit,
          )
        : walletAnswer(
            views,
            intent === 'cashback' ||
              intent === 'stamps' ||
              intent === 'balance' ||
              intent === 'progress'
              ? intent
              : 'points',
            named,
          );
  const shop = named && matches.length === 1 ? shopOf(matches[0]!.membership.business) : null;
  await replyText(sender, inbound.from, phone, body, log, shop);
}

async function clubeView(
  membership: { id: string; businessId: string; business: { name: string } },
  hasApp: boolean,
): Promise<ConsultaClubeView> {
  const base = await deriveWallet(membership.id, membership.businessId);
  const { campaigns } = await resolveMembershipRecognition(
    membership.id,
    membership.businessId,
    base,
  );
  return toView(membership.business.name, { ...base, campaigns }, hasApp);
}

async function clubeText(
  membership: { id: string; businessId: string; business: { name: string } },
  hasApp: boolean,
): Promise<string> {
  return consultaClubeText(await clubeView(membership, hasApp));
}

type ShopCard = {
  imageUrl: string | null;
  pageUrl: string | null;
};

function shopOf(business: {
  slug: string | null;
  logoUrl: string | null;
  heroImageUrl: string | null;
}): ShopCard {
  return {
    imageUrl: shopImageUrl(business),
    pageUrl: shopPageUrl(business.slug),
  };
}

async function replyText(
  sender: Sender,
  to: string,
  phone: string,
  rawBody: string,
  log?: (msg: string, extra?: Record<string, unknown>) => void,
  shop?: ShopCard | null,
): Promise<void> {
  const body = withShopPage(rawBody, shop?.pageUrl);
  const imageUrl = shop?.imageUrl ?? null;
  const appButton = consultaUsesAppButton(body);
  const pageUrl = shop?.pageUrl ?? null;
  if (appButton || pageUrl) {
    const sent = await meteredSend(sender, to, phone, log, () =>
      sendCta(sender, to, {
        body,
        button: appButton ? CONSULTA_APP_BUTTON : CONSULTA_SHOP_BUTTON,
        url: appButton ? CONSULTA_APP_URL : pageUrl!,
        imageUrl,
      }),
    );
    if (sent.ok || sent.capped) return;
    log?.('consulta_reply_failed', { error: sent.error });
    const fallback =
      appButton && !body.includes(CONSULTA_APP_URL) ? `${body}\n${CONSULTA_APP_URL}` : body;
    const text = await meteredSend(sender, to, phone, log, () =>
      sendWhatsAppText({ ...sender, toE164: to, body: fallback }),
    );
    if (!text.ok && !text.capped) log?.('consulta_reply_failed', { error: text.error });
    return;
  }
  const sent = await meteredSend(sender, to, phone, log, () =>
    sendWhatsAppText({ ...sender, toE164: to, body }),
  );
  if (!sent.ok && !sent.capped) log?.('consulta_reply_failed', { error: sent.error });
}

async function sendCta(
  sender: Sender,
  to: string,
  input: { body: string; button: string; url: string; imageUrl: string | null },
): Promise<{ ok: boolean; error?: string }> {
  const withImage = await sendWhatsAppCta({
    ...sender,
    toE164: to,
    body: input.body,
    button: input.button,
    url: input.url,
    imageUrl: input.imageUrl,
  });
  if (withImage.ok || !input.imageUrl) return withImage;
  return sendWhatsAppCta({
    ...sender,
    toE164: to,
    body: input.body,
    button: input.button,
    url: input.url,
  });
}

const REDEEMABLE = new Set(['stamps', 'spend', 'birthday', 'promo', 'checkin']);

type RedeemPlace = {
  membership: { id: string; businessId: string; business: { name: string } };
  name: string;
};

async function answerRedeem(
  sender: Sender,
  to: string,
  phone: string,
  places: RedeemPlace[],
  text: string,
  log?: (msg: string, extra?: Record<string, unknown>) => void,
): Promise<void> {
  const choices = [];
  for (const place of places) {
    const base = await deriveWallet(place.membership.id, place.membership.businessId);
    const { campaigns } = await resolveMembershipRecognition(
      place.membership.id,
      place.membership.businessId,
      base,
    );
    for (const campaign of campaigns) {
      if (!campaign.canRedeem || campaign.audienceEligible === false) continue;
      if (!REDEEMABLE.has(campaign.type)) continue;
      choices.push({
        membershipId: place.membership.id,
        businessId: place.membership.businessId,
        shop: place.membership.business.name,
        campaignId: campaign.campaignId,
        title: campaign.rewardTitle?.trim() || campaign.campaignName,
      });
    }
  }
  const named = mentionedRewards(choices, text);
  const picked = named.length > 0 ? named : choices;
  if (picked.length === 0) {
    await sendText(sender, to, phone, 'Nenhum prêmio disponível para resgatar agora.', log);
    return;
  }
  const ask = consultaRedeemAsk(picked);
  if (picked.length > 10) {
    const lines = [
      ask.body,
      '',
      ...picked.map((choice) => `• ${choice.title} — ${choice.shop}`),
      '',
      'Responda com o nome do prêmio.',
    ];
    await sendText(sender, to, phone, lines.join('\n'), log);
    return;
  }
  const sent = await meteredSend(sender, to, phone, log, () =>
    sendWhatsAppList({
      ...sender,
      toE164: to,
      body: ask.body,
      button: ask.button,
      section: 'Prêmios',
      rows: picked.map((choice) => ({
        id: redeemListId(choice.membershipId, choice.campaignId),
        title: choice.title,
        description: choice.shop,
      })),
    }),
  );
  if (!sent.ok && !sent.capped) {
    const lines = [
      ask.body,
      '',
      ...picked.map((choice) => `• ${choice.title} — ${choice.shop}`),
      '',
      'Responda com o nome do prêmio.',
    ];
    await sendText(sender, to, phone, lines.join('\n'), log);
  }
}

async function sendIssued(
  sender: Sender,
  to: string,
  phone: string,
  input: {
    customerId: string;
    membershipId: string;
    businessId: string;
    campaignId: string;
  },
  log?: (msg: string, extra?: Record<string, unknown>) => void,
): Promise<void> {
  const slot = await takeConsultaSlot(phone);
  if (slot.action === 'stop') {
    log?.('consulta_reply_capped');
    return;
  }
  if (slot.action !== 'send') {
    const sent =
      slot.action === 'notice-day'
        ? await sendDailyLimit(sender, to)
        : await sendWhatsAppText({ ...sender, toE164: to, body: CONSULTA_BURST_LIMIT });
    if (!sent.ok) await releaseConsultaSlot(slot.id);
    return;
  }

  let issued: Awaited<ReturnType<typeof issueCustomerVoucher>>;
  try {
    issued = await issueCustomerVoucher(input);
  } catch (err) {
    await releaseConsultaSlot(slot.id);
    log?.('consulta_redeem_failed', {
      error: err instanceof Error ? err.message : 'redeem_failed',
    });
    return;
  }

  const body = issued.ok
    ? consultaRedeemText({
        prize: issued.voucher.prize,
        shop: issued.voucher.shop,
        display: issued.voucher.display,
      })
    : issued.reason === 'open'
      ? consultaOpenVoucherText()
      : 'Esse prêmio não está disponível agora.';
  const sent = await sendWhatsAppText({ ...sender, toE164: to, body });
  if (!sent.ok) {
    await releaseConsultaSlot(slot.id);
    log?.('consulta_reply_failed', { error: sent.error });
    return;
  }
  if (!issued.ok) return;

  const png = await voucherQrPng(issued.voucher.code).catch(() => null);
  if (!png) return;
  await meteredSend(sender, to, phone, log, () =>
    sendWhatsAppImage({
      ...sender,
      toE164: to,
      png,
      caption: issued.voucher.display,
    }),
  );
}

async function sendList(
  sender: Sender,
  to: string,
  phone: string,
  memberships: Array<{
    id: string;
    business: {
      name: string;
      locations: Array<{ city: string | null; neighborhood: string | null }>;
    };
  }>,
  log?: (msg: string, extra?: Record<string, unknown>) => void,
  hello?: string | null,
): Promise<void> {
  const places: ConsultaPlace[] = memberships.map((m) => ({
    id: m.id,
    name: m.business.name,
    cities: m.business.locations.map((l) => l.city ?? '').filter(Boolean),
    bairros: m.business.locations.map((l) => l.neighborhood ?? '').filter(Boolean),
  }));
  const intro = consultaListIntro(places.length, hello);
  const lines = [intro, ...places.map((p) => p.name)];
  if (places.length > 10) {
    await sendText(sender, to, phone, lines.join('\n'), log);
    return;
  }
  const sent = await meteredSend(sender, to, phone, log, () =>
    sendWhatsAppList({
      ...sender,
      toE164: to,
      body: intro,
      button: 'Ver clubes',
      rows: consultaListRows(places),
    }),
  );
  if (!sent.ok && !sent.capped) {
    await sendText(sender, to, phone, lines.join('\n'), log);
  }
}

async function sendText(
  sender: Sender,
  to: string,
  phone: string,
  body: string,
  log?: (msg: string, extra?: Record<string, unknown>) => void,
): Promise<{ ok: boolean; error?: string; capped?: boolean }> {
  return meteredSend(sender, to, phone, log, () =>
    sendWhatsAppText({ ...sender, toE164: to, body }),
  );
}

async function meteredSend(
  sender: Sender,
  to: string,
  phone: string,
  log: ((msg: string, extra?: Record<string, unknown>) => void) | undefined,
  send: () => Promise<{ ok: boolean; error?: string }>,
): Promise<{ ok: boolean; error?: string; capped?: boolean }> {
  const slot = await takeConsultaSlot(phone);
  if (slot.action === 'stop') {
    log?.('consulta_reply_capped');
    return { ok: false, capped: true };
  }
  const sent =
    slot.action === 'notice-day'
      ? await sendDailyLimit(sender, to)
      : slot.action === 'notice-burst'
        ? await sendWhatsAppText({ ...sender, toE164: to, body: CONSULTA_BURST_LIMIT })
        : await send();
  if (!sent.ok) {
    await releaseConsultaSlot(slot.id);
    return sent;
  }
  return { ok: true, capped: slot.action !== 'send' };
}

async function sendDailyLimit(
  sender: Sender,
  to: string,
): Promise<{ ok: boolean; error?: string }> {
  const button = await sendWhatsAppCta({
    ...sender,
    toE164: to,
    body: CONSULTA_DAILY_LIMIT,
    button: CONSULTA_APP_BUTTON,
    url: CONSULTA_APP_URL,
  });
  if (button.ok) return button;
  return sendWhatsAppText({
    ...sender,
    toE164: to,
    body: `${CONSULTA_DAILY_LIMIT}\n\n${CONSULTA_APP_URL}`,
  });
}

function toView(
  name: string,
  wallet: WalletSnapshot & { campaigns: CampaignWalletEntry[] },
  hasApp: boolean,
): ConsultaClubeView {
  return {
    name,
    stamps: wallet.pools.stamps,
    cartelas: wallet.stampDestinations
      .filter((row) => row.cartela)
      .map((row) => ({ label: row.label, balance: row.balance })),
    points: wallet.pools.points,
    cashbackCents: wallet.pools.cashbackCents,
    multiplo: wallet.cashbackUseMultiple,
    campaigns: wallet.campaigns.map(toCampaign),
    lots: wallet.lots.map((lot) => ({
      unitKind: lot.unitKind,
      quantity: lot.quantity,
      expiresAt: lot.expiresAt,
      daysLeft: lot.daysLeft,
      label: lot.destinationLabel,
    })),
    hasApp,
  };
}

function toCampaign(campaign: CampaignWalletEntry): ConsultaCampanha {
  return {
    name: campaign.campaignName,
    rewardTitle: campaign.rewardTitle,
    type: campaign.type === 'visits' ? 'visits' : campaign.type,
    unitsNeeded: campaign.unitsNeeded,
    balance: campaign.balance,
    canRedeem: campaign.canRedeem,
    rewardsAvailable: campaign.rewardsAvailable,
    lockedReason: campaign.lockedReason ?? null,
    unlocksAt: campaign.unlocksAt ?? null,
    redeemPeriod: campaign.redeemPeriod ?? null,
    audienceEligible: campaign.audienceEligible ?? null,
  };
}

