import { eq, sql } from 'drizzle-orm';
import type { Linha } from '../../clients/index.js';
import type { Banco } from '../../db/index.js';
import { linhas } from '../../db/esquema.js';

export class RepositorioLinhas {
  constructor(private readonly db: Banco) {}

  async obter(id: number): Promise<Linha | null> {
    const [l] = await this.db.select().from(linhas).where(eq(linhas.id, id));
    if (!l) return null;
    const { vistaEm: _, ...linha } = l;
    return linha;
  }

  async guardar(lista: Linha[]): Promise<void> {
    if (lista.length === 0) return;
    await this.db
      .insert(linhas)
      .values([...new Map(lista.map((l) => [l.id, l])).values()])
      .onConflictDoUpdate({
        target: linhas.id,
        set: {
          letreiro: sql`excluded.letreiro`,
          sentido: sql`excluded.sentido`,
          origem: sql`excluded.origem`,
          destino: sql`excluded.destino`,
          circular: sql`excluded.circular`,
          vistaEm: sql`now()`,
        },
      });
  }
}
