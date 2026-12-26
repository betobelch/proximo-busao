// Gera .data/demo-estatica: a interface sem servidor, para hospedar como arquivos.
// Uso: npm run exportar:demo
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { lerFixtures } from '../src/clients/fixtures.js';
import { ClienteOlhoVivo } from '../src/clients/olho-vivo.js';
import { Simulador } from '../src/clients/simulador.js';
import { simularDia } from '../src/modules/historico/demo.js';
import {
  calcularIntervalos,
  escolherReferencias,
  resumir,
  somarPorHora,
  type Somas,
} from '../src/modules/historico/dominio.js';
import { horaLocal, somarDias } from '../src/shared/tempo.js';

const RAIZ = path.resolve(import.meta.dirname, '..');
const SAIDA = path.join(RAIZ, '.data/demo-estatica');
const REPOSITORIO = 'https://github.com/betobelch/proximo-busao';
const DIAS = 7;

const fixtures = lerFixtures();
const cliente = new ClienteOlhoVivo(new Simulador(fixtures));
const hoje = horaLocal(new Date()).data;
const diaDaSemana = (data: string) => new Date(`${data}T00:00:00Z`).getUTCDay();
const tipos = {
  todos: () => true,
  util: (d: string) => diaDaSemana(d) % 6 !== 0,
  sabado: (d: string) => diaDaSemana(d) === 6,
  domingo: (d: string) => diaDaSemana(d) === 0,
};
const somar = (lista: Somas[]): Somas =>
  lista.reduce(
    (t, s) => ({
      amostras: t.amostras + s.amostras,
      somaMinutos: t.somaMinutos + s.somaMinutos,
      somaQuadrados: t.somaQuadrados + s.somaQuadrados,
    }),
    { amostras: 0, somaMinutos: 0, somaQuadrados: 0 },
  );

const intervalos: Record<string, unknown> = {};
for (const linha of await cliente.linhasEmCirculacao()) {
  const referencias = escolherReferencias(await cliente.paradasDaLinha(linha.id));
  const faixas = [];
  for (let d = DIAS; d >= 1; d--) {
    const { posicoes, inicio } = await simularDia(linha.id, somarDias(hoje, -d));
    faixas.push(...somarPorHora(calcularIntervalos(posicoes, referencias).filter((i) => i.em >= inicio)));
  }
  for (const [tipo, serve] of Object.entries(tipos)) {
    const doTipo = faixas.filter((f) => serve(f.data));
    const total = resumir(somar(doTipo));
    intervalos[`${linha.id} ${tipo}`] = {
      tipoDia: tipo,
      diasComDados: new Set(doTipo.map((f) => f.data)).size,
      geral: total.amostras ? { amostras: total.amostras, mediaMinutos: total.mediaMinutos } : null,
      faixas: [...Map.groupBy(doTipo, (f) => f.hora)]
        .sort(([a], [b]) => a - b)
        .map(([hora, lista]) => ({ hora, ...resumir(somar(lista)) })),
    };
  }
}

fs.rmSync(SAIDA, { recursive: true, force: true });
fs.cpSync(path.join(RAIZ, 'web'), SAIDA, { recursive: true });
fs.mkdirSync(path.join(SAIDA, 'leaflet'));
for (const f of ['leaflet.js', 'leaflet.css'])
  fs.copyFileSync(path.join(RAIZ, 'node_modules/leaflet/dist', f), path.join(SAIDA, 'leaflet', f));

await build({
  entryPoints: [path.join(RAIZ, 'scripts/demo-estatica.ts')],
  outfile: path.join(SAIDA, 'fonte.js'),
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2022',
  charset: 'utf8',
  define: { FIXTURES: JSON.stringify(fixtures), INTERVALOS: JSON.stringify(intervalos) },
});

const pagina = path.join(SAIDA, 'index.html');
const html = fs
  .readFileSync(pagina, 'utf8')
  .replaceAll('/vendor/leaflet/', 'leaflet/')
  .replaceAll('/web/', '')
  .replace('<a href="/docs">API</a>', `<a href="${REPOSITORIO}">Código e API</a>`)
  .replace(/<noscript>.*?<\/noscript>/s, '<noscript>A demonstração precisa de JavaScript.</noscript>');
if (/(href|src)="\//.test(html)) throw new Error('Sobrou um caminho absoluto em index.html');
fs.writeFileSync(pagina, html);
// Espaço para a faixa que o portfólio põe no alto das demonstrações.
fs.appendFileSync(
  path.join(SAIDA, 'estilo.css'),
  '\nbody:has(.bt-demo) {\n  grid-template-rows: auto minmax(0, 1fr);\n}\n.bt-demo {\n  grid-column: 1 / -1;\n}\n@media (max-width: 800px) {\n  body:has(.bt-demo) {\n    grid-template-rows: none;\n  }\n}\n',
);
console.log(
  `Demo estática em ${SAIDA} (fonte.js: ${Math.round(fs.statSync(path.join(SAIDA, 'fonte.js')).size / 1024)} KB)`,
);
