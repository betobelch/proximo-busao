import { PassThrough } from 'node:stream';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Contexto } from '../contexto.js';
import { erros, Id } from '../http/esquemas.js';
import { LimiteExcedido, ServicoIndisponivel } from '../shared/erros.js';
import { Distribuidor } from './distribuidor.js';

/** Quem não consegue ler tão rápido quanto recebe é desconectado, em vez de encher a memória. */
const MAXIMO_PENDENTE = 256 * 1024;

export const rotasAoVivo: FastifyPluginAsyncZod<{ ctx: Contexto }> = async (app, { ctx }) => {
  const { config } = ctx;
  const distribuidor = new Distribuidor(
    (id) => ctx.linhas.veiculos(id),
    { intervaloMs: config.INTERVALO_MINIMO_S * 1000, simulado: config.MODO_DEMO },
    ctx.log,
  );
  // preClose: as conexões longas precisam terminar antes de o servidor esperar por elas.
  app.addHook('preClose', async () => distribuidor.encerrar());

  const porIp = new Map<string, number>();
  let total = 0;

  app.get(
    '/linhas/:id/ao-vivo',
    {
      schema: {
        tags: ['Tempo real'],
        summary: 'Acompanha os ônibus da linha por Server-Sent Events',
        description:
          'Eventos: `posicoes`, com o mesmo corpo de /linhas/{id}/veiculos, e `erro`, com `detalhe`. ' +
          'A conexão continua aberta depois de um erro. No navegador, use `EventSource`.',
        params: Id,
        response: {
          200: {
            description: 'Fluxo de eventos',
            content: { 'text/event-stream': { schema: z.string() } },
          },
          ...erros.comuns,
          ...erros.naoEncontrado,
          ...erros.sptrans,
        },
      },
    },
    async ({ params, ip }, res) => {
      await ctx.linhas.obter(params.id);
      if (total >= config.LIMITE_CONEXOES_AO_VIVO)
        throw new ServicoIndisponivel('O limite de conexões ao vivo foi atingido. Tente mais tarde.');
      if ((porIp.get(ip) ?? 0) >= config.LIMITE_CONEXOES_AO_VIVO_POR_IP)
        throw new LimiteExcedido('Muitas conexões ao vivo a partir do mesmo endereço.', 30);

      const fluxo = new PassThrough();
      fluxo.on('error', () => {});
      total++;
      porIp.set(ip, (porIp.get(ip) ?? 0) + 1);
      fluxo.write('retry: 5000\n\n');
      const cancelar = distribuidor.assinar(params.id, {
        enviar: (quadro) => {
          if (fluxo.writableEnded || fluxo.destroyed) return;
          if (fluxo.writableLength + res.raw.writableLength > MAXIMO_PENDENTE) fluxo.destroy();
          else fluxo.write(quadro);
        },
        encerrar: () => fluxo.end(),
      });
      res.raw.once('close', () => {
        cancelar();
        fluxo.destroy();
        total--;
        const n = (porIp.get(ip) ?? 1) - 1;
        if (n > 0) porIp.set(ip, n);
        else porIp.delete(ip);
      });
      return res
        .type('text/event-stream; charset=utf-8')
        .header('cache-control', 'no-cache, no-transform')
        .header('x-accel-buffering', 'no')
        .send(fluxo as unknown as string);
    },
  );
};
