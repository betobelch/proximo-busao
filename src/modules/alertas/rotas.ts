import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Contexto } from '../../contexto.js';
import { erros } from '../../http/esquemas.js';
import { NaoAutorizado } from '../../shared/erros.js';
import type { Alerta } from './repositorio.js';

const Hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'use o formato HH:MM');
const codigo = z.number().int().positive().max(2_147_483_647);

const Pedido = z
  .strictObject({
    linhaId: codigo,
    paradaId: codigo,
    minutos: z.number().int().min(1).max(60).meta({ description: 'Avisa quando faltar isto ou menos' }),
    dias: z
      .array(z.number().int().min(0).max(6))
      .min(1)
      .max(7)
      .meta({ description: '0 = domingo … 6 = sábado' }),
    horaInicio: Hora,
    horaFim: Hora.meta({ description: 'Menor que horaInicio: a janela termina no dia seguinte' }),
    canal: z.discriminatedUnion('tipo', [
      z.strictObject({ tipo: z.literal('telegram') }),
      z.strictObject({ tipo: z.literal('webhook'), url: z.url({ protocol: /^https?$/ }).max(500) }),
    ]),
  })
  .meta({
    id: 'NovoAlerta',
    example: {
      linhaId: 90001,
      paradaId: 370010319,
      minutos: 10,
      dias: [1, 2, 3, 4, 5],
      horaInicio: '07:00',
      horaFim: '09:00',
      canal: { tipo: 'webhook', url: 'https://exemplo.com.br/busao' },
    },
  });

const AlertaSaida = z
  .object({
    id: z.uuid(),
    linhaId: z.number().int(),
    paradaId: z.number().int(),
    minutos: z.number().int(),
    dias: z.array(z.number().int()),
    horaInicio: z.string(),
    horaFim: z.string(),
    canal: z.enum(['telegram', 'webhook']),
    ativo: z.boolean(),
    criadoEm: z.iso.datetime(),
  })
  .meta({ id: 'Alerta' });

const AlertaCriado = AlertaSaida.extend({
  chave: z.string().meta({ description: 'Gerencia este alerta. Só aparece aqui' }),
  segredo: z.string().nullable().meta({ description: 'Confere a assinatura do webhook. Só aparece aqui' }),
  vincularEm: z.string().nullable().meta({ description: 'Telegram: abra este link em até 24 h para ativar' }),
}).meta({ id: 'AlertaCriado' });

const saida = (a: Alerta) => ({
  id: a.id,
  linhaId: a.linhaId,
  paradaId: a.paradaId,
  minutos: a.minutos,
  dias: a.dias,
  horaInicio: a.horaInicio,
  horaFim: a.horaFim,
  canal: a.canal,
  ativo: a.ativo,
  criadoEm: a.criadoEm.toISOString(),
});

function lerChave(autorizacao: string | undefined): string {
  const chave = /^Bearer ([\w-]{20,100})$/.exec(autorizacao ?? '')?.[1];
  if (!chave) throw new NaoAutorizado('Envie a chave do alerta em Authorization: Bearer CHAVE.');
  return chave;
}

export const rotasAlertas: FastifyPluginAsyncZod<{ ctx: Contexto }> = async (app, { ctx }) => {
  const tags = ['Alertas'];
  const params = z.object({ id: z.uuid() });
  const security = [{ chaveDoAlerta: [] }];

  app.post(
    '/alertas',
    {
      config: { rateLimit: { max: 10, timeWindow: 60_000 } },
      schema: {
        tags,
        summary: 'Cria um alerta: “me avise quando a linha X estiver a N minutos da parada Y”',
        description:
          'Dispara uma vez por janela. O webhook recebe um POST assinado: `x-busao-assinatura` é ' +
          '`sha256=` + HMAC-SHA256 de `x-busao-instante` + `.` + corpo, com o `segredo`. Uma entrega pode ' +
          'se repetir se a resposta se perder; use `x-busao-id` para descartar repetidas.',
        body: Pedido,
        response: {
          201: z.object({ dados: AlertaCriado }),
          ...erros.comuns,
          ...erros.naoEncontrado,
          ...erros.sptrans,
        },
      },
    },
    async ({ body }, res) => {
      const { alerta, ...segredos } = await ctx.alertas.criar(body);
      return res
        .code(201)
        .header('location', `/alertas/${alerta.id}`)
        .header('cache-control', 'no-store')
        .send({ dados: { ...saida(alerta), ...segredos } });
    },
  );

  app.get(
    '/alertas/:id',
    {
      schema: {
        tags,
        summary: 'Consulta um alerta',
        params,
        security,
        response: {
          200: z.object({ dados: AlertaSaida }),
          ...erros.comuns,
          ...erros.naoAutorizado,
          ...erros.naoEncontrado,
        },
      },
    },
    async ({ params, headers }) => ({
      dados: saida(await ctx.alertas.obter(params.id, lerChave(headers.authorization))),
    }),
  );

  app.delete(
    '/alertas/:id',
    {
      schema: {
        tags,
        summary: 'Apaga um alerta',
        params,
        security,
        response: {
          204: z.void().meta({ description: 'Apagado' }),
          ...erros.comuns,
          ...erros.naoAutorizado,
          ...erros.naoEncontrado,
        },
      },
    },
    async ({ params, headers }, res) => {
      await ctx.alertas.apagar(params.id, lerChave(headers.authorization));
      return res.code(204).send();
    },
  );
};
