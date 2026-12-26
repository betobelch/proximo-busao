// Grava docs/openapi.json a partir dos esquemas das rotas. Precisa do PostgreSQL e do Redis no ar.
import fs from 'node:fs';
import { lerConfig } from '../src/config/index.js';
import { criarContexto } from '../src/contexto.js';
import { criarApp } from '../src/http/app.js';

const ctx = await criarContexto(
  lerConfig({
    DATABASE_URL: 'postgres://busao:busao@localhost:5436/busao',
    REDIS_URL: 'redis://localhost:6383',
    ...process.env,
    MODO_DEMO: 'true',
    LOG_NIVEL: 'silent',
  }),
  'openapi',
);
const app = await criarApp(ctx);
await app.ready();
fs.writeFileSync('docs/openapi.json', `${JSON.stringify(app.swagger(), null, 2)}\n`);
await app.close();
await ctx.fechar();
