import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CONSULTA_APP_BUTTON,
  CONSULTA_APP_URL,
  consultaClubeText,
  consultaHello,
  consultaIntent,
  consultaListIntro,
  consultaRedeemAsk,
  consultaRedeemText,
  consultaUsesAppButton,
  lookedForPlace,
  shopImageUrl,
  shopPageUrl,
  withShopPage,
  consultaListRows,
  expiringPointsAnswer,
  mentionedPlaces,
  mentionedRewards,
  parseRedeemListId,
  pointsAnswer,
  prizesAnswer,
  walletAnswer,
  type ConsultaCampanha,
  type ConsultaClubeView,
} from './consulta-reply.js';

function campaign(overrides: Partial<ConsultaCampanha> = {}): ConsultaCampanha {
  return {
    name: 'Fidelidade almoço',
    rewardTitle: 'Sobremesa',
    type: 'stamps',
    unitsNeeded: 10,
    balance: 8,
    canRedeem: false,
    rewardsAvailable: 0,
    lockedReason: null,
    unlocksAt: null,
    redeemPeriod: null,
    audienceEligible: null,
    ...overrides,
  };
}

function clube(overrides: Partial<ConsultaClubeView> = {}): ConsultaClubeView {
  return {
    name: 'Padaria Sol',
    stamps: 8,
    cartelas: [],
    points: 0,
    cashbackCents: 0,
    multiplo: null,
    campaigns: [campaign()],
    lots: [],
    hasApp: true,
    ...overrides,
  };
}

describe('consultaClubeText', () => {
  it('says how far, and skips an empty pontos wallet', () => {
    const text = consultaClubeText(clube());
    assert.match(text, /^\*Padaria Sol\*\n\n\*Saldo\*\n• 8 carimbos\n/);
    assert.match(text, /Fidelidade almoço — 8 de 10, faltam 2\./);
    assert.doesNotMatch(text, /pontos/);
    assert.doesNotMatch(text, /Baixe o app/);
  });

  it('names the reward and the remainder toward the next one', () => {
    const text = consultaClubeText(
      clube({
        stamps: 12,
        campaigns: [
          campaign({ balance: 12, canRedeem: true, rewardsAvailable: 1 }),
        ],
      }),
    );
    assert.match(text, /• Sobremesa\. Depois desse, 2 de 10 para o próximo\./);
    assert.match(text, /Abra o app Frego para resgatar\./);
    assert.equal(consultaUsesAppButton(text), true);
    assert.doesNotMatch(text, /onelink\.to/);
  });

  it('says an exact prize with no next one, and links both stores', () => {
    const text = consultaClubeText(
      clube({
        stamps: 10,
        hasApp: false,
        campaigns: [
          campaign({ balance: 10, canRedeem: true, rewardsAvailable: 1 }),
        ],
      }),
    );
    assert.match(text, /• Sobremesa\./);
    assert.doesNotMatch(text, /Depois desse/);
    assert.equal(consultaUsesAppButton(text), true);
    assert.equal(CONSULTA_APP_BUTTON, 'Baixar o app');
    assert.equal(CONSULTA_APP_URL, 'https://onelink.to/quvd8c');
  });

  it('names the day a period cap opens, and leaves a lifetime cap out', () => {
    const text = consultaClubeText(
      clube({
        stamps: 10,
        campaigns: [
          campaign({
            balance: 10,
            lockedReason: 'quota_exhausted',
            unlocksAt: '2026-12-15',
            redeemPeriod: 'week',
          }),
          campaign({
            name: 'Para sempre',
            rewardTitle: 'Brinde',
            balance: 10,
            lockedReason: 'quota_exhausted',
            redeemPeriod: 'campaign',
          }),
        ],
      }),
    );
    assert.match(text, /Sobremesa abre em 15 de dezembro\./);
    assert.doesNotMatch(text, /Brinde/);
    assert.doesNotMatch(text, /Para sempre/);
  });

  it('leaves out a closed Campanha she is still short of', () => {
    const text = consultaClubeText(
      clube({
        campaigns: [
          campaign({ balance: 2, lockedReason: 'outside_dates' }),
        ],
      }),
    );
    assert.doesNotMatch(text, /faltam/);
    assert.doesNotMatch(text, /Sobremesa/);
  });

  it('names the soonest vencimento and skips a later lot', () => {
    const text = consultaClubeText(
      clube({
        lots: [
          {
            unitKind: 'stamps',
            quantity: 6,
            expiresAt: '2026-12-03',
            daysLeft: 2,
            label: null,
          },
          {
            unitKind: 'cashback_cents',
            quantity: 400,
            expiresAt: '2026-12-03',
            daysLeft: 2,
            label: null,
          },
          {
            unitKind: 'points',
            quantity: 10,
            expiresAt: '2026-12-20',
            daysLeft: 19,
            label: null,
          },
        ],
      }),
    );
    assert.match(text, /6 carimbos vencem em 2 dias\./);
    assert.match(text, /R\$\s?4,00 vence em 2 dias\./);
    assert.doesNotMatch(text, /10 pontos/);
  });

  it('says an empty Clube is empty', () => {
    assert.equal(
      consultaClubeText(
        clube({ stamps: 0, campaigns: [], hasApp: false }),
      ),
      '*Padaria Sol*\n\nNada no seu clube ainda.',
    );
  });
});

