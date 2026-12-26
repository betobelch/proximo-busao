import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  ErroHttp,
  LimiteExcedido,
  NaoEncontrado,
  RequisicaoInvalida,
  ServicoIndisponivel,
} from '../../shared/erros.js';
import type { Logger } from '../../shared/log.js';
import type { ServicoLinhas } from '../linhas/servico.js';
import type { ServicoParadas } from '../paradas/servico.js';
import { escolherOnibus, janelaAberta, textoDoAviso, type Janela } from './dominio.js';
import type { Alerta, RepositorioAlertas } from './repositorio.js';
import type { Telegram } from './telegram.js';
import { EnvioRecusado, type EnviadorWebhook } from './webhook.js';

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const segredoNovo = (bytes = 32) => randomBytes(bytes).toString('base64url');

const MAXIMO_POR_SITE = 50;
const MAXIMO_POR_CONVERSA = 20;

export interface PedidoDeAlerta extends Janela {
  linhaId: number;
  paradaId: number;
  minutos: number;
  canal: { tipo: 'telegram' } | { tipo: 'webhook'; url: string };
}

export class ServicoAlertas {
  constructor(
    private readonly repo: RepositorioAlertas,
    private readonly linhas: ServicoLinhas,
    private readonly paradas: ServicoParadas,
    private readonly webhook: EnviadorWebhook,
    private readonly telegram: Telegram | null,
    private readonly log: Logger,
  ) {}

  /** A chave e o segredo só aparecem nesta resposta. */
  async criar({ canal, ...p }: PedidoDeAlerta) {
    const atendidas = await this.linhas.paradas(p.linhaId);
    if (!atendidas.valor.some((x) => x.id === p.paradaId))
      throw new RequisicaoInvalida(`A linha ${p.linhaId} não atende a parada ${p.paradaId}.`);

    const chave = segredoNovo();
    const comum = { ...p, dias: [...new Set(p.dias)].sort(), chaveHash: hash(chave), canal: canal.tipo };
    if (canal.tipo === 'webhook') {
      const url = this.webhook.validarUrl(canal.url);
      if ((await this.repo.contarPorOrigemDoWebhook(url.origin)) >= MAXIMO_POR_SITE)
        throw new LimiteExcedido(`Limite de ${MAXIMO_POR_SITE} alertas para ${url.host} atingido.`, 3600);
      const segredo = segredoNovo();
      const alerta = await this.repo.criar({ ...comum, destino: url.href, segredo, ativo: true });
      return { alerta, chave, segredo, vincularEm: null };
    }
    if (!this.telegram)
      throw new ServicoIndisponivel('O canal Telegram não está configurado neste servidor.');
    // Quem cria não informa a conversa: ela só é ligada quando o dono abre o link e inicia o bot.
    const codigoVinculo = segredoNovo(16);
    const vincularEm = await this.telegram.linkDeVinculo(codigoVinculo).catch((e: unknown) => {
      throw new ErroHttp(502, 'telegram', 'Falha no Telegram', 'O Telegram não respondeu.', { causa: e });
    });
    const alerta = await this.repo.criar({ ...comum, codigoVinculo, ativo: false });
    return { alerta, chave, segredo: null, vincularEm };
  }

  /** Alerta inexistente e chave errada dão a mesma resposta, para não confirmar que o ID existe. */
  async obter(id: string, chave: string): Promise<Alerta> {
    const a = await this.repo.obter(id);
    if (!a || !timingSafeEqual(Buffer.from(hash(chave)), Buffer.from(a.chaveHash)))
      throw new NaoEncontrado('Não há alerta com este ID e esta chave.');
    return a;
  }

  async apagar(id: string, chave: string) {
    await this.repo.apagar((await this.obter(id, chave)).id);
  }

