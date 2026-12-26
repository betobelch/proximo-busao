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

await app.listen({ host: config.HOST, port: config.PORTA });
