// Troca `linha` e `paradas` dos fixtures por respostas reais da Olho Vivo. Precisa de SPTRANS_TOKEN.
// Uso: npm run fixtures:gravar -- 875A-10
// Os esquemas descartam campos desconhecidos; token, cookie e cabeçalhos nunca chegam ao arquivo.
import fs from 'node:fs';
import path from 'node:path';
import { pino } from 'pino';
import { LinhasBrutas, ParadasBrutas } from '../src/clients/esquemas.js';
import { PASTA_FIXTURES } from '../src/clients/fixtures.js';
import { SessaoEmMemoria } from '../src/clients/sessao.js';
import { TransporteHttp } from '../src/clients/transporte-http.js';

const [letreiro] = process.argv.slice(2);
const token = process.env.SPTRANS_TOKEN;
if (!letreiro || !/^\w+-\d+$/.test(letreiro) || !token) {
  console.error('Uso: SPTRANS_TOKEN=… npm run fixtures:gravar -- 875A-10');
  process.exit(1);
}

const t = new TransporteHttp(
  { url: 'https://api.olhovivo.sptrans.com.br/v2.1', token, tempoLimiteMs: 15_000 },
  new SessaoEmMemoria(),
  pino({ level: 'warn' }),
);
const linhas = LinhasBrutas.parse(await t.get('/Linha/Buscar', { termosBusca: letreiro })).filter(
  (l) => `${l.lt}-${l.tl}` === letreiro.toUpperCase(),
);
if (linhas.length === 0) throw new Error(`A SPTrans não devolveu a linha ${letreiro}.`);

for (const linha of linhas) {
  const paradas = ParadasBrutas.parse(
    await t.get('/Parada/BuscarParadasPorLinha', { codigoLinha: linha.cl }),
  );
  const arquivo = path.join(PASTA_FIXTURES, `${letreiro.toUpperCase()}-${linha.sl}.json`);
  const anterior = fs.existsSync(arquivo)
    ? (JSON.parse(fs.readFileSync(arquivo, 'utf8')) as { trajeto: unknown })
    : null;
  // A Olho Vivo não informa o traçado: mantém o do OpenStreetMap ou liga as paradas em linha reta.
  const trajeto = anterior?.trajeto ?? paradas.map((p) => [p.py, p.px]);
  const origem = `Olho Vivo, ${new Date().toISOString().slice(0, 10)}; traçado: ${anterior ? 'OpenStreetMap (ODbL)' : 'retas entre as paradas'}`;
  fs.writeFileSync(arquivo, `${JSON.stringify({ origem, linha, paradas, trajeto }, null, 1)}\n`);
  console.log(`${path.basename(arquivo)}: ${paradas.length} paradas`);
}
