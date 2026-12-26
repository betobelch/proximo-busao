import {
  boolean,
  doublePrecision,
  index,
  integer,
  pgTable,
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