describe('consulta questions', () => {
  const places = [
    { name: 'Ateliê do Brigadeiro' },
    { name: 'Formiguinha Doçaria' },
    { name: 'frego + Clube do Bosque' },
  ];

  it('reads pontos at the named Clube', () => {
    const text = 'quanto pontos tenho no atelie?';
    assert.equal(consultaIntent(text), 'points');
    assert.deepEqual(
      mentionedPlaces(places, text).map((place) => place.name),
      ['Ateliê do Brigadeiro'],
    );
    assert.equal(
      pointsAnswer([{ name: 'Ateliê do Brigadeiro', points: 40 }], true),
      '*Ateliê do Brigadeiro*\n\nVocê tem *40 pontos*.',
    );
  });

  it('reads expiring pontos across Clubes when no place is named', () => {
    const text = 'tenho algum ponto expirando?';
    assert.equal(consultaIntent(text), 'expiring-points');
    assert.equal(consultaIntent('tem algo expirando'), 'expiring');
    assert.equal(lookedForPlace('tem algo expirando'), false);
    assert.deepEqual(mentionedPlaces(places, text), []);
    assert.equal(
      expiringPointsAnswer(
        [
          {
            name: 'Ateliê do Brigadeiro',
            lots: [
              {
                unitKind: 'points',
                quantity: 10,
                expiresAt: '2026-12-03',
                daysLeft: 2,
                label: null,
              },
            ],
          },
        ],
        false,
      ),
      '*Pontos vencendo*\n\n*Ateliê do Brigadeiro*\n• 10 pontos vencem em 2 dias.',
    );
  });

  it('reads cashback, carimbos, and saldo without treating them as a place', () => {
    assert.equal(consultaIntent('meu cashbak por favor'), 'cashback');
    assert.equal(consultaIntent('quantos carimbos eu tenho na formiguinha'), 'stamps');
    assert.equal(consultaIntent('qual meu saldo'), 'balance');
    assert.equal(consultaIntent('quanto falta pro premio'), 'prizes');
    assert.equal(consultaIntent('quanto falta'), 'progress');
    assert.equal(lookedForPlace('meu cashback por favor'), false);
    assert.deepEqual(
      mentionedPlaces(places, 'quantos carimbos eu tenho na formiguinha').map((place) => place.name),
      ['Formiguinha Doçaria'],
    );
    assert.equal(
      walletAnswer(
        [
          clube({
            name: 'Ateliê do Brigadeiro',
            stamps: 0,
            points: 40,
            cashbackCents: 1250,
            multiplo: 2,
            campaigns: [campaign({ type: 'spend', balance: 40, unitsNeeded: 100, name: 'Almoço' })],
            lots: [
              {
                unitKind: 'points',
                quantity: 10,
                expiresAt: '2026-12-03',
                daysLeft: 2,
                label: null,
              },
            ],
          }),
        ],
        'points',
        true,
      ),
      '*Ateliê do Brigadeiro*\nVocê tem *40 pontos*.\n• 10 pontos vencem em 2 dias.\n• Almoço — 40 de 100, faltam 60.',
    );
    assert.match(
      walletAnswer(
        [clube({ name: 'Formiguinha Doçaria', stamps: 0, points: 0, cashbackCents: 1250, multiplo: 2, campaigns: [] })],
        'cashback',
        true,
      ),
      /R\$\s?12,50 de cashback/,
    );
  });

  it('answers the questions from a real thread', () => {
    assert.equal(consultaIntent('Olá, boa tarde! Tudo bem?'), 'list');
    assert.equal(consultaHello('Olá, boa tarde! Tudo bem?'), 'Tudo bem!');
    assert.equal(
      consultaListIntro(7, 'Tudo bem!'),
      'Tudo bem!\n\nVocê tem clube em 7 lugares.\n\nQual você quer ver?',
    );
    assert.equal(consultaIntent('Quais clubes eu participo?'), 'list');
    assert.equal(lookedForPlace('Quais clubes eu participo?'), false);
    assert.equal(consultaIntent('Tenho algum prêmio a resgatar ?'), 'prizes');
    assert.equal(lookedForPlace('Tenho algum prêmio a resgatar ?'), false);
    assert.equal(consultaIntent('Consegue gerar o resgate por aqui?'), 'redeem');
    assert.equal(lookedForPlace('Consegue gerar o resgate por aqui?'), false);
    assert.deepEqual(consultaRedeemAsk([{ title: 'Aperol', shop: 'Costa Melo' }]), {
      body: 'Quer resgatar este prêmio?\n\n*Aperol*\nCosta Melo\n\nToque em Confirmar para gerar o código.',
      button: 'Confirmar',
    });
    assert.equal(consultaRedeemAsk([
      { title: 'Aperol', shop: 'Costa Melo' },
      { title: 'Prato do dia', shop: 'Formiguinha' },
    ]).button, 'Ver prêmios');
    assert.equal(
      consultaRedeemText({ prize: 'Aperol', shop: 'Costa Melo', display: 'K7M-2PQ' }),
      '*Aperol*\nCosta Melo\n\nMostre este código no caixa.\n\n*K7M-2PQ*\n\nVale por 24 horas.',
    );
    assert.deepEqual(
      mentionedRewards(
        [
          { title: 'Aperol no Costa Melo Bar', shop: 'frego + Clube do Bosque' },
          { title: 'Prato do dia', shop: 'Formiguinha Doçaria' },
        ],
        'gera o resgate do aperol',
      ).map((choice) => choice.title),
      ['Aperol no Costa Melo Bar'],
    );
    assert.deepEqual(parseRedeemListId('r:membership:campaign'), {
      membershipId: 'membership',
      campaignId: 'campaign',
    });
  });

  it('reads prêmios she can Resgatar, including a typo', () => {
    const text = 'quais são meus premiso disponiveis';
    assert.equal(consultaIntent(text), 'prizes');
    assert.deepEqual(mentionedPlaces(places, text), []);
    assert.equal(
      prizesAnswer(
        [{ name: 'Formiguinha Doçaria', prizes: ['Café'] }],
        true,
        false,
      ),
      '*Prêmios disponíveis*\n\n*Formiguinha Doçaria*\n• Café\n\nAbra o app Frego para resgatar.',
    );
  });
});

