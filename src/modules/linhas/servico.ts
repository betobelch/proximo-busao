import type { ClienteSptrans, Linha, Parada, VeiculosDaLinha } from '../../clients/index.js';
import type { Cache, Lido, Validade } from '../../shared/cache.js';
import { NaoEncontrado } from '../../shared/erros.js';
import type { Logger } from '../../shared/log.js';
import type { RepositorioParadas } from '../paradas/repositorio.js';
import type { RepositorioLinhas } from './repositorio.js';

const DIA = 86_400;
const CADASTRO: Validade = { ttlS: DIA, reservaS: 7 * DIA };
const normalizar = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ');

export class ServicoLinhas {
  private readonly aoVivo: Validade;

  constructor(
    private readonly cliente: ClienteSptrans,
    private readonly cache: Cache,
    private readonly linhas: RepositorioLinhas,
    private readonly paradasRepo: RepositorioParadas,
    private readonly log: Logger,
    intervaloMinimoS: number,
  ) {
    this.aoVivo = { ttlS: intervaloMinimoS, reservaS: 300 };
  }

  buscar(termo: string): Promise<Lido<Linha[]>> {
    const t = normalizar(termo);
    return this.cache.obter(`linhas:busca:${t}`, CADASTRO, async () => {
      const lista = await this.cliente.buscarLinhas(t);
      await this.catalogar(() => this.linhas.guardar(lista));
      return lista;
    });
  }

  /**
   * A Olho Vivo não tem consulta de linha por código. A ordem é: o catálogo local, que guarda
   * toda linha já vista, e depois a lista das linhas em circulação agora.
   */
  async obter(id: number): Promise<Linha> {
    const conhecida = await this.linhas.obter(id);
    if (conhecida) return conhecida;
    const { valor } = await this.cache.obter('linhas:circulando', { ttlS: 600, reservaS: DIA }, () =>
      this.cliente.linhasEmCirculacao(),
    );
    const l = valor.find((x) => x.id === id);
    if (!l) throw new NaoEncontrado(`Não há linha com o código ${id}. Encontre o código em /linhas?busca=.`);
    // A busca pelo letreiro traz o cadastro completo e já o guarda no catálogo.
    const completa = (await this.buscar(l.letreiro)).valor.find((x) => x.id === id);
    return completa ?? l;
  }

  async detalhar(id: number) {
    const linha = await this.obter(id);
    const r = await this.buscar(linha.letreiro);
    const sentidos = r.valor
      .filter((l) => l.letreiro === linha.letreiro)
      .sort((a, b) => a.sentido - b.sentido)
      .map(({ id, sentido, origem, destino }) => ({ id, sentido, origem, destino }));
    return { ...r, valor: { ...linha, sentidos } };
  }

  async paradas(id: number): Promise<Lido<Parada[]>> {
    await this.obter(id);
    return this.cache.obter(`linhas:${id}:paradas`, CADASTRO, async () => {
      const lista = await this.cliente.paradasDaLinha(id);
      await this.catalogar(() => this.paradasRepo.guardar(lista));
      return lista;
    });
  }

  async veiculos(id: number): Promise<Lido<VeiculosDaLinha>> {
    await this.obter(id);
    return this.cache.obter(`linhas:${id}:veiculos`, this.aoVivo, () => this.cliente.veiculosDaLinha(id));
  }

  /** O catálogo é um ganho, não um requisito: se o banco falhar, a resposta sai do mesmo jeito. */
  private async catalogar(fn: () => Promise<void>) {
    await fn().catch((err: unknown) => this.log.warn({ err }, 'não foi possível atualizar o catálogo'));
  }
}
