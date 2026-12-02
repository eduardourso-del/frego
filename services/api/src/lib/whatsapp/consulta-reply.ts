export const CONSULTA_APP_URL = 'https://onelink.to/quvd8c';
export const CONSULTA_APP_BUTTON = 'Baixar o app';
export const CONSULTA_APP_LINE = 'Abra o app Frego para resgatar.';
export const CONSULTA_DAILY_LIMIT =
  'Você chegou no limite de consultas de hoje.\n\nPara continuar, use o app Frego.';
export const CONSULTA_BURST_LIMIT =
  'Você consultou bastante agora. Pode perguntar de novo em alguns minutos.';

export function consultaUsesAppButton(body: string): boolean {
  return body.includes(CONSULTA_APP_LINE);
}

export const CONSULTA_SHOP_BUTTON = 'Ver a loja';

export function shopPageUrl(slug: string | null | undefined): string | null {
  const clean = slug?.trim().toLowerCase();
  if (!clean || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(clean)) return null;
  return `https://frego.app.br/loja/${clean}`;
}

export function shopImageUrl(input: {
  heroImageUrl?: string | null;
  logoUrl?: string | null;
}): string | null {
  return httpsImage(input.heroImageUrl) ?? httpsImage(input.logoUrl);
}

export function withShopPage(body: string, pageUrl: string | null | undefined): string {
  if (!pageUrl || body.includes(pageUrl)) return body;
  const heading = body.match(/^\*[^*]+\*/);
  if (!heading) return `${body}\n\n${pageUrl}`;
  return body.replace(heading[0], `${heading[0]}\n${pageUrl}`);
}