describe('shop page on a Clube reply', () => {
  it('puts the loja link under the name and prefers the photo over the logo', () => {
    assert.equal(shopPageUrl('Padaria-Sol'), 'https://frego.app.br/loja/padaria-sol');
    assert.equal(shopPageUrl('não'), null);
    assert.equal(
      shopImageUrl({
        heroImageUrl: 'https://cdn.example/hero.jpg',
        logoUrl: 'https://cdn.example/logo.png',
      }),
      'https://cdn.example/hero.jpg',
    );
    assert.equal(
      shopImageUrl({ heroImageUrl: null, logoUrl: 'https://cdn.example/logo.png' }),
      'https://cdn.example/logo.png',
    );
    assert.equal(
      withShopPage('*Padaria Sol*\n\n*Saldo*\n• 8 carimbos', 'https://frego.app.br/loja/padaria-sol'),
      '*Padaria Sol*\nhttps://frego.app.br/loja/padaria-sol\n\n*Saldo*\n• 8 carimbos',
    );
  });
});

describe('consultaListRows', () => {
  it('adds the city only when two Clubes share a name', () => {
    const rows = consultaListRows([
      { id: 'a', name: 'Padaria Sol', cities: ['Campinas'], bairros: ['Centro'] },
      { id: 'b', name: 'Padaria Sol', cities: ['Valinhos'], bairros: ['Centro'] },
      { id: 'c', name: 'Café Leme', cities: ['Campinas'], bairros: ['Cambuí'] },
    ]);
    assert.equal(rows[0]?.description, 'Campinas');
    assert.equal(rows[1]?.description, 'Valinhos');
    assert.equal(rows[2]?.description, undefined);
  });
});
