import { Prisma, prisma } from '@frego/db';

export const CONSULTA_DAILY_CAP = 20;
export const CONSULTA_BURST_CAP = 10;
export const CONSULTA_DAY_MS = 24 * 60 * 60 * 1000;
export const CONSULTA_BURST_MS = 10 * 60 * 1000;

export type ConsultaBudget = 'ok' | 'notice-day' | 'notice-burst' | 'stop';

export function consultaBudget(
  day: number,
  burst: number,
  caps: { day: number; burst: number } = {
    day: CONSULTA_DAILY_CAP,
    burst: CONSULTA_BURST_CAP,
  },
): ConsultaBudget {
  if (day > caps.day || burst > caps.burst) return 'stop';
  if (day === caps.day) return 'notice-day';
  if (burst === caps.burst) return 'notice-burst';
  return 'ok';
}

export function consultaCapsFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): { day: number; burst: number } {
  return {
    day: positiveInt(env.CONSULTA_DAILY_REPLIES, CONSULTA_DAILY_CAP),
    burst: positiveInt(env.CONSULTA_BURST_REPLIES, CONSULTA_BURST_CAP),
  };
}

export type ConsultaSlot =
  | { action: 'send' | 'notice-day' | 'notice-burst'; id: string }
  | { action: 'stop' };

/** Reserves one reply before it is sent. Released when Meta does not accept it. */
export async function takeConsultaSlot(phoneE164: string): Promise<ConsultaSlot> {
  const caps = consultaCapsFromEnv();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          const now = Date.now();
          const whereRecent = (ms: number) => ({
            phoneE164,
            createdAt: { gt: new Date(now - ms) },
          });
          const [day, burst] = await Promise.all([
            tx.consultaReply.count({ where: whereRecent(CONSULTA_DAY_MS) }),
            tx.consultaReply.count({ where: whereRecent(CONSULTA_BURST_MS) }),
          ]);
          const decision = consultaBudget(day, burst, caps);
          if (decision === 'stop') return { action: 'stop' as const };
          const row = await tx.consultaReply.create({ data: { phoneE164 } });
          return {
            action: decision === 'ok' ? ('send' as const) : decision,
            id: row.id,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code !== 'P2034' || attempt === 1) throw err;
    }
  }
  return { action: 'stop' };
}

export async function releaseConsultaSlot(id: string): Promise<void> {
  await prisma.consultaReply.delete({ where: { id } }).catch(() => undefined);
}

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) return fallback;
  return parsed;
}
