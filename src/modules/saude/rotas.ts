import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Contexto } from '../../contexto.js';

const Dependencia = z.object({ status: z.enum(['ok', 'falha']), latenciaMs: z.number().nullable() });
const Saude = z
  .object({
    status: z.enum(['ok', 'degradado', 'falha']),
    modo: z.enum(['demo', 'real']),
    ativaHaS: z.number().int(),
    sptrans: z.object({
      sessao: z.enum(['simulada', 'nao-iniciada', 'ativa', 'falhou']),
      disjuntor: z.enum(['fechado', 'aberto', 'meio-aberto']),
      ultimoSucessoEm: z.string().nullable(),
    }),
    cache: Dependencia,
    banco: Dependencia,
  })
  .meta({ id: 'Saude' });

async function medir(fn: () => Promise<unknown>): Promise<z.infer<typeof Dependencia>> {
  const inicio = performance.now();
  try {
    await Promise.race([
      fn(),
      new Promise((_, rejeitar) => setTimeout(() => rejeitar(new Error('tempo esgotado')), 2000).unref()),
    ]);
    return { status: 'ok', latenciaMs: Math.round((performance.now() - inicio) * 10) / 10 };
  } catch {
    return { status: 'falha', latenciaMs: null };
  }
}

export const rotasSaude: FastifyPluginAsyncZod<{ ctx: Contexto }> = async (app, { ctx }) => {
  app.get(
    '/saude',
    {
      config: { rateLimit: false },
      logLevel: 'warn',
      schema: {
        tags: ['Operação'],
        summary: 'Estado da aplicação, da sessão com a SPTrans, do cache e do banco',
        description: 'Responde 503 se o banco falhar. SPTrans ou cache fora do ar deixam a API degradada.',
        response: { 200: Saude, 503: Saude },
      },
    },
    async (_req, res) => {
      const [cache, banco] = await Promise.all([
        medir(() => ctx.redis.ping()),
        medir(() => ctx.pool.query('select 1')),
      ]);
      const { modo, ...sptrans } = ctx.transporte.estado();
      const degradado =
        cache.status !== 'ok' || sptrans.disjuntor !== 'fechado' || sptrans.sessao === 'falhou';
      const status = banco.status !== 'ok' ? 'falha' : degradado ? 'degradado' : 'ok';
      return res
        .code(status === 'falha' ? 503 : 200)
        .header('cache-control', 'no-store')
        .send({ status, modo, ativaHaS: Math.floor(process.uptime()), sptrans, cache, banco });
    },
  );
};
