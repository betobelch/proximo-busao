import { and, count, eq, isNull, like, lt, sql } from 'drizzle-orm';
import type { Banco } from '../../db/index.js';
import { alertas, disparos } from '../../db/esquema.js';
import type { Aviso } from './dominio.js';

export type Alerta = typeof alertas.$inferSelect;
export type NovoAlerta = typeof alertas.$inferInsert;

export class RepositorioAlertas {
  constructor(private readonly db: Banco) {}

  async criar(a: NovoAlerta): Promise<Alerta> {
    const [criado] = await this.db.insert(alertas).values(a).returning();
    return criado!;
  }

  async obter(id: string): Promise<Alerta | null> {
    const [a] = await this.db.select().from(alertas).where(eq(alertas.id, id));
    return a ?? null;
  }

  async apagar(id: string) {
    await this.db.delete(alertas).where(eq(alertas.id, id));
  }

  ativos(): Promise<Alerta[]> {
    return this.db.select().from(alertas).where(eq(alertas.ativo, true));
  }

  async contarPorOrigemDoWebhook(origem: string): Promise<number> {
    const literal = origem.replace(/[\\%_]/g, '\\$&');
    const [r] = await this.db
      .select({ n: count() })
      .from(alertas)
      .where(like(alertas.destino, `${literal}/%`));
    return r!.n;
  }

  async contarPorDestino(destino: string): Promise<number> {
    const [r] = await this.db.select({ n: count() }).from(alertas).where(eq(alertas.destino, destino));
    return r!.n;
  }

  /** Liga um alerta à conversa que mostrou o código. O código só serve uma vez. */
  async vincular(codigo: string, destino: string): Promise<Alerta | null> {
    const [a] = await this.db
      .update(alertas)
      .set({ destino, ativo: true, codigoVinculo: null })
      .where(and(eq(alertas.codigoVinculo, codigo), isNull(alertas.destino)))
      .returning();
    return a ?? null;
  }

  async apagarPorDestino(destino: string): Promise<number> {
    const r = await this.db
      .delete(alertas)
      .where(and(eq(alertas.canal, 'telegram'), eq(alertas.destino, destino)));
    return r.rowCount ?? 0;
  }

  async desativar(id: string) {
    await this.db.update(alertas).set({ ativo: false }).where(eq(alertas.id, id));
  }

  /** Reserva o aviso da janela. A restrição única do banco decide: null se ele já existe. */
  async reservar(alertaId: string, janela: string, aviso: Aviso): Promise<string | null> {
    const [d] = await this.db
      .insert(disparos)
      .values({ alertaId, janela, aviso })
      .onConflictDoNothing()
      .returning({ id: disparos.id });
    return d?.id ?? null;
  }

  async jaDisparados(janelas: string[]): Promise<Set<string>> {
    if (janelas.length === 0) return new Set();
    const r = await this.db
      .select({ alertaId: disparos.alertaId, janela: disparos.janela })
      .from(disparos)
      .where(sql`${disparos.janela} in ${[...new Set(janelas)]}`);
    return new Set(r.map((d) => `${d.alertaId} ${d.janela}`));
  }

  async disparo(id: string) {
    const [d] = await this.db
      .select({ disparo: disparos, alerta: alertas })
      .from(disparos)
      .innerJoin(alertas, eq(alertas.id, disparos.alertaId))
      .where(eq(disparos.id, id));
    return d ?? null;
  }

  async pendentes(): Promise<string[]> {
    const r = await this.db.select({ id: disparos.id }).from(disparos).where(eq(disparos.estado, 'pendente'));
    return r.map((d) => d.id);
  }

  async concluir(id: string, estado: 'enviado' | 'falhou') {
    await this.db
      .update(disparos)
      .set({ estado, enviadoEm: estado === 'enviado' ? new Date() : null })
      .where(eq(disparos.id, id));
  }

  /** Descarta vínculos nunca concluídos, avisos velhos demais para enviar e o registro antigo. */
  async limpar(agora: Date) {
    const antes = (min: number) => new Date(agora.getTime() - min * 60_000);
    await this.db
      .delete(alertas)
      .where(and(isNull(alertas.destino), eq(alertas.ativo, false), lt(alertas.criadoEm, antes(24 * 60))));
    await this.db
      .update(disparos)
      .set({ estado: 'falhou' })
      .where(and(eq(disparos.estado, 'pendente'), lt(disparos.criadoEm, antes(15))));
    await this.db.delete(disparos).where(lt(disparos.criadoEm, antes(90 * 24 * 60)));
  }
}
