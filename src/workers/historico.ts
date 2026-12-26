import { lerConfigOuSair } from '../config/index.js';
import { criarContexto } from '../contexto.js';
import { semearHistoricoDemo } from '../modules/historico/demo.js';
import { aoEncerrar } from '../shared/encerramento.js';
import { conexaoFila, criarFila, criarWorker } from './filas.js';

const config = lerConfigOuSair();
const ctx = await criarContexto(config, 'historico');
const { log, historico } = ctx;
const conexao = conexaoFila(config);
const fila = criarFila('historico', conexao, log);

const tarefas: Record<string, () => Promise<unknown>> = {
  coletar: () => historico.coletar(),
  agregar: async () => ({ faixas: await historico.agregar() }),
  limpar: async () => ({ apagadas: await historico.limpar() }),
  catalogo: () => historico.sincronizarCatalogo(),
  semear: async () => ({ faixas: await semearHistoricoDemo(ctx) }),
};

const worker = criarWorker('historico', conexao, log, async (job) => {
  const inicio = performance.now();
  const resultado = await tarefas[job.name]!();
  log.info({ tarefa: job.name, ms: Math.round(performance.now() - inicio), resultado }, 'tarefa concluída');
});

aoEncerrar(log, [
  // close() espera a tarefa em andamento terminar.
  ['worker', () => worker.close()],
  ['fila', () => fila.close()],
  ['conexão da fila', async () => conexao.disconnect()],
  ['conexões', () => ctx.fechar()],
]);

// Agendadores com nome fixo: reiniciar ou ter duas réplicas não duplica as tarefas.
await fila.upsertJobScheduler('coletar', { every: config.COLETA_INTERVALO_S * 1000 }, { name: 'coletar' });
await fila.upsertJobScheduler('agregar', { every: 10 * 60_000 }, { name: 'agregar' });
await fila.upsertJobScheduler(
  'limpar',
  { pattern: '0 30 3 * * *', tz: 'America/Sao_Paulo' },
  { name: 'limpar' },
);
await fila.upsertJobScheduler('catalogo', { every: 24 * 3_600_000 }, { name: 'catalogo' });
if (config.MODO_DEMO) await fila.add('semear', {}, { jobId: 'semear-inicial' });

log.info({ linhas: config.LINHAS_MONITORADAS }, 'worker de histórico no ar');
