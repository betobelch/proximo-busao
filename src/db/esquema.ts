import { sql } from 'drizzle-orm';
import {
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import type { Aviso } from '../modules/alertas/dominio.js';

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

export const alertas = pgTable(
  'alertas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    linhaId: integer('linha_id').notNull(),
    paradaId: integer('parada_id').notNull(),
    minutos: smallint('minutos').notNull(),
    /** 0 = domingo … 6 = sábado. */
    dias: smallint('dias').array().notNull(),
    horaInicio: text('hora_inicio').notNull(),
    horaFim: text('hora_fim').notNull(),
    canal: text('canal').notNull().$type<'telegram' | 'webhook'>(),
    /** URL do webhook ou ID da conversa. Nulo enquanto o Telegram não é vinculado. */
    destino: text('destino'),
    /** Assina os webhooks (HMAC). */
    segredo: text('segredo'),
    codigoVinculo: text('codigo_vinculo').unique(),
    /** SHA-256 da chave que gerencia o alerta. A chave em si não é guardada. */
    chaveHash: text('chave_hash').notNull(),
    ativo: boolean('ativo').notNull(),
    criadoEm: timestamp('criado_em', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('alertas_ativos')
      .on(t.paradaId)
      .where(sql`ativo`),
    index('alertas_destino').on(t.destino),
  ],
);

export const disparos = pgTable(
  'disparos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    alertaId: uuid('alerta_id')
      .notNull()
      .references(() => alertas.id, { onDelete: 'cascade' }),
    /** Dia em que a janela começou. Com `alerta_id`, garante um aviso por janela. */
    janela: date('janela', { mode: 'string' }).notNull(),
    aviso: jsonb('aviso').notNull().$type<Aviso>(),
    estado: text('estado').notNull().default('pendente').$type<'pendente' | 'enviado' | 'falhou'>(),
    criadoEm: timestamp('criado_em', { withTimezone: true }).notNull().defaultNow(),
    enviadoEm: timestamp('enviado_em', { withTimezone: true }),
  },
  (t) => [
    unique('disparos_uma_vez_por_janela').on(t.alertaId, t.janela),
    index('disparos_pendentes')
      .on(t.criadoEm)
      .where(sql`estado = 'pendente'`),
  ],
);