  /**
   * Confere os alertas com janela aberta e reserva os avisos. Devolve os disparos a enviar,
   * incluindo os que ficaram pendentes se o processo caiu entre reservar e enfileirar.
   */
  async avaliar(agora = new Date()): Promise<string[]> {
    await this.repo.limpar(agora);
    const abertos = (await this.repo.ativos()).flatMap((alerta) => {
      const janela = janelaAberta(alerta, agora);
      return janela ? [{ alerta, janela }] : [];
    });
    const feitos = await this.repo.jaDisparados(abertos.map((a) => a.janela));
    const faltam = abertos.filter((a) => !feitos.has(`${a.alerta.id} ${a.janela}`));
    // Uma consulta por parada, para todos os alertas dela.
    for (const [paradaId, grupo] of Map.groupBy(faltam, (a) => a.alerta.paradaId)) {
      try {
        const r = await this.paradas.previsao(paradaId);
        // Previsão velha faria o aviso chegar na hora errada: melhor esperar a próxima rodada.
        if (r.desatualizado) continue;
        for (const { alerta, janela } of grupo) {
          const o = escolherOnibus(r.valor, alerta.linhaId, alerta.minutos);
          if (!o) continue;
          await this.repo.reservar(alerta.id, janela, {
            linha: { id: o.linha.id, letreiro: o.linha.letreiro, destino: o.linha.destino },
            parada: { id: paradaId, nome: r.valor.parada.nome },
            prefixo: o.chegada.prefixo,
            minutos: o.chegada.minutos,
            chegadaPrevista: o.chegada.chegadaPrevista,
          });
        }
      } catch (err) {
        this.log.warn({ err, paradaId }, 'não foi possível avaliar os alertas da parada');
      }
    }
    return this.repo.pendentes();
  }

  /** Envia um aviso reservado. Lança erro quando vale a pena tentar de novo. */
  async enviar(disparoId: string, ultimaTentativa: boolean): Promise<'enviado' | 'falhou' | 'ignorado'> {
    const d = await this.repo.disparo(disparoId);
    if (!d || d.disparo.estado !== 'pendente' || !d.alerta.destino) return 'ignorado';
    const { alerta, disparo } = d;
    try {
      if (alerta.canal === 'webhook')
        await this.webhook.enviar(alerta.destino!, alerta.segredo!, disparo.id, disparo.aviso);
      else if (this.telegram) await this.telegram.enviar(alerta.destino!, textoDoAviso(disparo.aviso));
      else throw new EnvioRecusado('O canal Telegram não está configurado.');
    } catch (e) {
      const recusado = e instanceof EnvioRecusado;
      if (recusado || ultimaTentativa) await this.repo.concluir(disparo.id, 'falhou');
      if (!recusado) throw e;
      this.log.warn({ alertaId: alerta.id, motivo: e.message }, 'aviso recusado pelo destino');
      // No Telegram, a recusa quer dizer que a pessoa bloqueou o bot ou apagou a conversa.
      if (alerta.canal === 'telegram' && this.telegram) await this.repo.desativar(alerta.id);
      return 'falhou';
    }
    await this.repo.concluir(disparo.id, 'enviado');
    return 'enviado';
  }

  /** Mensagens recebidas pelo bot: /start CÓDIGO liga um alerta; /parar apaga todos os da conversa. */
  async responderMensagem(conversa: string, texto: string): Promise<string> {
    const [comando, codigo] = texto.trim().split(/\s+/, 2);
    if (comando === '/parar') {
      const n = await this.repo.apagarPorDestino(conversa);
      return n ? `Pronto: ${n} alerta(s) apagado(s).` : 'Você não tem alertas nesta conversa.';
    }
    if (comando === '/start' && codigo) {
      if ((await this.repo.contarPorDestino(conversa)) >= MAXIMO_POR_CONVERSA)
        return `Você já tem ${MAXIMO_POR_CONVERSA} alertas. Envie /parar para apagar todos.`;
      const a = await this.repo.vincular(codigo, conversa);
      return a
        ? `Alerta ativado: aviso quando o ônibus estiver a ${a.minutos} min, das ${a.horaInicio} às ${a.horaFim}. Envie /parar para apagar seus alertas.`
        : 'Este link já foi usado ou venceu. Crie o alerta de novo.';
    }
    return 'Abra o link recebido ao criar um alerta para ativá-lo aqui. Envie /parar para apagar seus alertas.';
  }
}
