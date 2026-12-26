import type { ClienteSptrans, Parada, PrevisaoDaParada } from '../../clients/index.js';
import type { Cache, Lido } from '../../shared/cache.js';
import { NaoEncontrado } from '../../shared/erros.js';
import type { Ponto } from '../../shared/geo.js';
import type { Logger } from '../../shared/log.js';
import type { RepositorioParadas } from './repositorio.js';

const DIA = 86_400;

export type PrevisaoComParada = Omit<PrevisaoDaParada, 'parada'> & { parada: Parada };

export class ServicoParadas {
  constructor(
    private readonly cliente: ClienteSptrans,
    private readonly cache: Cache,
    private readonly repo: RepositorioParadas,
    private readonly log: Logger,
    private readonly intervaloMinimoS: number,
  ) {}

  buscar(termo: string): Promise<Lido<Parada[]>> {
    const t = termo.trim().toLowerCase().replace(/\s+/g, ' ');
    return this.cache.obter(`paradas:busca:${t}`, { ttlS: DIA, reservaS: 7 * DIA }, async () => {
      const lista = await this.cliente.buscarParadas(t);
      await this.repo
        .guardar(lista)
        .catch((err: unknown) => this.log.warn({ err }, 'não foi possível atualizar o catálogo'));
      return lista;
    });
  }

  proximas(centro: Ponto, raioM: number) {
    return this.repo.proximas(centro, raioM);
  }

  async previsao(id: number): Promise<Lido<PrevisaoComParada>> {
    const r = await this.cache.obter(
      `paradas:${id}:previsao`,
      { ttlS: this.intervaloMinimoS, reservaS: 120 },
      () => this.cliente.previsaoDaParada(id),
    );
    const parada = (await this.repo.obter(id)) ?? r.valor.parada;
    if (!parada) throw new NaoEncontrado(`Não há parada conhecida com o código ${id}.`);
    return { ...r, valor: { ...r.valor, parada } };
  }
}
