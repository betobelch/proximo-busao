// Gera fixtures/demo/*.json no formato das respostas da Olho Vivo, com traçado e paradas do OpenStreetMap.
// Uso: npm run fixtures:osm
// Entram todas as linhas da SPTrans que têm ida e volta mapeadas e passam nos critérios de `montar`.
// As respostas do Overpass ficam em .data/osm; apague a pasta para baixar dados novos.
// Paradas: o código é o gtfs_id do OSM, que é o código da SPTrans. O código das linhas (cl) é fictício.
// Dados © colaboradores do OpenStreetMap, licença ODbL.
import fs from 'node:fs';
import path from 'node:path';
import { PASTA_FIXTURES } from '../src/clients/fixtures.js';
import { posicionarParadas } from '../src/clients/simulador.js';
import { distanciaAoSegmento, distanciaM, type Ponto } from '../src/shared/geo.js';

interface No {
  lat: number;
  lon: number;
}
interface Elemento {
  type: 'node' | 'relation';
  id: number;
  tags?: Record<string, string>;
  members?: Array<{ type: string; ref: number; role: string; lat: number; lon: number; geometry?: No[] }>;
}
interface Resposta {
  osm3s: { timestamp_osm_base: string };
  elements: Elemento[];
}

const CACHE = path.resolve(import.meta.dirname, '../.data/osm');
const POR_LOTE = 90;
/** Vão entre duas vias, por falha no mapeamento, que ainda pode ser ligado em linha reta. */
const SALTO_MAXIMO_M = 600;
const PARADAS_MINIMAS = 8;
/** Parte das paradas da relação que precisa ter o código da SPTrans. */
const COM_CODIGO = 0.85;
/** Paradas que podem ficar de fora porque o traçado não passa por elas. */
const FORA_DO_TRACADO = 2;

async function overpass(nome: string, consulta: string): Promise<Resposta> {
  const arquivo = path.join(CACHE, nome);
  if (!fs.existsSync(arquivo)) {
    for (let tentativa = 1; ; tentativa++) {
      const r = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: { 'user-agent': 'proximo-busao-fixtures/1.0' },
        body: new URLSearchParams({ data: `[out:json][timeout:90];${consulta}` }),
      });
      const texto = await r.text();
      if (r.ok && !texto.includes('runtime error')) {
        fs.mkdirSync(CACHE, { recursive: true });
        fs.writeFileSync(arquivo, texto);
        break;
      }
      if (tentativa === 4) throw new Error(`Overpass respondeu ${r.status}`);
      await new Promise((ok) => setTimeout(ok, 15_000));
    }
  }
  return JSON.parse(fs.readFileSync(arquivo, 'utf8')) as Resposta;
}

const igual = (a: No, b: No) => a.lat === b.lat && a.lon === b.lon;
const indice = (via: No[], p: No) => via.findIndex((q) => igual(p, q));
const ponto = (n: No): Ponto => ({ latitude: n.lat, longitude: n.lon });

/** Emenda as vias da relação na ordem de circulação, invertendo e cortando rotatórias quando preciso. */
function emendar(vias: No[][]): { nos: No[]; maiorSalto: number } {
  const nos: No[] = [];
  let maiorSalto = 0;
  vias.forEach((via, i) => {
    const proxima = vias[i + 1];
    const fim = nos.at(-1);
    const [primeiro, ultimo] = [via[0]!, via.at(-1)!];
    const pontas = proxima ? [proxima[0]!, proxima.at(-1)!] : [];
    let g = via;
    if (igual(primeiro, ultimo) && fim && proxima) {
      const de = indice(via, fim);
      const ate = pontas.map((p) => indice(via, p)).find((k) => k >= 0) ?? -1;
      if (de >= 0 && ate >= 0)
        g = de <= ate ? via.slice(de, ate + 1) : [...via.slice(de, -1), ...via.slice(0, ate + 1)];
    } else if (fim ? igual(fim, ultimo) : pontas.some((p) => igual(p, primeiro))) {
      g = [...via].reverse();
    }
    if (fim) maiorSalto = Math.max(maiorSalto, distanciaM(ponto(fim), ponto(g[0]!)));
    nos.push(...(fim && igual(fim, g[0]!) ? g.slice(1) : g));
  });
  return { nos, maiorSalto };
}

/** Douglas-Peucker: tira os pontos que mudam o traçado em menos de `tolerancia` metros. */
function simplificar(pontos: Ponto[], tolerancia = 4): Ponto[] {
  const fica = new Set([0, pontos.length - 1]);
  const pilha: Array<[number, number]> = [[0, pontos.length - 1]];
  for (let par = pilha.pop(); par; par = pilha.pop()) {
    const [a, b] = par;
    let [pior, em] = [tolerancia, -1];
    for (let i = a + 1; i < b; i++) {
      const { metros } = distanciaAoSegmento(pontos[i]!, pontos[a]!, pontos[b]!);
      if (metros > pior) [pior, em] = [metros, i];
    }
    if (em < 0) continue;
    fica.add(em);
    pilha.push([a, em], [em, b]);
  }
  return pontos.filter((_, i) => fica.has(i));
}

const arredondar = (n: number) => Math.round(n * 1e5) / 1e5;

