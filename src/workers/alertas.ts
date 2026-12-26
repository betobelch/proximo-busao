import { setTimeout as esperar } from 'node:timers/promises';
import { lerConfigOuSair } from '../config/index.js';
import { criarContexto } from '../contexto.js';
import { aoEncerrar } from '../shared/encerramento.js';
import { conexaoFila, criarFila, criarWorker } from './filas.js';

const config = lerConfigOuSair();
const ctx = await criarContexto(config, 'alertas');
const { log, alertas, telegram } = ctx;
const conexao = conexaoFila(config);
const avaliacao = criarFila('alertas', conexao, log);
const envios = criarFila<{ disparoId: string }>('envios', conexao, log);

const avaliador = criarWorker('alertas', conexao, log, async () => {
  const pendentes = await alertas.avaliar();
  // O ID do disparo é o ID da tarefa: enfileirar de novo um pendente não duplica o envio.
  for (const disparoId of pendentes)
    await envios.add(
      'enviar',
      { disparoId },
      { jobId: disparoId, attempts: 5, backoff: { type: 'exponential', delay: 2000 } },
    );
  if (pendentes.length) log.info({ avisos: pendentes.length }, 'avisos enfileirados');
});

const enviador = criarWorker<{ disparoId: string }>(
  'envios',
  conexao,
  log,
  async (job) => {
    const ultima = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    const resultado = await alertas.enviar(job.data.disparoId, ultima);
    log.info({ disparoId: job.data.disparoId, resultado }, 'aviso processado');
  },
  5,
);

const parar = new AbortController();
async function ouvirTelegram() {
  let proxima = 0;
  while (telegram && !parar.signal.aborted) {
    try {
      for (const m of await telegram.mensagens(proxima, parar.signal)) {
        proxima = m.update_id + 1;
        if (m.message?.chat.type !== 'private' || !m.message.text) continue;
        const conversa = String(m.message.chat.id);
        const resposta = await alertas.responderMensagem(conversa, m.message.text);
        await telegram
          .enviar(conversa, resposta)
          .catch((err: unknown) => log.warn({ err }, 'resposta do bot não enviada'));
      }
    } catch (err) {
      if (parar.signal.aborted) return;
      log.warn({ err }, 'falha ao ouvir o Telegram');
      await esperar(5000, undefined, { signal: parar.signal }).catch(() => {});
    }
  }
}
const escuta = ouvirTelegram();

aoEncerrar(log, [
  ['telegram', () => (parar.abort(), escuta)],
  ['workers', () => Promise.all([avaliador.close(), enviador.close()])],
  ['filas', () => Promise.all([avaliacao.close(), envios.close()])],
  ['conexão da fila', async () => conexao.disconnect()],
  ['conexões', () => ctx.fechar()],
]);

await avaliacao.upsertJobScheduler(
  'avaliar',
  { every: config.ALERTAS_INTERVALO_S * 1000 },
  { name: 'avaliar' },
);
log.info({ telegram: Boolean(telegram) }, 'worker de alertas no ar');
