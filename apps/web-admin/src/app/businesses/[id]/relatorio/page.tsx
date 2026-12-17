'use client';

import { FormEvent, useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AdminShell } from '@/components/admin-shell';
import { useAuth } from '@/lib/auth-context';
import { API_URL } from '@/lib/api';
import { CAMPAIGN_STATUS_LABEL } from '@/lib/labels';

type Campaign = {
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

type Briefing = {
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
    buckets: {
      one: number;
      twoOrThree: number;
      fourToSeven: number;
      eightPlus: number;
    };
  };
  campaigns: Campaign[];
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
    weeks: Array<{
      weekStart: string;
      people: number;
      visits: number;
      purchases: number;
      spendCents: number;
    }>;
  };
};

const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

function formatDay(ymd: string, withYear = false) {
  const [year, month, day] = ymd.split('-');
  if (!year || !month || !day) return ymd;
  const body = `${Number(day)} de ${MONTHS[Number(month) - 1]}`;
  return withYear ? `${body} de ${year}` : body;
}

function formatShort(ymd: string) {
  const [, month, day] = ymd.split('-');
  if (!month || !day) return ymd;
  const short = [
    'jan',
    'fev',
    'mar',
    'abr',
    'mai',
    'jun',
    'jul',
    'ago',
    'set',
    'out',
    'nov',
    'dez',
  ];
  return `${Number(day)} ${short[Number(month) - 1]}`;
}

function formatSpan(from: string, to: string) {
  const [fromYear, fromMonth, fromDay] = from.split('-').map(Number);
  const [toYear, toMonth, toDay] = to.split('-').map(Number);
  if (!fromYear || !fromMonth || !fromDay || !toYear || !toMonth || !toDay) {
    return `${formatDay(from, true)} a ${formatDay(to, true)}`;
  }
  if (fromYear === toYear && fromMonth === toMonth) {
    return `${fromDay} a ${toDay} de ${MONTHS[fromMonth - 1]}`;
  }
  if (fromYear === toYear) {
    return `${fromDay} de ${MONTHS[fromMonth - 1]} a ${toDay} de ${MONTHS[toMonth - 1]}`;
  }
  return `${formatDay(from, true)} a ${formatDay(to, true)}`;
}

