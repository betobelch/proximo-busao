import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Contexto } from '../../contexto.js';
import { criarMeta, erros, Id, resposta } from '../../http/esquemas.js';

const Resumo = z.object({
  amostras: z.number().int(),
  mediaMinutos: z.number(),
  desvioMinutos: z.number().nullable(),
  coeficienteVariacao: z
    .number()
    .nullable()
    .meta({ description: 'Desvio ÷ média. Quanto menor, mais regular' }),
  regularidade: z.enum(['alta', 'media', 'baixa']).nullable(),
});

const Intervalos = z
  .object({
    desde: z.string().meta({ example: '2026-12-01' }),
    tipoDia: z.enum(['todos', 'util', 'sabado', 'domingo']),
    diasComDados: z.number().int(),
    geral: Resumo.pick({ amostras: true, mediaMinutos: true }).nullable(),
    faixas: z.array(Resumo.extend({ hora: z.number().int().min(0).max(23) })),
  })
  .meta({ id: 'Intervalos' });

export const rotasHistorico: FastifyPluginAsyncZod<{ ctx: Contexto }> = async (app, { ctx }) => {
  const meta = criarMeta(ctx.config.MODO_DEMO);
  app.get(
    '/linhas/:id/intervalos',
    {
      schema: {
        tags: ['Histórico'],
        summary: 'Intervalo médio entre ônibus por faixa de horário',
        description:
          'Calculado a partir das posições gravadas pelo worker de histórico. Só há dados para as linhas ' +
          'em LINHAS_MONITORADAS; para as demais, `faixas` vem vazia.',
        params: Id,
        querystring: z.object({
          dias: z.coerce.number().int().min(1).max(365).default(30),
          tipoDia: z.enum(['todos', 'util', 'sabado', 'domingo']).default('todos'),
        }),
        response: { 200: resposta(Intervalos), ...erros.comuns, ...erros.naoEncontrado, ...erros.sptrans },
      },
    },
    async ({ params, query }) =>
      meta.um({
        valor: await ctx.historico.intervalos(params.id, query.dias, query.tipoDia),
        em: new Date().toISOString(),
        desatualizado: false,
      }),
  );
};
