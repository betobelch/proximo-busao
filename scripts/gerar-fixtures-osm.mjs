// Gera fixtures/demo/*.json no formato das respostas da Olho Vivo, com traçado e paradas do OpenStreetMap.
// Uso: npm run fixtures:osm [-- arquivo-overpass.json]
// Paradas: o código é o gtfs_id do OSM, que é o código da SPTrans. O código das linhas (cl) é fictício.
// Dados © colaboradores do OpenStreetMap, licença ODbL.
import fs from 'node:fs';
import path from 'node:path';

const LINHAS = [
  { relacao: 13243901, cl: 90001, lt: '875A', tl: 10, sl: 1, tp: 'AEROPORTO', ts: 'PERDIZES' },
  { relacao: 13243902, cl: 90002, lt: '875A', tl: 10, sl: 2, tp: 'AEROPORTO', ts: 'PERDIZES' },
  { relacao: 12693241, cl: 90003, lt: '875C', tl: 10, sl: 1, tp: 'TERMINAL LAPA', ts: 'METRÔ SANTA CRUZ' },
  { relacao: 12693240, cl: 90004, lt: '875C', tl: 10, sl: 2, tp: 'TERMINAL LAPA', ts: 'METRÔ SANTA CRUZ' },
];

const arquivo = process.argv[2];
const consulta = `[out:json][timeout:90];relation(id:${LINHAS.map((l) => l.relacao)});out geom;node(r);out tags;`;
const osm = arquivo
  ? JSON.parse(fs.readFileSync(arquivo, 'utf8'))
  : await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'user-agent': 'proximo-busao-fixtures/1.0' },
      body: new URLSearchParams({ data: consulta }),
    }).then((r) => {
      if (!r.ok) throw new Error(`Overpass respondeu ${r.status}`);
      return r.json();
    });

const igual = (a, b) => a.lat === b.lat && a.lon === b.lon;
const indice = (via, p) => via.findIndex((q) => igual(p, q));

/** Emenda as vias da relação na ordem de circulação, invertendo e cortando rotatórias quando preciso. */
function emendar(vias) {
  const saida = [];
  vias.forEach((via, i) => {
    const proxima = vias[i + 1];
    let g = via;
    const fechada = igual(via[0], via.at(-1));
    const fim = saida.at(-1);
    if (fechada && fim && proxima) {
      const de = indice(via, fim);
      const ate = [proxima[0], proxima.at(-1)].map((p) => indice(via, p)).find((k) => k >= 0) ?? -1;
      if (de >= 0 && ate >= 0)
        g = de <= ate ? via.slice(de, ate + 1) : [...via.slice(de, -1), ...via.slice(0, ate + 1)];
    } else if (
      fim ? igual(fim, via.at(-1)) : proxima && [proxima[0], proxima.at(-1)].some((p) => igual(p, via[0]))
    ) {
      g = [...via].reverse();
    }
    saida.push(...(fim && igual(fim, g[0]) ? g.slice(1) : g));
  });
  return saida;
}

const tags = new Map(osm.elements.filter((e) => e.type === 'node').map((e) => [e.id, e.tags]));
const destino = path.resolve(import.meta.dirname, '../fixtures/demo');
fs.mkdirSync(destino, { recursive: true });

for (const { relacao, ...l } of LINHAS) {
  const r = osm.elements.find((e) => e.type === 'relation' && e.id === relacao);
  const vias = r.members
    .filter((m) => m.type === 'way' && !m.role.startsWith('platform'))
    .map((m) => m.geometry);
  const vistos = new Set();
  const paradas = r.members
    .filter((m) => m.type === 'node' && m.role.startsWith('platform'))
    .flatMap((m) => {
      const t = tags.get(m.ref) ?? {};
      const cp = Number(t.gtfs_id);
      if (!Number.isInteger(cp) || cp <= 0 || vistos.has(cp)) return [];
      vistos.add(cp);
      const rua = [t['addr:street'], t['addr:housenumber']].filter(Boolean).join(', ');
      const np = t.name ?? rua;
      if (!np) return [];
      const ed = t.description ?? t.gtfs_stop_desc ?? rua;
      return [{ cp, np: np.toUpperCase(), ed: ed.toUpperCase(), py: m.lat, px: m.lon }];
    });
  const trajeto = emendar(vias).map((p) => [p.lat, p.lon]);
  const nome = `${l.lt}-${l.tl}-${l.sl}.json`;
  const linha = { cl: l.cl, lc: false, lt: l.lt, sl: l.sl, tl: l.tl, tp: l.tp, ts: l.ts };
  fs.writeFileSync(
    path.join(destino, nome),
    `{\n"origem": "OpenStreetMap, relação ${relacao}, ${osm.osm3s.timestamp_osm_base.slice(0, 10)} (ODbL)",\n` +
      `"linha": ${JSON.stringify(linha)},\n"paradas": [\n${paradas.map((p) => JSON.stringify(p)).join(',\n')}\n],\n` +
      `"trajeto": ${JSON.stringify(trajeto)}\n}\n`,
  );
  console.log(`${nome}: ${paradas.length} paradas, ${trajeto.length} pontos`);
}
