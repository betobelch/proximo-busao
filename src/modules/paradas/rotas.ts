import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Contexto } from '../../contexto.js';
import {
  Busca,
  criarMeta,
  erros,
  Id,
  lista,
  Paginacao,
  ParadaSaida,
  PrevisaoSaida,
  resposta,
} from '../../http/esquemas.js';

export const rotasParadas: FastifyPluginAsyncZod<{ ctx: Contexto }> = async (app, { ctx }) => {
  const meta = criarMeta(ctx.config.MODO_DEMO);
  const tags = ['Paradas'];

  app.get(
    '/paradas',
    {
      schema: {
        tags,
        summary: 'Busca paradas por nome ou endereço',
        querystring: z.object({ busca: Busca, ...Paginacao }),
        response: { 200: lista(ParadaSaida), ...erros.comuns, ...erros.sptrans },
      },
    },
    async ({ query }) => meta.pagina(await ctx.paradas.buscar(query.busca), query),
  );

  app.get(
    '/paradas/proximas',
    {
      schema: {
        tags,
        summary: 'Paradas próximas de um ponto',
        description:
          'A Olho Vivo não busca paradas por posição. Esta rota usa o catálogo local, formado pelas ' +
          'paradas já consultadas, pelas das linhas monitoradas e pelas importadas do GTFS.',
        querystring: z.object({
          lat: z.coerce.number().min(-90).max(90).meta({ example: -23.5614 }),
          lng: z.coerce.number().min(-180).max(180).meta({ example: -46.6559 }),
          raio: z.coerce.number().int().min(50).max(5000).default(500).meta({ description: 'Metros' }),
          ...Paginacao,
        }),
        response: {
          200: lista(ParadaSaida.extend({ distanciaM: z.number().int() })),
          ...erros.comuns,
        },
      },
    },
    async ({ query }) => {
      const valor = await ctx.paradas.proximas({ latitude: query.lat, longitude: query.lng }, query.raio);
      return meta.pagina({ valor, em: new Date().toISOString(), desatualizado: false }, query);
    },
  );

  app.get(
    '/paradas/:id/previsao',
    {
      schema: {
        tags,
        summary: 'Previsão de chegada dos ônibus na parada',
        params: Id,
        response: { 200: resposta(PrevisaoSaida), ...erros.comuns, ...erros.naoEncontrado, ...erros.sptrans },
      },
    },
    async ({ params }) => meta.um(await ctx.paradas.previsao(params.id)),
  );
};
