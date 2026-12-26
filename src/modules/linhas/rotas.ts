import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Contexto } from '../../contexto.js';
import {
  Busca,
  criarMeta,
  erros,
  Id,
  LinhaDetalhada,
  LinhaSaida,
  lista,
  Paginacao,
  ParadaSaida,
  resposta,
  VeiculosSaida,
} from '../../http/esquemas.js';

export const rotasLinhas: FastifyPluginAsyncZod<{ ctx: Contexto }> = async (app, { ctx }) => {
  const meta = criarMeta(ctx.config.MODO_DEMO);
  const tags = ['Linhas'];

  app.get(
    '/linhas',
    {
      schema: {
        tags,
        summary: 'Busca linhas por número ou nome',
        querystring: z.object({ busca: Busca, ...Paginacao }),
        response: { 200: lista(LinhaSaida), ...erros.comuns, ...erros.sptrans },
      },
    },
    async ({ query }) => meta.pagina(await ctx.linhas.buscar(query.busca), query),
  );

  app.get(
    '/linhas/:id',
    {
      schema: {
        tags,
        summary: 'Detalhes da linha e seus sentidos',
        params: Id,
        response: {
          200: resposta(LinhaDetalhada),
          ...erros.comuns,
          ...erros.naoEncontrado,
          ...erros.sptrans,
        },
      },
    },
    async ({ params }) => meta.um(await ctx.linhas.detalhar(params.id)),
  );

  app.get(
    '/linhas/:id/veiculos',
    {
      schema: {
        tags,
        summary: 'Posição atual dos ônibus da linha',
        params: Id,
        response: { 200: resposta(VeiculosSaida), ...erros.comuns, ...erros.naoEncontrado, ...erros.sptrans },
      },
    },
    async ({ params }) => meta.um(await ctx.linhas.veiculos(params.id)),
  );

  app.get(
    '/linhas/:id/paradas',
    {
      schema: {
        tags,
        summary: 'Paradas atendidas pela linha',
        params: Id,
        response: {
          200: resposta(z.array(ParadaSaida)),
          ...erros.comuns,
          ...erros.naoEncontrado,
          ...erros.sptrans,
        },
      },
    },
    async ({ params }) => meta.um(await ctx.linhas.paradas(params.id)),
  );
};