function addDays(ymd: string, days: number) {
  const [year, month, day] = ymd.split('-').map(Number);
  if (!year || !month || !day) return ymd;
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function formatBrl(cents: number) {
  return (cents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

function formatReais(cents: number) {
  return (cents / 100).toLocaleString('pt-BR', {
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

function formatCount(value: number) {
  return value.toLocaleString('pt-BR');
}

function joinPt(parts: string[]) {
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} e ${parts[parts.length - 1]}`;
}

function presentationMonth(timeZone: string) {
  return new Intl.DateTimeFormat('pt-BR', { timeZone, month: 'long' })
    .format(new Date())
    .toLocaleUpperCase('pt-BR');
}

function dayPart(timeZone: string) {
  const hour = Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour: 'numeric',
      hourCycle: 'h23',
    }).format(new Date()),
  );
  if (hour < 12) return 'de manhã';
  if (hour < 18) return 'de tarde';
  return 'de noite';
}

function zoneLabel(timeZone: string) {
  return timeZone === 'America/Sao_Paulo' ? 'Horário de Brasília' : timeZone;
}

function weekLabel(weekStart: string, from: string, to: string) {
  const weekEnd = addDays(weekStart, 6);
  const short = formatShort(weekStart);
  if (weekStart < from) {
    return `${short}, a partir do dia ${Number(from.slice(8, 10))}`;
  }
  if (weekEnd > to) return `${short}, até dia ${Number(to.slice(8, 10))}`;
  return short;
}

function campaignMeta(campaign: Campaign) {
  if (campaign.type === 'spend' && campaign.stampsNeeded) {
    return `${formatCount(campaign.stampsNeeded)} pts`;
  }
  if (campaign.type === 'stamps' && campaign.stampsNeeded) {
    return campaign.cartela
      ? `cartela de ${formatCount(campaign.stampsNeeded)}`
      : `${formatCount(campaign.stampsNeeded)} carimbos`;
  }
  if (campaign.type === 'cashback' && campaign.cashbackPercent != null) {
    return `${campaign.cashbackPercent}%`;
  }
  if (campaign.type === 'checkin' && campaign.stampsNeeded) {
    return `${formatCount(campaign.stampsNeeded)} check-ins`;
  }
  if (campaign.type === 'visits' && campaign.stampsNeeded) {
    return `${formatCount(campaign.stampsNeeded)} visitas`;
  }
  if (campaign.rewardTitle) return campaign.rewardTitle;
  return '—';
}

function situation(campaign: Campaign, earliest: string | null) {
  const label = CAMPAIGN_STATUS_LABEL[campaign.status] ?? campaign.status;
  if (
    campaign.status === 'active' &&
    campaign.activatedOn &&
    earliest &&
    campaign.activatedOn > earliest
  ) {
    return `Ativa desde ${formatShort(campaign.activatedOn)}`;
  }
  return label;
}

function statusWord(status: string) {
  return (CAMPAIGN_STATUS_LABEL[status] ?? status).toLocaleLowerCase('pt-BR');
}

function storyName(name: string) {
  return /^\d/.test(name) ? name : `O ${name}`;
}

function stampStory(campaign: Campaign) {
  const goal =
    campaign.cartela && campaign.stampsNeeded
      ? `, cartela de ${formatCount(campaign.stampsNeeded)}`
      : campaign.stampsNeeded
        ? `, ${formatCount(campaign.stampsNeeded)} carimbos`
        : '';
  const range =
    campaign.startsOn && campaign.endsOn
      ? ` Rodou de ${formatSpan(campaign.startsOn, campaign.endsOn)}, com `
      : ' Com ';
  const prizes =
    campaign.redeems === 0
      ? 'Nenhum prêmio foi resgatado.'
      : campaign.delivered === campaign.redeems
        ? `Os ${formatCount(campaign.redeems)} prêmios resgatados foram entregues.`
        : `${formatCount(campaign.delivered)} dos ${formatCount(campaign.redeems)} prêmios resgatados foram entregues.`;
  return `${storyName(campaign.name)} é carimbo${goal}.${range}${formatCount(campaign.earns)} lançamentos e ${formatCount(campaign.earnPeople)} pessoas. ${prizes} A campanha está ${statusWord(campaign.status)}.`;
}

function checkInStory(campaign: Campaign) {
  const goal = campaign.stampsNeeded
    ? `, meta de ${formatCount(campaign.stampsNeeded)}`
    : '';
  return `${storyName(campaign.name)} é check-in${goal}. ${formatCount(campaign.checkIns)} check-ins, de ${formatCount(campaign.checkInPeople)} pessoas. A campanha está ${statusWord(campaign.status)}.`;
}

function pointsRule(pointsPerReal: number) {
  if (pointsPerReal === 1) return 'R$ 1 gasto vira 1 ponto';
  return `R$ 1 gasto vira ${formatCount(pointsPerReal)} pontos`;
}

export default function CallBriefingPage() {
  const { id } = useParams<{ id: string }>();
  const { getToken, ready } = useAuth();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [briefing, setBriefing] = useState<Briefing | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (range?: { from?: string; to?: string }) => {
      if (!id || !ready) return;
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const params = new URLSearchParams();
        if (range?.from) params.set('from', range.from);
        if (range?.to) params.set('to', range.to);
        const qs = params.toString() ? `?${params}` : '';
        const res = await fetch(
          `${API_URL}/admin/businesses/${id}/briefing${qs}`,
          { headers: token ? { Authorization: `Bearer ${token}` } : {} },
        );
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? 'Falha ao gerar');
        const next = json.briefing as Briefing;
        setBriefing(next);
        setFrom(next.period.from);
        setTo(next.period.to);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erro');
      } finally {
        setLoading(false);
      }
    },
    [getToken, id, ready],
  );

  useEffect(() => {
    void load();
  }, [load]);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void load({ from, to });
  }

  return (
    <AdminShell>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          href={`/businesses/${id}`}
          className="text-[14px] font-semibold text-[var(--color-primary-500)]"
        >
          ← Estabelecimento
        </Link>
        <button
          type="button"
          onClick={() => window.print()}
          disabled={!briefing}
          className="min-h-10 rounded-[10px] bg-[var(--color-primary-500)] px-4 text-[14px] font-semibold text-white disabled:opacity-60"
        >
          Imprimir ou salvar PDF
        </button>
      </div>

      <form
        onSubmit={onSubmit}
        className="mb-6 flex flex-wrap items-end gap-3 print:hidden"
      >
        <label className="text-[13px] font-semibold uppercase tracking-[0.04em]">
          De
          <input
            type="date"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
            className="mt-2 block min-h-11 rounded-[8px] border border-[var(--color-neutral-200)] bg-[var(--color-card)] px-3 text-[16px]"
            required
          />
        </label>
        <label className="text-[13px] font-semibold uppercase tracking-[0.04em]">
          Até
          <input
            type="date"
            value={to}
            onChange={(event) => setTo(event.target.value)}
            className="mt-2 block min-h-11 rounded-[8px] border border-[var(--color-neutral-200)] bg-[var(--color-card)] px-3 text-[16px]"
            required
          />
        </label>
        <button
          type="submit"
          disabled={loading}
          className="min-h-11 rounded-[8px] border border-[var(--color-hairline)] px-4 text-[14px] font-semibold disabled:opacity-60"
        >
          {loading ? 'Gerando…' : 'Gerar'}
        </button>
      </form>

      {error && (
        <p className="text-[15px] text-[var(--color-danger)]" role="alert">
          {error}
        </p>
      )}
      {loading && !briefing && (
        <p className="text-[15px] text-[var(--color-neutral-500)]">Gerando…</p>
      )}

      {briefing && <BriefingSheet briefing={briefing} />}
    </AdminShell>
  );
}

function BriefingSheet({ briefing }: { briefing: Briefing }) {
  const { customers, frequency, revenue, redeems, returns, hub, period } = briefing;
  const visited = customers.visited;
  const stampCampaigns = briefing.campaigns.filter(
    (campaign) => campaign.type === 'stamps',
  );
  const checkInCampaigns = briefing.campaigns.filter(
    (campaign) => campaign.type === 'checkin',
  );
  const tableCampaigns = briefing.campaigns
    .filter((campaign) => campaign.type !== 'stamps')
    .sort(
      (a, b) =>
        b.checkIns - a.checkIns ||
        (a.stampsNeeded ?? Number.MAX_SAFE_INTEGER) -
          (b.stampsNeeded ?? Number.MAX_SAFE_INTEGER) ||
        a.name.localeCompare(b.name, 'pt-BR'),
    );
  const showCheckIns = briefing.checkIns.count > 0;
  const spendCampaigns = briefing.campaigns.filter(
    (campaign) => campaign.type === 'spend',
  );
  const activePrizes = spendCampaigns.filter(
    (campaign) => campaign.status === 'active',
  ).length;
  const pointsPerReal =
    spendCampaigns.find((campaign) => campaign.pointsPerReal != null)
      ?.pointsPerReal ?? null;
  const activations = tableCampaigns
    .map((campaign) => campaign.activatedOn)
    .filter((day): day is string => Boolean(day))
    .sort();
  const earliestActivation = activations[0] ?? null;
  const deliveredParts = briefing.campaigns
    .filter((campaign) => campaign.delivered > 0)
    .sort((a, b) => b.delivered - a.delivered || a.name.localeCompare(b.name, 'pt-BR'))
    .map(
      (campaign) => `${formatCount(campaign.delivered)} no ${campaign.name}`,
    );
  const money =
    revenue.pointsPurchases > 0
      ? {
          cents: revenue.pointsCents,
          purchases: revenue.pointsPurchases,
          people: revenue.pointsPeople,
          ticket: Math.round(revenue.pointsCents / revenue.pointsPurchases),
          points: true,
        }
      : {
          cents: revenue.earnCents,
          purchases: revenue.purchases,
          people: revenue.purchasePeople,
          ticket: revenue.ticketCents,
          points: false,
        };
  const rhythm =
    frequency.median <= 1 &&
    frequency.buckets.fourToSeven + frequency.buckets.eightPlus > 0;
  const lastWeek = hub.weeks[hub.weeks.length - 1];
  const lastWeekOpen = lastWeek ? addDays(lastWeek.weekStart, 6) > period.to : false;

  return (
    <article className="mx-auto max-w-[760px] text-[15px] leading-relaxed text-[var(--color-ink)] print:max-w-none">
      <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-[var(--color-neutral-400)]">
        Frego · Apresentação de {presentationMonth(briefing.business.timeZone)}
      </p>
      <h1 className="mt-2 text-[34px] font-semibold tracking-[-0.03em]">
        {briefing.business.name}
      </h1>
      <p className="mt-2 text-[14px] text-[var(--color-neutral-500)]">
        {period.firstCycle ? 'Primeiro ciclo, de ' : 'De '}
        {formatDay(period.from)} a {formatDay(period.to, true)},{' '}
        {dayPart(briefing.business.timeZone)}. {zoneLabel(briefing.business.timeZone)}.
        Lançamentos desfeitos ficam de fora.
      </p>

      <p className="mt-6 text-[18px] leading-snug">
        {customers.total === 0 ? (
          'Ainda não há clientes neste clube.'
        ) : (
          <>
            {visited > 0 && <>O clube entrou na rotina da casa. </>}
            <strong>{formatCount(customers.total)} clientes cadastrados</strong>
            {visited > 0 && (
              <>
                , <strong>{customers.visitedPct}% já vieram</strong>
              </>
            )}
            {money.cents > 0 && (
              <>
                , e <strong>{formatBrl(money.cents)}</strong> em compras passaram
                pelo {money.points ? 'programa de pontos' : 'clube'}
              </>
            )}
            .
          </>
        )}
      </p>

      <div className="mt-8 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
        <Kpi value={formatCount(customers.total)} label="clientes cadastrados" />
        <Kpi
          value={formatCount(frequency.average)}
          label="dias de visita, em média"
        />
        <Kpi value={`${returns.ratePct}%`} label="voltaram em outro dia" />
        <Kpi
          value={formatCount(redeems.delivered)}
          label="prêmios entregues no balcão"
        />
      </div>

      <Section title="Clientes cadastrados">
        <p>
          <strong>{formatCount(customers.total)}</strong> clientes no clube.{' '}
          <strong>{formatCount(customers.withApp)}</strong> já estão no app.{' '}
          <strong>{formatCount(visited)}</strong> tiveram pelo menos uma visita
          {customers.total > 0 ? `: ${customers.visitedPct}% da base` : ''}.
        </p>
      </Section>

      <Section title="Frequência">
        {visited === 0 ? (
          <p>Ninguém voltou ao clube neste período.</p>
        ) : (
          <>
            <p>
              Quem veio, veio em média{' '}
              <strong>{formatCount(frequency.average)} dias</strong>. A mediana é{' '}
              {formatCount(frequency.median)}{' '}
              {frequency.median === 1 ? 'dia' : 'dias'}
              {rhythm
                ? ': muita gente ainda está na primeira visita, e um grupo já criou ritmo'
                : ''}
              . O cliente que mais voltou veio em{' '}
              <strong>{formatCount(frequency.max)} dias</strong> diferentes.
            </p>
            <Table
              headers={['Dias de visita', 'Clientes']}
              rows={[
                ['1', formatCount(frequency.buckets.one)],
                ['2 ou 3', formatCount(frequency.buckets.twoOrThree)],
                ['4 a 7', formatCount(frequency.buckets.fourToSeven)],
                ['8 ou mais', formatCount(frequency.buckets.eightPlus)],
              ]}
            />
          </>
        )}
      </Section>

      <Section title="Campanhas realizadas">
        {briefing.campaigns.length === 0 ? (
          <p>Nenhuma campanha neste período.</p>
        ) : (
          <>
            <p>
              {formatCount(briefing.campaigns.length)}{' '}
              {briefing.campaigns.length === 1
                ? 'campanha foi criada e ativada'
                : 'campanhas foram criadas e ativadas'}{' '}
              no painel.
              {stampCampaigns.map((campaign) => ` ${stampStory(campaign)}`)}
              {checkInCampaigns.map((campaign) => ` ${checkInStory(campaign)}`)}
            </p>
            {spendCampaigns.length > 0 && (
              <p className="mt-3">
                {revenue.pointsStartedOn ? (
                  <>Em {formatDay(revenue.pointsStartedOn)} a casa ligou o programa de pontos</>
                ) : (
                  <>A casa ligou o programa de pontos</>
                )}
                {pointsPerReal != null ? `: ${pointsRule(pointsPerReal)}` : ''}
                , e o ponto fica na conta até o cliente escolher o prêmio.{' '}
                {formatCount(activePrizes)}{' '}
                {activePrizes === 1 ? 'campanha está ativa' : 'campanhas estão ativas'}.
                {revenue.pointsPurchases > 0 && (
                  <>
                    {' '}
                    O acúmulo foi de {formatCount(revenue.pointsPurchases)} compras,
                    de {formatCount(revenue.pointsPeople)} pessoas.
                  </>
                )}
              </p>
            )}
            {tableCampaigns.length > 0 && (
              <Table
                headers={
                  showCheckIns
                    ? ['Campanha', 'Meta', 'Situação', 'Check-ins', 'Entregues']
                    : ['Campanha', 'Meta', 'Situação', 'Entregues']
                }
                rows={tableCampaigns.map((campaign) => {
                  const row = [
                    campaign.name,
                    campaignMeta(campaign),
                    situation(campaign, earliestActivation),
                  ];
                  if (showCheckIns) row.push(formatCount(campaign.checkIns));
                  row.push(formatCount(campaign.delivered));
                  return row;
                })}
              />
            )}
          </>
        )}
      </Section>

      <Section title="Resgates">
        {redeems.count === 0 ? (
          <p>Nenhum prêmio resgatado neste período.</p>
        ) : (
          <p>
            <strong>{formatCount(redeems.count)}</strong> prêmios resgatados no app,
            por <strong>{formatCount(redeems.people)}</strong>{' '}
            {redeems.people === 1 ? 'cliente' : 'clientes'}.{' '}
            <strong>{formatCount(redeems.delivered)}</strong> já foram entregues no
            balcão
            {deliveredParts.length > 0 ? `: ${joinPt(deliveredParts)}` : ''}.
            {redeems.loose.length > 0 && (
              <> {looseSentence(redeems.loose)}</>
            )}
          </p>
        )}
      </Section>

      <Section title="Retornos">
        {visited === 0 ? (
          <p>Sem visitas para medir retorno.</p>
        ) : (
          <p>
            <strong>{formatCount(returns.customers)}</strong> clientes voltaram em
            outro dia. A taxa de retorno é <strong>{returns.ratePct}%</strong>.
          </p>
        )}
      </Section>

      <Section title="Receita atribuída">
        {money.purchases === 0 ? (
          <p>Nenhuma compra com valor foi lançada no acúmulo.</p>
        ) : (
          <p>
            As compras lançadas no acúmulo{money.points ? ' de pontos' : ''} somam{' '}
            <strong>{formatBrl(money.cents)}</strong>, em{' '}
            {formatCount(money.purchases)} vendas. O ticket médio é{' '}
            <strong>{formatBrl(money.ticket)}</strong>.
          </p>
        )}
        {revenue.redeemPurchases > 0 && (
          <p className="mt-2">
            Na entrega do prêmio, o valor da compra é opcional. Foi informado em{' '}
            {formatCount(revenue.redeemPurchases)}{' '}
            {revenue.redeemPurchases === 1 ? 'entrega' : 'entregas'} e soma{' '}
            <strong>{formatBrl(revenue.redeemCents)}</strong>.
          </p>
        )}
        {(revenue.cashbackEarnedCents > 0 || revenue.cashbackSpentCents > 0) && (
          <p className="mt-2">
            O cashback creditou <strong>{formatBrl(revenue.cashbackEarnedCents)}</strong>{' '}
            e foi usado em <strong>{formatBrl(revenue.cashbackSpentCents)}</strong>.
          </p>
        )}
      </Section>

      <Section title="Uso do HUB">
        <p>
          {hub.weekdays === 7 && (
            <>A operação está no balcão, todos os dias da semana. </>
          )}
          De {formatDay(period.from)} a {formatDay(period.to)}, a equipe lançou
          movimento em{' '}
          <strong>
            {formatCount(hub.activeDays)} dos {formatCount(period.days)} dias
          </strong>
          : {formatCount(hub.posts)} lançamentos. O WhatsApp da casa está{' '}
          {hub.whatsappConnected ? 'conectado' : 'desconectado'}.{' '}
          {briefing.campaigns.length === 1
            ? 'A campanha foi montada no painel.'
            : `As ${formatCount(briefing.campaigns.length)} campanhas foram montadas no painel.`}
        </p>
        {hub.weeks.length > 0 && (
          <Table
            headers={['Semana', 'Pessoas', 'Visitas', 'Compras', 'Reais']}
            numeric
            rows={hub.weeks.map((week) => [
              weekLabel(week.weekStart, period.from, period.to),
              formatCount(week.people),
              formatCount(week.visits),
              formatCount(week.purchases),
              formatReais(week.spendCents),
            ])}
          />
        )}
        <p className="mt-3 text-[13px] text-[var(--color-neutral-500)]">
          Visita é um dia em que o cliente carimbou, pontuou ou resgatou.
          {briefing.checkIns.count > 0 && ' Check-in também conta como visita.'}{' '}
          Retorno é cliente com dois dias ou mais.
          {lastWeekOpen && lastWeek && (
            <>
              {' '}
              A semana de {formatDay(lastWeek.weekStart)}{' '}
              {period.endsToday
                ? 'ainda está em curso.'
                : `entra até ${formatDay(period.to)}.`}
            </>
          )}
        </p>
      </Section>
    </article>
  );
}

function looseSentence(
  loose: Briefing['redeems']['loose'],
) {
  return loose
    .map((redeem) => {
      const money =
        redeem.amountCents != null && redeem.amountCents > 0
          ? `, de ${formatBrl(redeem.amountCents)},`
          : '';
      return `Um resgate de ${formatDay(redeem.date)}${money} entrou sem campanha e ${
        redeem.delivered ? 'foi entregue' : 'ainda não foi entregue'
      }.`;
    })
    .join(' ');
}

function Kpi({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <p className="text-[36px] font-semibold leading-none tracking-[-0.03em]">
        {value}
      </p>
      <p className="mt-2 max-w-[14ch] text-[13px] leading-snug text-[var(--color-neutral-500)]">
        {label}
      </p>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-[18px] font-semibold tracking-[-0.02em]">{title}</h2>
      <div className="mt-2">{children}</div>
    </section>
  );
}

function Table({
  headers,
  rows,
  numeric = false,
}: {
  headers: string[];
  rows: Array<Array<string | number>>;
  numeric?: boolean;
}) {
  return (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full border-collapse text-left text-[14px]">
        <thead>
          <tr className="border-b border-[var(--color-ink)] text-[11px] font-semibold uppercase tracking-[0.06em]">
            {headers.map((header, index) => (
              <th
                key={header}
                className={`py-2 pr-3 font-semibold ${numeric && index > 0 ? 'text-right' : ''}`}
              >
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index} className="border-b border-[var(--color-hairline)]">
              {row.map((cell, cellIndex) => (
                <td
                  key={cellIndex}
                  className={`py-2 pr-3 align-top ${numeric && cellIndex > 0 ? 'text-right tabular-nums' : ''}`}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