/** Paradas e traçado de um sentido, ou o motivo de ele ficar de fora. */
function montar(r: Elemento, tags: Map<number, Record<string, string>>) {
  const membros = r.members ?? [];
  const vias = membros.flatMap((m) =>
    m.type === 'way' && !m.role.startsWith('platform') && m.geometry ? [m.geometry] : [],
  );
  const plataformas = membros.filter((m) => m.type === 'node' && m.role.startsWith('platform'));
  const vistos = new Set<number>();
  const paradas = plataformas.flatMap((m) => {
    const t = tags.get(m.ref) ?? {};
    const cp = Number(t.gtfs_id);
    if (!Number.isInteger(cp) || cp <= 0 || vistos.has(cp)) return [];
    const rua = [t['addr:street'], t['addr:housenumber']].filter(Boolean).join(', ');
    const np = t.name ?? rua;
    if (!np) return [];
    vistos.add(cp);
    const ed = t.description ?? t.gtfs_stop_desc ?? rua;
    return [{ cp, np: np.toUpperCase(), ed: ed.toUpperCase(), py: arredondar(m.lat), px: arredondar(m.lon) }];
  });
  if (vias.length === 0) return 'sem traçado';
  if (paradas.length < PARADAS_MINIMAS) return 'poucas paradas';
  if (paradas.length / plataformas.length < COM_CODIGO) return 'paradas sem código';
  const { nos, maiorSalto } = emendar(vias);
  if (maiorSalto > SALTO_MAXIMO_M) return 'traçado interrompido';
  const trajeto = simplificar(nos.map(ponto)).map((p): [number, number] => [
    arredondar(p.latitude),
    arredondar(p.longitude),
  ]);
  const posicoes = posicionarParadas(paradas, trajeto);
  const noTracado = paradas.filter((_, i) => posicoes[i] !== null);
  if (paradas.length - noTracado.length > FORA_DO_TRACADO) return 'paradas fora do traçado ou de ordem';
  return { paradas: noTracado, trajeto };
}

// ---------- Seleção ----------

const catalogo = await overpass(
  'catalogo.json',
  'relation["type"="route"]["route"="bus"]["network"="SPTrans"](-24.02,-46.85,-23.35,-46.35);out tags;',
);
const pares = Object.values(
  Object.groupBy(
    catalogo.elements.filter(
      ({ tags: t }) => /^[0-9N][0-9A-Z]{3}-\d{2}$/.test(t?.ref ?? '') && t?.from && t.to,
    ),
    (e) => e.tags!.ref!,
  ),
).flatMap((l) => (l?.length === 2 ? [l.sort((a, b) => a.id - b.id)] : []));

const ids = pares.flat().map((e) => e.id);
const relacoes = new Map<number, Elemento>();
const tags = new Map<number, Record<string, string>>();
let baseDe = '';
for (let i = 0; i * POR_LOTE < ids.length; i++) {
  const lote = ids.slice(i * POR_LOTE, (i + 1) * POR_LOTE);
  const r = await overpass(`lote${i}.json`, `relation(id:${lote.join()});out geom;node(r);out tags;`);
  baseDe = r.osm3s.timestamp_osm_base.slice(0, 10);
  for (const e of r.elements)
    if (e.type === 'relation') relacoes.set(e.id, e);
    else tags.set(e.id, e.tags ?? {});
}

// Quem já tem código e sentido continua com eles: os links #linha=… não podem mudar de linha.
const conhecidos = new Map<number, { cl: number; sl: number }>();
for (const f of fs.readdirSync(PASTA_FIXTURES)) {
  const { origem, linha } = JSON.parse(fs.readFileSync(path.join(PASTA_FIXTURES, f), 'utf8')) as {
    origem: string;
    linha: { cl: number; sl: number };
  };
  const relacao = Number(/relação (\d+)/.exec(origem)?.[1]);
  if (relacao) conhecidos.set(relacao, linha);
}
let proximo = Math.max(90_000, ...[...conhecidos.values()].map((l) => l.cl)) + 1;

const fora: Record<string, number> = {};
let linhas = 0;
for (const par of pares.sort(([a], [b]) => a!.tags!.ref!.localeCompare(b!.tags!.ref!))) {
  const montados = par.map((e) => montar(relacoes.get(e.id) ?? e, tags));
  const motivo = montados.find((m) => typeof m === 'string');
  if (motivo) {
    fora[motivo] = (fora[motivo] ?? 0) + 1;
    continue;
  }
  linhas++;
  par.forEach((e, i) => {
    const { paradas, trajeto } = montados[i] as Exclude<(typeof montados)[number], string>;
    const { ref, from, to } = e.tags as { ref: string; from: string; to: string };
    const { cl, sl } = conhecidos.get(e.id) ?? { cl: proximo++, sl: i + 1 };
    const [de, para] = [from.trim().toUpperCase(), to.trim().toUpperCase()];
    const [tp, ts] = sl === 1 ? [de, para] : [para, de];
    const [lt, tl] = ref.split('-');
    fs.writeFileSync(
      path.join(PASTA_FIXTURES, `${ref}-${sl}.json`),
      `{\n"origem": "OpenStreetMap, relação ${e.id}, ${baseDe} (ODbL)",\n` +
        `"linha": ${JSON.stringify({ cl, lc: false, lt, sl, tl: Number(tl), tp, ts })},\n` +
        `"paradas": [\n${paradas.map((p) => JSON.stringify(p)).join(',\n')}\n],\n` +
        `"trajeto": ${JSON.stringify(trajeto)}\n}\n`,
    );
  });
}
console.log(`${linhas} linhas, com ida e volta, de ${pares.length} mapeadas. Ficaram de fora:`, fora);
