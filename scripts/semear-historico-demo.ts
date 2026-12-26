// Gera 7 dias de intervalos simulados. O worker de histórico já faz isso na primeira vez que sobe.
import { lerConfigOuSair } from '../src/config/index.js';
import { criarContexto } from '../src/contexto.js';
import { semearHistoricoDemo } from '../src/modules/historico/demo.js';

const ctx = await criarContexto(lerConfigOuSair(), 'semear');
try {
  ctx.log.info({ faixas: await semearHistoricoDemo(ctx) }, 'histórico simulado gravado');
} finally {
  await ctx.fechar();
}
