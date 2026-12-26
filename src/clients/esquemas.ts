import { z } from 'zod';

/** Respostas da Olho Vivo v2.1 como elas chegam. Só este arquivo e `conversao.ts` conhecem os nomes curtos. */

const Coordenada = { py: z.number().min(-90).max(90), px: z.number().min(-180).max(180) };
// A documentação declara o prefixo como inteiro, mas alguns exemplos trazem texto.
const Prefixo = z.union([z.string(), z.number()]).transform(String);
const Hora = z.string().regex(/^\d{1,2}:\d{2}/);

export const LinhaBruta = z.object({
  cl: z.number().int(),
  lc: z.boolean(),
  lt: z.string(),
  sl: z.union([z.literal(1), z.literal(2)]),
  tl: z.number().int(),
  tp: z.string(),
  ts: z.string(),
});

export const ParadaBruta = z.object({
  cp: z.number().int(),
  np: z.string().nullish(),
  ed: z.string().nullish(),
  ...Coordenada,
});

export const VeiculoBruto = z.object({ p: Prefixo, a: z.boolean(), ta: z.string(), ...Coordenada });

export const PosicaoLinhaBruta = z.object({ hr: Hora, vs: z.array(VeiculoBruto).nullish() });

const LinhaEmCirculacaoBruta = z.object({
  c: z.string(),
  cl: z.number().int(),
  sl: z.union([z.literal(1), z.literal(2)]),
  lt0: z.string(),
  lt1: z.string(),
  qv: z.number().int(),
});

export const PosicaoGeralBruta = z.object({ hr: Hora, l: z.array(LinhaEmCirculacaoBruta).nullish() });

export const PrevisaoParadaBruta = z.object({
  hr: Hora,
  // Nulo quando não há ônibus previsto para a parada.
  p: z
    .object({
      cp: z.number().int(),
      np: z.string().nullish(),
      ...Coordenada,
      l: z.array(LinhaEmCirculacaoBruta.extend({ vs: z.array(VeiculoBruto.extend({ t: Hora })) })),
    })
    .nullish(),
});

export const LinhasBrutas = z.array(LinhaBruta);
export const ParadasBrutas = z.array(ParadaBruta);

export type LinhaBruta = z.infer<typeof LinhaBruta>;
export type ParadaBruta = z.infer<typeof ParadaBruta>;
export type PosicaoLinhaBruta = z.input<typeof PosicaoLinhaBruta>;
export type PosicaoGeralBruta = z.input<typeof PosicaoGeralBruta>;
export type PrevisaoParadaBruta = z.input<typeof PrevisaoParadaBruta>;
