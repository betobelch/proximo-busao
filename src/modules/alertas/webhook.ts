import { createHmac } from 'node:crypto';
import { lookup } from 'node:dns';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { Agent, fetch } from 'undici';
import { RequisicaoInvalida } from '../../shared/erros.js';
import type { Aviso } from './dominio.js';

/** O destino recusou de um jeito que repetir não resolve. */
export class EnvioRecusado extends Error {
  override name = 'EnvioRecusado';
}

const proibidos = new BlockList();
for (const [rede, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const)
  proibidos.addSubnet(rede, bits, 'ipv4');
// IPv6: só o espaço global (2000::/3) é aceito, menos os blocos que embutem um IPv4 ou são de documentação.
for (const [rede, bits] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
] as const)
  proibidos.addSubnet(rede, bits, 'ipv6');
const globais = new BlockList();
globais.addSubnet('2000::', 3, 'ipv6');

export function ipPublico(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return !proibidos.check(ip, 'ipv4');
  return v === 6 && globais.check(ip, 'ipv6') && !proibidos.check(ip, 'ipv6');
}

/** Confere o IP no momento da conexão: um domínio pode mudar de IP depois do cadastro. */
const resolverSoPublicos: LookupFunction = (host, opcoes, cb) => {
  lookup(host, { ...opcoes, all: true }, (err, enderecos) => {
    if (err) return cb(err, '', 0);
    if (enderecos.length === 0 || !enderecos.every((e) => ipPublico(e.address)))
      return cb(new EnvioRecusado('O domínio aponta para uma rede interna.'), '', 0);
    if (opcoes.all) (cb as unknown as (e: null, a: typeof enderecos) => void)(null, enderecos);
    else cb(null, enderecos[0]!.address, enderecos[0]!.family);
  });
};

export class EnviadorWebhook {
  private readonly agente: Agent;

  constructor(private readonly permitirRedeLocal: boolean) {
    this.agente = new Agent({
      connect: { timeout: 5000, ...(permitirRedeLocal ? {} : { lookup: resolverSoPublicos }) },
    });
  }

  /** Recusa no cadastro o que nunca poderia ser chamado. */
  validarUrl(texto: string): URL {
    const url = new URL(texto);
    if (url.username || url.password) throw new RequisicaoInvalida('A URL não pode ter usuário e senha.');
    if (this.permitirRedeLocal) return url;
    if (url.protocol !== 'https:') throw new RequisicaoInvalida('O webhook precisa usar https.');
    const host = url.hostname.replace(/^\[|\]$/g, '');
    // Um IP escrito na URL não passa pelo DNS, então a conferência tem de ser aqui.
    if ((isIP(host) && !ipPublico(host)) || /(^|\.)(localhost|local|internal)\.?$/i.test(host))
      throw new RequisicaoInvalida('O webhook não pode apontar para uma rede interna.');
    return url;
  }

  async enviar(url: string, segredo: string, disparoId: string, aviso: Aviso): Promise<void> {
    this.validarUrl(url);
    const instante = Math.floor(Date.now() / 1000).toString();
    const corpo = JSON.stringify({ id: disparoId, tipo: 'onibus.proximo', ...aviso });
    const assinatura = createHmac('sha256', segredo).update(`${instante}.${corpo}`).digest('hex');
    let r;
    try {
      r = await fetch(url, {
        method: 'POST',
        body: corpo,
        redirect: 'manual', // um redirecionamento poderia levar para a rede interna
        dispatcher: this.agente,
        signal: AbortSignal.timeout(10_000),
        headers: {
          'content-type': 'application/json',
          'user-agent': 'proximo-busao/1.0',
          'x-busao-id': disparoId,
          'x-busao-instante': instante,
          'x-busao-assinatura': `sha256=${assinatura}`,
        },
      });
    } catch (e) {
      if (e instanceof Error && e.cause instanceof EnvioRecusado) throw e.cause;
      throw new Error('O webhook não respondeu.', { cause: e });
    }
    await r.body?.cancel();
    if (r.ok) return;
    const definitivo = r.status < 500 && r.status !== 408 && r.status !== 429;
    throw new (definitivo ? EnvioRecusado : Error)(`O webhook respondeu com status ${r.status}.`);
  }

  fechar() {
    return this.agente.close();
  }
}
