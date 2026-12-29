// Substitui web/fonte.js na demo estática: a "API" roda no navegador, sobre o simulador do modo demo.
// O cliente, a validação e a conversão são os mesmos do servidor. O índice das linhas vem junto;
// paradas e traçado são baixados quando alguém abre a linha.
import type { LinhaBruta } from '../src/clients/esquemas.js';
import { ClienteOlhoVivo } from '../src/clients/olho-vivo.js';
import { filtrarLinhas, Simulador } from '../src/clients/simulador.js';
import {
  calcularIntervalos,
  escolherReferencias,
  resumir,
  somarPorHora,
  type Somas,
} from '../src/modules/historico/dominio.js';
import { criarDiaSimulado } from '../src/modules/historico/simular.js';
import { horaLocal, somarDias } from '../src/shared/tempo.js';

declare const LINHAS: LinhaBruta[];
const DIAS = 7;

interface Arquivo {
  fixture: unknown;
  /** Código da parada → outras linhas que param nela. */
  tambem: Record<string, number[]>;
}
const arquivos = new Map<number, Promise<Arquivo>>();

function baixar(codigo: number): Promise<Arquivo> {
  let a = arquivos.get(codigo);
  if (!a) {
    a = fetch(new URL(`linhas/${codigo}.json`, import.meta.url)).then(async (r) => {
      if (!r.ok) throw new Error('Não foi possível carregar a linha. Tente de novo.');
      const arquivo = (await r.json()) as Arquivo;
      simulador.adicionar(arquivo.fixture);
      return arquivo;
    });
    // Uma falha de rede não pode ficar guardada.
    a.catch(() => arquivos.delete(codigo));
    arquivos.set(codigo, a);
  }
  return a.catch((e: unknown) => {
    throw e instanceof TypeError
      ? new Error('Sem conexão. Confira sua internet e tente de novo.')
      : (e as Error);
  });
}

const simulador = new Simulador([]);
const cliente = new ClienteOlhoVivo({
  estado: () => simulador.estado(),
  async get(caminho, params = {}) {
    if (caminho === '/Linha/Buscar') return filtrarLinhas(LINHAS, String(params.termosBusca));
    if (params.codigoLinha) await baixar(Number(params.codigoLinha));
    return simulador.get(caminho, params);
  },
});
const meta = () => ({ atualizadoEm: new Date().toISOString(), desatualizado: false, simulado: true });

async function detalhar(id: number) {
  const bruta = LINHAS.find((l) => l.cl === id);
  if (!bruta) throw new Error('Esta linha não existe na demonstração.');
  const sentidos = await cliente.buscarLinhas(`${bruta.lt}-${bruta.tl}`);
  return { ...sentidos.find((l) => l.id === id), sentidos };
}

/** A parada mostra todas as linhas que passam por ela, então as vizinhas também são baixadas. */
async function preverParada(id: number) {
  const abertas = await Promise.all(arquivos.values());
  await Promise.all([...new Set(abertas.flatMap((a) => a.tambem[id] ?? []))].map(baixar));
  return cliente.previsaoDaParada(id);
}

const diaDaSemana = (data: string) => new Date(`${data}T00:00:00Z`).getUTCDay();
const TIPOS: Record<string, (d: string) => boolean> = {
  todos: () => true,
  util: (d) => diaDaSemana(d) % 6 !== 0,
  sabado: (d) => diaDaSemana(d) === 6,
  domingo: (d) => diaDaSemana(d) === 0,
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

type Faixas = ReturnType<typeof somarPorHora>;
const historicos = new Map<number, Promise<Faixas>>();

/** Os últimos dias simulados, com o mesmo cálculo que o worker de histórico grava no banco. */
async function simularHistorico(id: number): Promise<Faixas> {
  const simularDia = criarDiaSimulado([(await baixar(id)).fixture]);
  const referencias = escolherReferencias(await cliente.paradasDaLinha(id));
  const hoje = horaLocal(new Date()).data;
  const faixas: Faixas = [];
  for (let d = DIAS; d >= 1; d--) {
    const { posicoes, inicio } = await simularDia(id, somarDias(hoje, -d));
    faixas.push(...somarPorHora(calcularIntervalos(posicoes, referencias).filter((i) => i.em >= inicio)));
  }
  return faixas;
}

async function intervalos(id: number, tipoDia: string) {
  let historico = historicos.get(id);
  if (!historico) {
    historico = simularHistorico(id);
    historico.catch(() => historicos.delete(id));
    historicos.set(id, historico);
  }
  const doTipo = (await historico).filter((f) => TIPOS[tipoDia]!(f.data));
  const total = resumir(somar(doTipo));
  return {
    tipoDia,
    diasComDados: new Set(doTipo.map((f) => f.data)).size,
    geral: total.amostras ? { amostras: total.amostras, mediaMinutos: total.mediaMinutos } : null,
    faixas: [...Map.groupBy(doTipo, (f) => f.hora)]
      .sort(([a], [b]) => a - b)
      .map(([hora, lista]) => ({ hora, ...resumir(somar(lista)) })),
  };
}

export async function api(caminho: string): Promise<unknown> {
  const { pathname, searchParams } = new URL(caminho, 'http://demo');
  const [, recurso, id, parte] = pathname.split('/');
  if (recurso === 'saude') return { modo: 'demo' };
  if (recurso === 'linhas' && !id) {
    const todas = await cliente.buscarLinhas(searchParams.get('busca') ?? '');
    const porPagina = Number(searchParams.get('porPagina') ?? 20);
    return {
      dados: todas.slice(0, porPagina),
      meta: { ...meta(), paginacao: { pagina: 1, porPagina, total: todas.length } },
    };
  }
  if (recurso === 'paradas') return { dados: await preverParada(Number(id)), meta: meta() };
  if (parte === 'paradas') return { dados: await cliente.paradasDaLinha(Number(id)), meta: meta() };
  if (parte === 'intervalos')
    return { dados: await intervalos(Number(id), searchParams.get('tipoDia') ?? 'todos'), meta: meta() };
  return { dados: await detalhar(Number(id)), meta: meta() };
}

/** O pedaço do EventSource que a interface usa, com uma posição nova a cada 5 segundos. */
class AoVivo extends EventTarget {
  readyState = 1;
  private readonly relogio: number;

  constructor(private readonly linhaId: number) {
    super();
    this.relogio = window.setInterval(() => void this.emitir(), 5000);
    void this.emitir();
  }

  private async emitir() {
    const data = JSON.stringify({ dados: await cliente.veiculosDaLinha(this.linhaId), meta: meta() });
    if (this.readyState === 1) this.dispatchEvent(new MessageEvent('posicoes', { data }));
  }

  close() {
    this.readyState = 2;
    clearInterval(this.relogio);
  }
}

export const aoVivo = (linhaId: number) => new AoVivo(linhaId);