function httpsImage(value: string | null | undefined): string | null {
  const url = value?.trim();
  if (!url || !/^https:\/\//i.test(url)) return null;
  return url;
}

export type ConsultaProgress =
  | 'stamps'
  | 'visits'
  | 'spend'
  | 'checkin'
  | 'birthday'
  | 'cashback'
  | 'promo';

export type ConsultaCampanha = {
  name: string;
  rewardTitle: string | null;
  type: ConsultaProgress;
  unitsNeeded: number;
  balance: number;
  canRedeem: boolean;
  rewardsAvailable: number;
  lockedReason: string | null;
  unlocksAt: string | null;
  redeemPeriod: string | null;
  audienceEligible: boolean | null;
};

export type ConsultaLot = {
  unitKind: 'stamps' | 'points' | 'cashback_cents';
  quantity: number;
  expiresAt: string | null;
  daysLeft: number | null;
  label: string | null;
};

export type ConsultaClubeView = {
  name: string;
  stamps: number;
  cartelas: Array<{ label: string; balance: number }>;
  points: number;
  cashbackCents: number;
  multiplo: number | null;
  campaigns: ConsultaCampanha[];
  lots: ConsultaLot[];
  hasApp: boolean;
};

export type ConsultaPlace = {
  id: string;
  name: string;
  cities: string[];
  bairros: string[];
};

const PROGRESS = new Set<ConsultaProgress>([
  'stamps',
  'visits',
  'spend',
  'checkin',
]);

export const CONSULTA_UNKNOWN = 'Não encontrei uma conta Frego neste número.';
export const CONSULTA_NO_CLUBE = 'Você ainda não tem um clube.';
export const CONSULTA_ONLY_BENEFICIO =
  'Este WhatsApp responde o benefício que você tem agora.';
export const CONSULTA_UNKNOWN_PLACE = 'Não achei esse clube. Escolha um na lista.';

const QUESTION = new Set([
  'quanto',
  'quantos',
  'quantas',
  'tenho',
  'tem',
  'pontos',
  'ponto',
  'premios',
  'premio',
  'premiso',
  'premisos',
  'disponiveis',
  'disponivel',
  'expirando',
  'expira',
  'vence',
  'vencendo',
  'vencimento',
  'algum',
  'alguma',
  'algo',
  'coisa',
  'meus',
  'meu',
  'minhas',
  'minha',
  'saldo',
  'cashback',
  'cashbak',
  'carimbo',
  'carimbos',
  'cartela',
  'cartelas',
  'beneficio',
  'beneficios',
  'carteira',
  'brinde',
  'brindes',
  'resgatar',
  'resgate',
  'recompensa',
  'falta',
  'faltam',
  'quase',
  'perto',
  'validade',
  'mostra',
  'mostrar',
  'quero',
  'saber',
  'favor',
  'porfavor',
  'cade',
  'dados',
  'conta',
  'extrato',
  'resumo',
  'dinheiro',
  'volta',
  'selinho',
  'selinhos',
  'pontuacao',
  'tudo',
  'tarde',
  'noite',
  'obrigado',
  'obrigada',
  'valeu',
  'participo',
  'participa',
  'consegue',
  'consigo',
  'gerar',
  'gere',
  'aqui',
  'fazer',
  'pode',
  'posso',
  'codigo',
  'qrcode',
  'clubes',
  'onde',
  'qual',
  'quais',
  'agora',
  'hoje',
  'para',
  'esse',
  'essa',
  'isso',
]);

const GENERIC = new Set([
  'de',
  'do',
  'da',
  'dos',
  'das',
  'em',
  'no',
  'na',
  'nos',
  'nas',
  'clube',
  'para',
  'com',
]);

export type ConsultaIntent =
  | 'list'
  | 'clube'
  | 'points'
  | 'cashback'
  | 'stamps'
  | 'balance'
  | 'progress'
  | 'expiring'
  | 'expiring-points'
  | 'expiring-cashback'
  | 'expiring-stamps'
  | 'prizes'
  | 'redeem';

const POINTS_Q = /ponto|\bpts\b|pontuac/;
const CASH_Q = /cash\s*-?\s*back|cashback|cashbak|dinheiro de volta/;
const STAMPS_Q = /carimbo|cartela|selinho/;

export function consultaHello(text: string | undefined): string | null {
  const q = fold(text ?? '');
  if (/tudo bem|tudo bom|\btd bem\b/.test(q)) return 'Tudo bem!';
  if (/^(oi|ola|oie|hey|opa|e ai|eae|fala|salve|bom dia|boa tarde|boa noite)\b/.test(q)) {
    return 'Oi!';
  }
  return null;
}

export function consultaIntent(text: string | undefined): ConsultaIntent {
  const q = fold(text ?? '');
  const prizeQuestion =
    /tenho|tem algum|quais|algum|disponiv|lista/.test(q) && /premi|brinde|resgat/.test(q);
  const wantsCode =
    /gera|gerar|gere|qr ?code|qrcode|consegue|por aqui|quero resgat|quero o codigo|quero o qr|faz o resgate|emite|manda o|mandar/.test(
      q,
    ) && /resgat|codigo|qr|premi/.test(q);
  if (wantsCode && !prizeQuestion) return 'redeem';
  if (
    /quais clubes|meus clubes|clubes (eu )?participo|onde (eu )?participo|lista de clubes|que clubes/.test(
      q,
    )
  ) {
    return 'list';
  }
  if (
    !q ||
    (/^(oi|ola|oie|hey|opa|e ai|eae|fala|salve|bom dia|boa tarde|boa noite)\b/.test(q) &&
      !POINTS_Q.test(q) &&
      !CASH_Q.test(q) &&
      !STAMPS_Q.test(q)) ||
    (/tudo bem|tudo bom|\btd bem\b/.test(q) && !POINTS_Q.test(q) && !CASH_Q.test(q) && !/premi|resgat|carimbo|cash/.test(q))
  ) {
    return 'list';
  }
  if (/expir|venc|validad|caduc/.test(q)) {
    if (POINTS_Q.test(q)) return 'expiring-points';
    if (CASH_Q.test(q)) return 'expiring-cashback';
    if (STAMPS_Q.test(q)) return 'expiring-stamps';
    return 'expiring';
  }
  if (/premi|brinde|recompensa|resgat/.test(q)) return 'prizes';
  const units = [POINTS_Q, CASH_Q, STAMPS_Q].filter((pattern) => pattern.test(q)).length;
  if (units > 1) return 'balance';
  if (/falta|quase|perto d/.test(q)) return 'progress';
  if (CASH_Q.test(q)) return 'cashback';
  if (STAMPS_Q.test(q)) return 'stamps';
  if (POINTS_Q.test(q)) return 'points';
  if (
    /saldo|beneficio|carteira|extrato|resumo|quanto tenho|o que tenho|o que eu tenho|meus dados/.test(
      q,
    )
  ) {
    return 'balance';
  }
  return 'clube';
}

export function mentionedPlaces<T extends { name: string }>(
  places: T[],
  text: string,
): T[] {
  const tokens = new Set(words(text).filter((word) => word.length >= 4 && !QUESTION.has(word)));
  if (tokens.size === 0) return [];
  return places.filter((place) =>
    words(place.name).some(
      (word) => word.length >= 4 && !GENERIC.has(word) && tokens.has(word),
    ),
  );
}

export function lookedForPlace(text: string): boolean {
  return words(text).some((word) => word.length >= 4 && !QUESTION.has(word));
}

export function mentionedRewards<T extends { title: string; shop: string }>(
  choices: T[],
  text: string,
): T[] {
  const tokens = new Set(
    words(text).filter((word) => word.length >= 4 && !QUESTION.has(word) && !GENERIC.has(word)),
  );
  if (tokens.size === 0) return [];
  return choices.filter((choice) =>
    words(`${choice.title} ${choice.shop}`).some(
      (word) => word.length >= 4 && !GENERIC.has(word) && tokens.has(word),
    ),
  );
}

export function pointsAnswer(
  rows: Array<{ name: string; points: number }>,
  named: boolean,
): string {
  if (named && rows.length === 1) {
    const row = rows[0]!;
    const body =
      row.points > 0 ? `Você tem *${row.points} pontos*.` : 'Você não tem pontos.';
    return placeBlock(row.name, body);
  }
  const held = rows.filter((row) => row.points > 0);
  if (held.length === 0) return 'Você não tem pontos.';
  const groups = held
    .map((row) => `*${row.name}*\n${row.points} pontos`)
    .join('\n\n');
  return `*Seus pontos*\n\n${groups}`;
}

export type ConsultaSlice = 'points' | 'cashback' | 'stamps' | 'balance' | 'progress';

export function walletAnswer(
  views: ConsultaClubeView[],
  slice: ConsultaSlice,
  named: boolean,
): string {
  const blocks = views
    .map((view) => ({ name: view.name, lines: sliceLines(view, slice) }))
    .filter((block) => block.lines.length > 0);
  const empty = emptySlice(slice);
  if (blocks.length === 0) {
    return named && views.length === 1 ? placeBlock(views[0]!.name, empty) : empty;
  }
  const body = blocks.map((block) => `*${block.name}*\n${block.lines.join('\n')}`).join('\n\n');
  if (named && blocks.length === 1) return body;
  return `${sliceTitle(slice)}\n\n${body}`;
}

function sliceLines(view: ConsultaClubeView, slice: ConsultaSlice): string[] {
  if (slice === 'points') {
    const lines: string[] = [];
    if (view.points > 0) lines.push(`Você tem *${view.points} pontos*.`);
    lines.push(...soonestLotLines(view.lots, 'points'));
    lines.push(...progressLines(view.campaigns, SPEND));
    return lines;
  }
  if (slice === 'cashback') {
    const lines = view.cashbackCents > 0 ? cashbackLines(view) : [];
    lines.push(...soonestLotLines(view.lots, 'cashback_cents'));
    return lines;
  }
  if (slice === 'stamps') {
    return [
      ...stampLines(view),
      ...soonestLotLines(view.lots, 'stamps'),
      ...progressLines(view.campaigns, STAMP_PROGRESS),
    ];
  }
  if (slice === 'progress') return progressLines(view.campaigns);
  return [...balanceLines(view), ...soonestLotLines(view.lots)];
}

function sliceTitle(slice: ConsultaSlice): string {
  if (slice === 'points') return '*Seus pontos*';
  if (slice === 'cashback') return '*Seu cashback*';
  if (slice === 'stamps') return '*Seus carimbos*';
  if (slice === 'progress') return '*Falta pouco*';
  return '*Seu saldo*';
}

function emptySlice(slice: ConsultaSlice): string {
  if (slice === 'points') return 'Você não tem pontos.';
  if (slice === 'cashback') return 'Você não tem cashback.';
  if (slice === 'stamps') return 'Você não tem carimbos.';
  if (slice === 'progress') return 'Nada faltando para um prêmio agora.';
  return 'Nada no seu saldo ainda.';
}

const SPEND = new Set<ConsultaProgress>(['spend']);
const STAMP_PROGRESS = new Set<ConsultaProgress>(['stamps', 'visits', 'checkin']);

export function expiringPointsAnswer(
  rows: Array<{ name: string; lots: ConsultaLot[] }>,
  named: boolean,
): string {
  return expiringAnswer(rows, named, 'points');
}

export function expiringAnswer(
  rows: Array<{ name: string; lots: ConsultaLot[] }>,
  named: boolean,
  unit: ConsultaLot['unitKind'] | 'all' = 'all',
): string {
  const groups = rows
    .map((row) => ({
      name: row.name,
      lines: row.lots
        .filter(
          (lot) =>
            lot.expiresAt &&
            lot.quantity > 0 &&
            (unit === 'all' || lot.unitKind === unit),
        )
        .map((lot) => `• ${expiresPhrase(lot)}`),
    }))
    .filter((row) => row.lines.length > 0);
  const empty =
    unit === 'points' ? 'Nenhum ponto com vencimento.' : 'Nada vencendo agora.';
  if (groups.length === 0) {
    return named && rows.length === 1 ? placeBlock(rows[0]!.name, empty) : empty;
  }
  const body = groups
    .map((row) => `*${row.name}*\n${row.lines.join('\n')}`)
    .join('\n\n');
  if (named && groups.length === 1) return body;
  const title = unit === 'points' ? '*Pontos vencendo*' : '*O que está vencendo*';
  return `${title}\n\n${body}`;
}

export function prizesAnswer(
  rows: Array<{ name: string; prizes: string[] }>,
  _hasApp: boolean,
  named: boolean,
): string {
  const held = rows.filter((row) => row.prizes.length > 0);
  const empty = 'Nenhum prêmio disponível agora.';
  if (held.length === 0) {
    return named && rows.length === 1 ? placeBlock(rows[0]!.name, empty) : empty;
  }
  const groups = held
    .map((row) => `*${row.name}*\n${row.prizes.map((prize) => `• ${prize}`).join('\n')}`)
    .join('\n\n');
  const head = named && held.length === 1 ? groups : `*Prêmios disponíveis*\n\n${groups}`;
  const tail = appLine();
  return `${head}\n\n${tail}`;
}

export function availablePrizeNames(campaigns: ConsultaCampanha[]): string[] {
  return campaigns
    .filter((campaign) => campaign.canRedeem && campaign.audienceEligible !== false)
    .map((campaign) => {
      const name = prizeName(campaign);
      return campaign.rewardsAvailable > 1
        ? `${name} (${campaign.rewardsAvailable})`
        : name;
    });
}

export function consultaListIntro(count: number, hello?: string | null): string {
  const lugares = count === 1 ? '1 lugar' : `${count} lugares`;
  const ask = `Você tem clube em ${lugares}.\n\nQual você quer ver?`;
  return hello ? `${hello}\n\n${ask}` : ask;
}

export function redeemListId(membershipId: string, campaignId: string): string {
  return `r:${membershipId}:${campaignId}`;
}

export function parseRedeemListId(
  id: string,
): { membershipId: string; campaignId: string } | null {
  const [prefix, membershipId, campaignId] = id.split(':');
  if (prefix !== 'r' || !membershipId || !campaignId) return null;
  return { membershipId, campaignId };
}

export function consultaRedeemAsk(
  choices: Array<{ title: string; shop: string }>,
): { body: string; button: string } {
  const only = choices.length === 1 ? choices[0] : null;
  if (only) {
    return {
      body: `Quer resgatar este prêmio?\n\n*${only.title}*\n${only.shop}\n\nToque em Confirmar para gerar o código.`,
      button: 'Confirmar',
    };
  }
  return {
    body: 'Qual prêmio você quer resgatar?',
    button: 'Ver prêmios',
  };
}

export function consultaRedeemText(input: {
  prize: string;
  shop: string;
  display: string;
}): string {
  return `*${input.prize}*\n${input.shop}\n\nMostre este código no caixa.\n\n*${input.display}*\n\nVale por 24 horas.`;
}

export function consultaOpenVoucherText(): string {
  return `Você já tem um resgate em aberto nesse prêmio.\n\nAbra o app Frego para ver o código.\n${CONSULTA_APP_URL}`;
}

export function consultaListRows(
  places: ConsultaPlace[],
): Array<{ id: string; title: string; description?: string }> {
  const byName = new Map<string, ConsultaPlace[]>();
  for (const place of places) {
    const group = byName.get(place.name) ?? [];
    group.push(place);
    byName.set(place.name, group);
  }
  return places.map((place) => {
    const row: { id: string; title: string; description?: string } = {
      id: place.id,
      title: place.name.slice(0, 24),
    };
    const group = byName.get(place.name) ?? [place];
    if (group.length < 2) return row;
    const citySets = group.map((item) => unique(item.cities).join(', '));
    const where =
      new Set(citySets).size > 1
        ? unique(place.cities).join(', ')
        : unique(place.bairros).join(', ');
    if (where) row.description = where.slice(0, 72);
    return row;
  });
}

export function consultaClubeText(clube: ConsultaClubeView): string {
  const sections = [
    section('Saldo', balanceLines(clube)),
    section('Falta pouco', progressLines(clube.campaigns)),
    section('Prêmios', prizeLines(clube.campaigns)),
    section('Vence primeiro', vencimentoLines(clube.lots)),
  ].filter((part): part is string => part != null);
  if (sections.length === 0) {
    return placeBlock(clube.name, 'Nada no seu clube ainda.');
  }
  const tail = clube.campaigns.some((campaign) => campaign.canRedeem) ? appLine() : null;
  return [`*${clube.name}*`, '', sections.join('\n\n'), ...(tail ? ['', tail] : [])].join(
    '\n',
  );
}

function balanceLines(clube: ConsultaClubeView): string[] {
  return [
    ...stampLines(clube),
    ...(clube.points > 0 ? [bullet(`${clube.points} pontos`)] : []),
    ...(clube.cashbackCents > 0 ? cashbackLines(clube) : []),
  ];
}

function stampLines(clube: ConsultaClubeView): string[] {
  const lines: string[] = [];
  if (clube.stamps > 0) {
    lines.push(bullet(clube.stamps === 1 ? '1 carimbo' : `${clube.stamps} carimbos`));
  }
  for (const cartela of clube.cartelas) {
    if (cartela.balance <= 0) continue;
    const qty = cartela.balance === 1 ? '1 carimbo' : `${cartela.balance} carimbos`;
    lines.push(bullet(`${cartela.label}: ${qty}`));
  }
  return lines;
}

function cashbackLines(clube: ConsultaClubeView): string[] {
  const lines = [
    bullet(`${money(clube.cashbackCents)} de cashback. O caixa usa na compra.`),
  ];
  if (clube.multiplo && clube.multiplo >= 2) {
    lines.push(`A compra precisa cobrir ${clube.multiplo} vezes o valor usado.`);
  }
  return lines;
}

function progressLines(
  campaigns: ConsultaCampanha[],
  types: Set<ConsultaProgress> = PROGRESS,
): string[] {
  const lines: string[] = [];
  for (const campaign of campaigns) {
    if (!types.has(campaign.type)) continue;
    if (skipProgress(campaign)) continue;
    if (campaign.canRedeem) continue;
    if (waitingDay(campaign)) continue;
    const needed = Math.max(1, campaign.unitsNeeded);
    const have = campaign.balance % needed;
    const remain = needed - have;
    lines.push(bullet(`${campaign.name} — ${have} de ${needed}, faltam ${remain}.`));
  }
  return lines;
}

function prizeLines(campaigns: ConsultaCampanha[]): string[] {
  const lines: string[] = [];
  for (const campaign of campaigns) {
    if (campaign.audienceEligible === false) continue;
    if (lifetimeStopped(campaign)) continue;
    const prize = prizeName(campaign);
    if (campaign.canRedeem) {
      const times =
        campaign.rewardsAvailable > 1 ? `, ${campaign.rewardsAvailable} vezes` : '';
      const needed = Math.max(1, campaign.unitsNeeded);
      const remainder = campaign.balance % needed;
      const next =
        PROGRESS.has(campaign.type) && remainder > 0
          ? ` Depois desse, ${remainder} de ${needed} para o próximo.`
          : '';
      lines.push(bullet(`${prize}${times}.${next}`));
      continue;
    }
    if (waitingDay(campaign) && campaign.unlocksAt) {
      lines.push(bullet(`${prize} abre em ${formatDay(campaign.unlocksAt)}.`));
    }
  }
  return lines;
}

function waitingDay(campaign: ConsultaCampanha): boolean {
  if (!campaign.unlocksAt) return false;
  if (lifetimeStopped(campaign)) return false;
  const needed = Math.max(1, campaign.unitsNeeded);
  const ready = Math.floor(campaign.balance / needed) >= 1;
  if (campaign.lockedReason === 'quota_exhausted' && ready) return true;
  if (campaign.lockedReason === 'outside_dates' && ready) return true;
  return false;
}

function skipProgress(campaign: ConsultaCampanha): boolean {
  if (campaign.audienceEligible === false) return true;
  if (lifetimeStopped(campaign)) return true;
  if (
    campaign.lockedReason === 'outside_dates' &&
    Math.floor(campaign.balance / Math.max(1, campaign.unitsNeeded)) < 1
  ) {
    return true;
  }
  return false;
}

function lifetimeStopped(campaign: ConsultaCampanha): boolean {
  return (
    campaign.redeemPeriod === 'campaign' &&
    campaign.lockedReason === 'quota_exhausted'
  );
}

function prizeName(campaign: ConsultaCampanha): string {
  return campaign.rewardTitle?.trim() || campaign.name;
}

function vencimentoLines(lots: ConsultaLot[]): string[] {
  return soonestLotLines(lots);
}

function soonestLotLines(
  lots: ConsultaLot[],
  unit?: ConsultaLot['unitKind'],
): string[] {
  const expiring = lots.filter(
    (lot) => lot.expiresAt && lot.quantity > 0 && (!unit || lot.unitKind === unit),
  );
  if (expiring.length === 0) return [];
  const soonest = expiring.reduce((min, lot) =>
    (lot.expiresAt ?? '') < (min.expiresAt ?? '') ? lot : min,
  ).expiresAt;
  return expiring
    .filter((lot) => lot.expiresAt === soonest)
    .map((lot) => bullet(expiresPhrase(lot)));
}

function expiresPhrase(lot: ConsultaLot): string {
  const plural = lot.unitKind !== 'cashback_cents' && lot.quantity !== 1;
  const verb = plural ? 'vencem' : 'vence';
  return `${lotPhrase(lot)} ${whenLabel(lot.daysLeft).replace('vence', verb)}.`;
}

function whenLabel(daysLeft: number | null): string {
  if (daysLeft === 0) return 'vence hoje';
  if (daysLeft === 1) return 'vence amanhã';
  if (daysLeft == null) return 'vence';
  return `vence em ${daysLeft} dias`;
}

function lotPhrase(lot: ConsultaLot): string {
  if (lot.unitKind === 'cashback_cents') return money(lot.quantity);
  if (lot.unitKind === 'points') {
    return lot.quantity === 1 ? '1 ponto' : `${lot.quantity} pontos`;
  }
  const qty = lot.quantity === 1 ? '1 carimbo' : `${lot.quantity} carimbos`;
  return lot.label ? `${qty} (${lot.label})` : qty;
}

function appLine(): string {
  return CONSULTA_APP_LINE;
}

function placeBlock(name: string, body: string): string {
  return `*${name}*\n\n${body}`;
}

function section(title: string, lines: string[]): string | null {
  if (lines.length === 0) return null;
  return `*${title}*\n${lines.join('\n')}`;
}

function bullet(text: string): string {
  return `• ${text}`;
}

function money(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function formatDay(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split('-').map(Number);
  if (!year || !month || !day) return iso.slice(0, 10);
  return new Intl.DateTimeFormat('pt-BR', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function unique(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function words(value: string): string[] {
  return fold(value)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase('pt-BR');
}
