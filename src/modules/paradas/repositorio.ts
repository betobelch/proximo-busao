import { and, between, eq, sql } from 'drizzle-orm';
import type { Parada } from '../../clients/index.js';
import type { Banco } from '../../db/index.js';
import { paradas } from '../../db/esquema.js';
import { distanciaM, type Ponto } from '../../shared/geo.js';

const colunas = {
  id: paradas.id,
  nome: paradas.nome,
  endereco: paradas.endereco,
  latitude: paradas.latitude,
  longitude: paradas.longitude,
};

export class RepositorioParadas {
  constructor(private readonly db: Banco) {}

  async obter(id: number): Promise<Parada | null> {
    const [p] = await this.db.select(colunas).from(paradas).where(eq(paradas.id, id));
    return p ?? null;
  }

  async guardar(lista: Parada[]): Promise<void> {
    const unicas = [...new Map(lista.map((p) => [p.id, p])).values()];
    // Em lotes: o PostgreSQL aceita no máximo 65.535 parâmetros por comando.
    for (let i = 0; i < unicas.length; i += 1000)
      await this.db
        .insert(paradas)
        .values(unicas.slice(i, i + 1000))
        .onConflictDoUpdate({
          target: paradas.id,
          set: {
            nome: sql`excluded.nome`,
            endereco: sql`excluded.endereco`,
            latitude: sql`excluded.latitude`,
            longitude: sql`excluded.longitude`,
            vistaEm: sql`now()`,
          },
        });
  }

  /** Recorta um quadrado pelo índice e só então mede a distância real. */
  async proximas(centro: Ponto, raioM: number): Promise<Array<Parada & { distanciaM: number }>> {
    const dLat = raioM / 111_195;
    const dLng = dLat / Math.max(0.01, Math.cos((centro.latitude * Math.PI) / 180));
    const candidatas = await this.db
      .select(colunas)
      .from(paradas)
      .where(
        and(
          between(paradas.latitude, centro.latitude - dLat, centro.latitude + dLat),
          between(paradas.longitude, centro.longitude - dLng, centro.longitude + dLng),
        ),
      );
    return candidatas
      .map((p) => ({ ...p, distanciaM: Math.round(distanciaM(centro, p)) }))
      .filter((p) => p.distanciaM <= raioM)
      .sort((a, b) => a.distanciaM - b.distanciaM);
  }
}
