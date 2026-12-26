// Preenche o catálogo com todas as paradas da cidade, a partir do stops.txt do GTFS da SPTrans.
// Uso: npm run paradas:importar -- caminho/stops.txt
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import type { Parada } from '../src/clients/index.js';
import { lerConfigOuSair } from '../src/config/index.js';
import { criarContexto } from '../src/contexto.js';
import { RepositorioParadas } from '../src/modules/paradas/repositorio.js';

const [arquivo] = process.argv.slice(2);
if (!arquivo) {
  console.error('Uso: npm run paradas:importar -- caminho/stops.txt');
  process.exit(1);
}

/** Uma linha de CSV, com aspas. O stops.txt não tem quebras de linha dentro de campos. */
const campos = (linha: string) =>
  [...linha.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map(([, c = '']) =>
    c.startsWith('"') ? c.slice(1, -1).replaceAll('""', '"') : c,
  );

const paradas: Parada[] = [];
let cabecalho: string[] | null = null;
for await (const texto of createInterface({
  input: createReadStream(arquivo, 'utf8'),
  crlfDelay: Infinity,
})) {
  const valores = campos(texto.replace(/^\uFEFF/, ''));
  if (!cabecalho) {
    cabecalho = valores;
    continue;
  }
  const c = Object.fromEntries(cabecalho.map((nome, i) => [nome, valores[i]?.trim() ?? '']));
  const [id, latitude, longitude] = [Number(c.stop_id), Number(c.stop_lat), Number(c.stop_lon)];
  if (!Number.isInteger(id) || id <= 0 || !latitude || !longitude) continue;
  paradas.push({
    id,
    nome: c.stop_name || `Parada ${id}`,
    endereco: c.stop_desc || null,
    latitude,
    longitude,
  });
}

const ctx = await criarContexto(lerConfigOuSair(), 'importar');
try {
  await new RepositorioParadas(ctx.db).guardar(paradas);
  ctx.log.info({ paradas: paradas.length }, 'paradas importadas');
} finally {
  await ctx.fechar();
}
