import {
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

/** Catálogo: tudo o que a aplicação já viu. A Olho Vivo não busca linha por código nem parada por posição. */
export const linhas = pgTable('linhas', {
  id: integer('id').primaryKey(),
  letreiro: text('letreiro').notNull(),
  sentido: smallint('sentido').notNull().$type<1 | 2>(),
  origem: text('origem').notNull(),
  destino: text('destino').notNull(),
  circular: boolean('circular').notNull(),
  vistaEm: timestamp('vista_em', { withTimezone: true }).notNull().defaultNow(),
});

export const paradas = pgTable(
  'paradas',
  {
    id: integer('id').primaryKey(),
    nome: text('nome').notNull(),
    endereco: text('endereco'),
    latitude: doublePrecision('latitude').notNull(),
    longitude: doublePrecision('longitude').notNull(),
    vistaEm: timestamp('vista_em', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('paradas_posicao').on(t.latitude, t.longitude)],
);

/** Dados brutos do histórico. Apagados depois de RETENCAO_POSICOES_DIAS. */
export const posicoes = pgTable(
  'posicoes',
  {
    linhaId: integer('linha_id').notNull(),
    prefixo: text('prefixo').notNull(),
    capturadaEm: timestamp('capturada_em', { withTimezone: true }).notNull(),
    latitude: doublePrecision('latitude').notNull(),
    longitude: doublePrecision('longitude').notNull(),
  },
  (t) => [
    // A mesma posição pode vir em duas coletas seguidas; a chave descarta a repetida.
    primaryKey({ columns: [t.linhaId, t.capturadaEm, t.prefixo] }),
    index('posicoes_capturada_em').on(t.capturadaEm),
  ],
);

/**
 * Resumo permanente por linha (que já inclui o sentido), dia e hora. Guarda somas, e não médias,
 * para que dias diferentes possam ser combinados sem perda.
 */
export const intervalosHora = pgTable(
  'intervalos_hora',
  {
    linhaId: integer('linha_id').notNull(),
    data: date('data', { mode: 'string' }).notNull(),
    hora: smallint('hora').notNull(),
    amostras: integer('amostras').notNull(),
    somaMinutos: doublePrecision('soma_minutos').notNull(),
    somaQuadrados: doublePrecision('soma_quadrados').notNull(),
  },
  (t) => [primaryKey({ columns: [t.linhaId, t.data, t.hora] })],
);
