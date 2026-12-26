import { z } from 'zod';
import { EnvioRecusado } from './webhook.js';

const Resposta = z.object({
  ok: z.boolean(),
  result: z.unknown().optional(),
  error_code: z.number().optional(),
});
const Mensagens = z.array(
  z.object({
    update_id: z.number(),
    message: z
      .object({ text: z.string().optional(), chat: z.object({ id: z.number(), type: z.string() }) })
      .optional(),
  }),
);

export class Telegram {
  private nome: Promise<string> | null = null;

  constructor(
    private readonly token: string,
    private readonly base = 'https://api.telegram.org',
  ) {}

  /** O token vai na URL, então os erros daqui nunca a incluem. */
  private async chamar(metodo: string, corpo: object, limiteMs = 10_000, sinal?: AbortSignal) {
    const tempo = AbortSignal.timeout(limiteMs);
    let dados: z.infer<typeof Resposta>;
    try {
      const r = await fetch(`${this.base}/bot${this.token}/${metodo}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(corpo),
        signal: sinal ? AbortSignal.any([tempo, sinal]) : tempo,
      });
      dados = Resposta.parse(await r.json());
    } catch (e) {
      // A causa fica de fora: ela pode trazer a URL, que contém o token.
      // eslint-disable-next-line preserve-caught-error
      throw new Error(`O Telegram não respondeu a ${metodo} (${e instanceof Error ? e.name : 'erro'}).`);
    }
    if (dados.ok) return dados.result;
    // 400: conversa inexistente. 403: a pessoa bloqueou o bot.
    const definitivo = dados.error_code === 400 || dados.error_code === 403;
    throw new (definitivo ? EnvioRecusado : Error)(`O Telegram recusou ${metodo} (${dados.error_code}).`);
  }

  async linkDeVinculo(codigo: string): Promise<string> {
    this.nome ??= this.chamar('getMe', {})
      .then((r) => z.object({ username: z.string() }).parse(r).username)
      .catch((e: unknown) => {
        this.nome = null;
        throw e;
      });
    return `https://t.me/${await this.nome}?start=${codigo}`;
  }

  async enviar(conversa: string, texto: string): Promise<void> {
    await this.chamar('sendMessage', { chat_id: conversa, text: texto });
  }

  /** Espera até 25 s por mensagens novas (long polling). */
  async mensagens(aPartirDe: number, sinal: AbortSignal) {
    const corpo = { offset: aPartirDe, timeout: 25, allowed_updates: ['message'] };
    return Mensagens.parse(await this.chamar('getUpdates', corpo, 35_000, sinal));
  }
}
