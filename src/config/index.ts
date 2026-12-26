import { z } from 'zod';

const booleano = z.enum(['true', 'false']).transform((v) => v === 'true');
const lista = z.string().transform((v) =>
  v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);
const inteiro = (min: number, max: number) => z.coerce.number().int().min(min).max(max);

/** Variáveis vazias (`X=`) valem como ausentes, para o .env.example poder listar todas. */
const Esquema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    MODO_DEMO: booleano.default(false),
    SPTRANS_TOKEN: z.string().optional(),
    SPTRANS_URL: z.url().default('https://api.olhovivo.sptrans.com.br/v2.1'),
    SPTRANS_TEMPO_LIMITE_MS: inteiro(500, 60_000).default(8000),
    INTERVALO_MINIMO_S: inteiro(1, 600).default(30),
    HOST: z.string().default('0.0.0.0'),
    PORTA: inteiro(1, 65_535).default(3400),
    LOG_NIVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    CORS_ORIGENS: lista.default(['*']),
    CONFIAR_NO_PROXY: booleano.default(false),
    LIMITE_REQUISICOES_POR_MINUTO: inteiro(1, 100_000).default(120),
    LIMITE_CONEXOES_AO_VIVO: inteiro(1, 100_000).default(500),
    LIMITE_CONEXOES_AO_VIVO_POR_IP: inteiro(1, 100_000).default(10),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    REDIS_URL: z.url({ protocol: /^rediss?$/ }),
    LINHAS_MONITORADAS: lista.default([]),
    COLETA_INTERVALO_S: inteiro(1, 3600).default(60),
    RETENCAO_POSICOES_DIAS: inteiro(1, 365).default(7),
    ALERTAS_INTERVALO_S: inteiro(1, 600).default(30),
    TELEGRAM_BOT_TOKEN: z.string().optional(),
    WEBHOOK_PERMITIR_REDE_LOCAL: booleano.default(false),
  })
  .superRefine((c, ctx) => {
    if (!c.MODO_DEMO && !c.SPTRANS_TOKEN)
      ctx.addIssue({
        code: 'custom',
        path: ['SPTRANS_TOKEN'],
        message: 'obrigatório com MODO_DEMO=false. Para rodar sem token, use MODO_DEMO=true',
      });
    if (!c.MODO_DEMO && c.INTERVALO_MINIMO_S < 15 && c.NODE_ENV !== 'test')
      ctx.addIssue({
        code: 'custom',
        path: ['INTERVALO_MINIMO_S'],
        message: 'precisa ser de pelo menos 15 segundos com a API real',
      });
    if (c.NODE_ENV === 'production' && c.WEBHOOK_PERMITIR_REDE_LOCAL)
      ctx.addIssue({
        code: 'custom',
        path: ['WEBHOOK_PERMITIR_REDE_LOCAL'],
        message: 'não pode ser true em produção',
      });
  });

export type Config = z.infer<typeof Esquema>;

export class ErroDeConfiguracao extends Error {
  override name = 'ErroDeConfiguracao';
}

export function lerConfig(env: Record<string, string | undefined> = process.env): Config {
  const preenchidas = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v !== ''));
  const r = Esquema.safeParse(preenchidas);
  if (r.success) return r.data;
  // Só nome e motivo: o valor recebido pode ser um segredo.
  const linhas = r.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
  throw new ErroDeConfiguracao(
    `Configuração inválida:\n${linhas.join('\n')}\nVeja .env.example para a lista completa.`,
  );
}

/** Para os pontos de entrada: mostra o problema sem stack trace e encerra. */
export function lerConfigOuSair(): Config {
  try {
    return lerConfig();
  } catch (e) {
    if (!(e instanceof ErroDeConfiguracao)) throw e;
    console.error(e.message);
    process.exit(1);
  }
}
