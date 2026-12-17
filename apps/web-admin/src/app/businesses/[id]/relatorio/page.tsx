'use client';

import { FormEvent, useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AdminShell } from '@/components/admin-shell';
import { useAuth } from '@/lib/auth-context';
import { API_URL } from '@/lib/api';
import {
  CAMPAIGN_STATUS_LABEL,
  CAMPAIGN_TYPE_LABEL,
} from '@/lib/labels';

type Briefing = {
  business: { id: string; name: string; timeZone: string };
  period: { from: string; to: string; days: number };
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
  campaigns: Array<{
    id: string;
    name: string;
    type: string;
    status: string;
    rewardTitle: string | null;
    stampsNeeded: number | null;
    pointsPerReal: number | null;
    cashbackPercent: number | null;
    earns: number;
    earnPeople: number;
    redeems: number;
    redeemPeople: number;
    delivered: number;
    checkIns: number;
    checkInPeople: number;
  }>;
  redeems: { count: number; people: number; delivered: number };
  returns: { customers: number; ratePct: number };
  revenue: {
    earnCents: number;
    purchases: number;
    purchasePeople: number;
    ticketCents: number;
    redeemCents: number;
    redeemPurchases: number;
    cashbackEarnedCents: number;
    cashbackSpentCents: number;
  };
  checkIns: { count: number; people: number };
  hub: {
    activeDays: number;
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

function formatDay(ymd: string) {
  const [year, month, day] = ymd.split('-');
  if (!year || !month || !day) return ymd;
  return `${Number(day)} ${['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][Number(month) - 1]} ${year}`;
}

function formatBrl(cents: number) {
  return (cents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function formatCount(value: number) {
  return value.toLocaleString('pt-BR');
}

function campaignGoal(campaign: Briefing['campaigns'][number]) {
  if (campaign.type === 'stamps' && campaign.stampsNeeded) {
    return `${campaign.stampsNeeded} carimbos`;
  }
  if (campaign.type === 'checkin' && campaign.stampsNeeded) {
    return `${campaign.stampsNeeded} check-ins`;
  }
  if (campaign.type === 'spend' && campaign.pointsPerReal) {
    return `R$ ${campaign.pointsPerReal.toLocaleString('pt-BR')} → 1 ponto`;
  }
  if (campaign.type === 'cashback' && campaign.cashbackPercent != null) {
    return `${campaign.cashbackPercent}% de cashback`;
  }
  return campaign.rewardTitle ?? '—';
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

  const visited = briefing?.customers.visited ?? 0;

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

      {briefing && (
        <article className="mx-auto max-w-[760px] text-[15px] leading-relaxed text-[var(--color-ink)]">
          <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[var(--color-neutral-400)]">
            Relatório da conversa
          </p>
          <h1 className="mt-1 text-[32px] font-semibold tracking-[-0.03em]">
            {briefing.business.name}
          </h1>
          <p className="mt-1 text-[14px] text-[var(--color-neutral-500)]">
            De {formatDay(briefing.period.from)} a {formatDay(briefing.period.to)}.
            Horário do estabelecimento. Lançamentos desfeitos ficam de fora.
          </p>
          <p className="mt-6 text-[18px] leading-snug">
            {briefing.customers.total === 0 ? (
              'Ainda não há clientes neste clube.'
            ) : (
              <>
                <strong>{formatCount(briefing.customers.total)} clientes cadastrados</strong>
                {visited > 0 && (
                  <>
                    , <strong>{briefing.customers.visitedPct}% já vieram</strong>
                  </>
                )}
                {briefing.revenue.earnCents > 0 && (
                  <>
                    , e <strong>{formatBrl(briefing.revenue.earnCents)}</strong> em
                    compras passaram pelo clube
                  </>
                )}
                .
              </>
            )}
          </p>

          <Section title="Clientes cadastrados">
            <p>
              <strong>{formatCount(briefing.customers.total)}</strong> clientes no
              clube. <strong>{formatCount(briefing.customers.withApp)}</strong> já
              estão no app.
            </p>
            <p className="mt-2">
              <strong>{formatCount(visited)}</strong> tiveram pelo menos uma visita.
              {briefing.customers.total > 0 && (
                <> São {briefing.customers.visitedPct}% da base.</>
              )}
            </p>
          </Section>

          <Section title="Frequência">
            {visited === 0 ? (
              <p>Ninguém voltou ao clube neste período.</p>
            ) : (
              <>
                <p>
                  Quem veio, veio em média{' '}
                  <strong>{formatCount(briefing.frequency.average)} dias</strong>. A
                  mediana é {formatCount(briefing.frequency.median)}{' '}
                  {briefing.frequency.median === 1 ? 'dia' : 'dias'}.
                </p>
                <Table
                  headers={['Dias de visita', 'Clientes']}
                  rows={[
                    ['1', briefing.frequency.buckets.one],
                    ['2 ou 3', briefing.frequency.buckets.twoOrThree],
                    ['4 a 7', briefing.frequency.buckets.fourToSeven],
                    ['8 ou mais', briefing.frequency.buckets.eightPlus],
                  ]}
                />
                <p className="mt-2">
                  O cliente que mais voltou veio em{' '}
                  <strong>{formatCount(briefing.frequency.max)} dias</strong>{' '}
                  diferentes.
                </p>
              </>
            )}
          </Section>

          <Section title="Campanhas">
            {briefing.campaigns.length === 0 ? (
              <p>Nenhuma campanha neste período.</p>
            ) : (
              <Table
                headers={['Campanha', 'Tipo', 'Situação', 'Movimento', 'Prêmios']}
                rows={briefing.campaigns.map((campaign) => [
                  campaign.name,
                  `${CAMPAIGN_TYPE_LABEL[campaign.type] ?? campaign.type} · ${campaignGoal(campaign)}`,
                  CAMPAIGN_STATUS_LABEL[campaign.status] ?? campaign.status,
                  [
                    campaign.earns > 0
                      ? `${formatCount(campaign.earns)} acúmulos · ${formatCount(campaign.earnPeople)} pessoas`
                      : '',
                    campaign.checkIns > 0
                      ? `${formatCount(campaign.checkIns)} check-ins`
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' · ') || '—',
                  campaign.redeems > 0
                    ? `${formatCount(campaign.delivered)} de ${formatCount(campaign.redeems)}`
                    : '—',
                ])}
              />
            )}
          </Section>

          <Section title="Resgates">
            {briefing.redeems.count === 0 ? (
              <p>Nenhum prêmio resgatado neste período.</p>
            ) : (
              <p>
                <strong>{formatCount(briefing.redeems.count)}</strong> prêmios
                resgatados, por <strong>{formatCount(briefing.redeems.people)}</strong>{' '}
                {briefing.redeems.people === 1 ? 'cliente' : 'clientes'}.{' '}
                <strong>{formatCount(briefing.redeems.delivered)}</strong> já foram
                entregues no balcão.
              </p>
            )}
          </Section>

          {briefing.checkIns.count > 0 && (
            <Section title="Check-ins">
              <p>
                <strong>{formatCount(briefing.checkIns.count)}</strong> check-ins, de{' '}
                <strong>{formatCount(briefing.checkIns.people)}</strong>{' '}
                {briefing.checkIns.people === 1 ? 'pessoa' : 'pessoas'}.
              </p>
            </Section>
          )}

          <Section title="Retornos">
            {visited === 0 ? (
              <p>Sem visitas para medir retorno.</p>
            ) : (
              <p>
                <strong>{formatCount(briefing.returns.customers)}</strong> clientes
                voltaram em outro dia. A taxa de retorno é{' '}
                <strong>{briefing.returns.ratePct}%</strong>: de quem teve visita,{' '}
                {briefing.returns.ratePct} em cada 100 vieram duas vezes ou mais.
              </p>
            )}
          </Section>

          <Section title="Receita atribuída">
            {briefing.revenue.purchases === 0 ? (
              <p>Nenhuma compra com valor foi lançada no acúmulo.</p>
            ) : (
              <p>
                As compras lançadas no acúmulo somam{' '}
                <strong>{formatBrl(briefing.revenue.earnCents)}</strong>, em{' '}
                {formatCount(briefing.revenue.purchases)} vendas de{' '}
                {formatCount(briefing.revenue.purchasePeople)} pessoas. O ticket
                médio é <strong>{formatBrl(briefing.revenue.ticketCents)}</strong>.
              </p>
            )}
            {briefing.revenue.redeemPurchases > 0 && (
              <p className="mt-2">
                Na entrega do prêmio, o valor da compra foi informado em{' '}
                {formatCount(briefing.revenue.redeemPurchases)}{' '}
                {briefing.revenue.redeemPurchases === 1 ? 'entrega' : 'entregas'} e
                soma <strong>{formatBrl(briefing.revenue.redeemCents)}</strong>.
              </p>
            )}
            {(briefing.revenue.cashbackEarnedCents > 0 ||
              briefing.revenue.cashbackSpentCents > 0) && (
              <p className="mt-2">
                O cashback creditou{' '}
                <strong>{formatBrl(briefing.revenue.cashbackEarnedCents)}</strong> e
                foi usado em{' '}
                <strong>{formatBrl(briefing.revenue.cashbackSpentCents)}</strong>.
              </p>
            )}
          </Section>

          <Section title="Uso do painel">
            <p>
              A equipe lançou movimento em{' '}
              <strong>
                {formatCount(briefing.hub.activeDays)} dos {formatCount(briefing.period.days)} dias
              </strong>
              . O WhatsApp da casa está{' '}
              {briefing.hub.whatsappConnected ? 'conectado' : 'desconectado'}.{' '}
              {formatCount(briefing.campaigns.length)}{' '}
              {briefing.campaigns.length === 1 ? 'campanha entra' : 'campanhas entram'}{' '}
              neste recorte.
            </p>
            {briefing.hub.weeks.some((week) => week.people > 0) && (
              <Table
                headers={['Semana', 'Pessoas', 'Visitas', 'Compras', 'Reais']}
                rows={briefing.hub.weeks
                  .filter((week) => week.people > 0 || week.purchases > 0)
                  .map((week) => [
                    formatDay(week.weekStart),
                    formatCount(week.people),
                    formatCount(week.visits),
                    formatCount(week.purchases),
                    formatBrl(week.spendCents),
                  ])}
              />
            )}
            <p className="mt-3 text-[13px] text-[var(--color-neutral-500)]">
              Visita é um dia em que o cliente carimbou, pontuou, fez check-in ou
              resgatou. Retorno é cliente com dois dias ou mais.
            </p>
          </Section>
        </article>
      )}
    </AdminShell>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="mt-8 border-t border-[var(--color-hairline)] pt-4">
      <h2 className="text-[18px] font-semibold tracking-[-0.02em]">{title}</h2>
      <div className="mt-2">{children}</div>
    </section>
  );
}

function Table({
  headers,
  rows,
}: {
  headers: string[];
  rows: Array<Array<string | number>>;
}) {
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full border-collapse text-left text-[14px]">
        <thead>
          <tr className="border-b border-[var(--color-hairline)] text-[12px] font-semibold uppercase tracking-[0.04em] text-[var(--color-neutral-400)]">
            {headers.map((header) => (
              <th key={header} className="px-2 py-2 font-semibold">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index} className="border-b border-[var(--color-hairline)]">
              {row.map((cell, cellIndex) => (
                <td key={cellIndex} className="px-2 py-2 align-top">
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
