/** Erros com status HTTP. O manipulador da API os converte para application/problem+json (RFC 7807). */
export class ErroHttp extends Error {
  constructor(
    readonly status: number,
    readonly tipo: string,
    readonly titulo: string,
    detalhe: string,
    readonly extras: { retryAfter?: number; causa?: unknown } = {},
  ) {
    super(detalhe, { cause: extras.causa });
    this.name = new.target.name;
  }
}

export class NaoEncontrado extends ErroHttp {
  constructor(detalhe: string) {
    super(404, 'nao-encontrado', 'Recurso não encontrado', detalhe);
  }
}

export class NaoAutorizado extends ErroHttp {
  constructor(detalhe: string) {
    super(401, 'nao-autorizado', 'Não autorizado', detalhe);
  }
}

export class RequisicaoInvalida extends ErroHttp {
  constructor(detalhe: string) {
    super(400, 'requisicao-invalida', 'Requisição inválida', detalhe);
  }
}

export class LimiteExcedido extends ErroHttp {
  constructor(detalhe: string, retryAfter: number) {
    super(429, 'limite-excedido', 'Limite de uso excedido', detalhe, { retryAfter });
  }
}

export class ServicoIndisponivel extends ErroHttp {
  constructor(detalhe: string, causa?: unknown) {
    super(503, 'servico-indisponivel', 'Serviço indisponível', detalhe, { retryAfter: 30, causa });
  }
}

/** A SPTrans falhou, demorou demais ou respondeu fora do formato esperado. */
export class ErroSptrans extends ErroHttp {
  constructor(
    detalhe: string,
    readonly motivo: 'rede' | 'tempo-esgotado' | 'http' | 'formato' | 'autenticacao' | 'disjuntor',
    causa?: unknown,
  ) {
    const status = motivo === 'tempo-esgotado' ? 504 : motivo === 'disjuntor' ? 503 : 502;
    super(status, `sptrans-${motivo}`, 'Falha na API da SPTrans', detalhe, {
      causa,
      ...(status === 503 ? { retryAfter: 30 } : {}),
    });
  }
}
