import { lerConfigOuSair } from './config/index.js';
import { criarContexto } from './contexto.js';
import { criarApp } from './http/app.js';
import { aoEncerrar } from './shared/encerramento.js';

const config = lerConfigOuSair();
const ctx = await criarContexto(config, 'api');
const app = await criarApp(ctx);

aoEncerrar(ctx.log, [
  ['http', () => app.close()],
  ['conexões', () => ctx.fechar()],
]);

// No demo o catálogo cabe na memória: /paradas/proximas funciona mesmo sem o worker de histórico.
if (config.MODO_DEMO)
  await ctx.historico
    .sincronizarCatalogo()
    .catch((err: unknown) => ctx.log.warn({ err }, 'catálogo não sincronizado'));

await app.listen({ host: config.HOST, port: config.PORTA });
