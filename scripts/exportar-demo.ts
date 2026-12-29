// Gera .data/demo-estatica: a interface sem servidor, para hospedar como arquivos.
// Uso: npm run exportar:demo
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { lerFixtures } from '../src/clients/fixtures.js';

const RAIZ = path.resolve(import.meta.dirname, '..');
const SAIDA = path.join(RAIZ, '.data/demo-estatica');
const REPOSITORIO = 'https://github.com/betobelch/proximo-busao';

interface Fixture {
  linha: { cl: number; lt: string; tl: number };
  paradas: Array<{ cp: number }>;
}
const fixtures = lerFixtures() as Fixture[];
const linhas = new Set(fixtures.map(({ linha }) => `${linha.lt}-${linha.tl}`)).size;
const naParada = new Map<number, number[]>();
for (const { linha, paradas } of fixtures)
  for (const { cp } of paradas) naParada.set(cp, [...(naParada.get(cp) ?? []), linha.cl]);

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
  define: { LINHAS: JSON.stringify(fixtures.map((f) => f.linha)) },
});

fs.mkdirSync(path.join(SAIDA, 'linhas'));
for (const fixture of fixtures) {
  const { cl } = fixture.linha;
  const tambem = Object.fromEntries(
    fixture.paradas.flatMap(({ cp }) => {
      const outras = naParada.get(cp)!.filter((c) => c !== cl);
      return outras.length ? [[cp, outras]] : [];
    }),
  );
  fs.writeFileSync(path.join(SAIDA, 'linhas', `${cl}.json`), JSON.stringify({ fixture, tambem }));
}

const pagina = path.join(SAIDA, 'index.html');
const html = fs
  .readFileSync(pagina, 'utf8')
  .replaceAll('/vendor/leaflet/', 'leaflet/')
  .replaceAll('/web/', '')
  .replace('<a href="/docs">API</a>', `<a href="${REPOSITORIO}">Código e API</a>`)
  .replace('Demonstração: os ônibus', `Demonstração com ${linhas} linhas de São Paulo. Os ônibus`)
  .replace(/<noscript>.*?<\/noscript>/s, '<noscript>A demonstração precisa de JavaScript.</noscript>');
if (/(href|src)="\//.test(html)) throw new Error('Sobrou um caminho absoluto em index.html');
fs.writeFileSync(pagina, html);
// Espaço para a faixa que o portfólio põe no alto das demonstrações.
fs.appendFileSync(
  path.join(SAIDA, 'estilo.css'),
  '\nbody:has(.bt-demo) {\n  grid-template-rows: auto minmax(0, 1fr);\n}\n.bt-demo {\n  grid-column: 1 / -1;\n}\n@media (max-width: 800px) {\n  body:has(.bt-demo) {\n    grid-template-rows: none;\n  }\n}\n',
);
console.log(
  `Demo estática em ${SAIDA}, com ${linhas} linhas (fonte.js: ${Math.round(fs.statSync(path.join(SAIDA, 'fonte.js')).size / 1024)} KB)`,
);
