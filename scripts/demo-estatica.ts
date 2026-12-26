// Substitui web/fonte.js na demo estática: a "API" roda no navegador, sobre o simulador do modo demo.
// O cliente, a validação e a conversão são os mesmos do servidor.
import { ClienteOlhoVivo } from '../src/clients/olho-vivo.js';
import { Simulador } from '../src/clients/simulador.js';

declare const FIXTURES: unknown[];
declare const INTERVALOS: Record<string, unknown>;

const cliente = new ClienteOlhoVivo(new Simulador(FIXTURES));
const meta = () => ({ atualizadoEm: new Date().toISOString(), desatualizado: false, simulado: true });

export async function api(caminho: string): Promise<unknown> {
  const url = new URL(caminho, 'http://demo');
  const [, recurso, id, parte] = url.pathname.split('/');
  if (recurso === 'saude') return { modo: 'demo' };
  if (recurso === 'linhas' && !id)
    return { dados: await cliente.buscarLinhas(url.searchParams.get('busca') ?? ''), meta: meta() };
  if (recurso === 'paradas') return { dados: await cliente.previsaoDaParada(Number(id)), meta: meta() };
  if (parte === 'paradas') return { dados: await cliente.paradasDaLinha(Number(id)), meta: meta() };
  if (parte === 'intervalos')
    return { dados: INTERVALOS[`${id} ${url.searchParams.get('tipoDia') ?? 'todos'}`], meta: meta() };
  const todas = await cliente.linhasEmCirculacao();
  const linha = todas.find((l) => l.id === Number(id));
  if (!linha) throw new Error('Esta linha não existe na demonstração.');
  return { dados: { ...linha, sentidos: todas.filter((l) => l.letreiro === linha.letreiro) }, meta: meta() };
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
