import type { z } from 'zod';
import { ErroSptrans } from '../shared/erros.js';
import {
  converterLinha,
  converterParada,
  converterPosicaoGeral,
  converterPosicaoLinha,
  converterPrevisao,
} from './conversao.js';
import {
  LinhasBrutas,
  ParadasBrutas,
  PosicaoGeralBruta,
  PosicaoLinhaBruta,
  PrevisaoParadaBruta,
} from './esquemas.js';
import type { ClienteSptrans, Transporte } from './tipos.js';

/** Valida e traduz as respostas. Não sabe se elas vieram da rede ou do simulador. */
export class ClienteOlhoVivo implements ClienteSptrans {
  constructor(private readonly transporte: Transporte) {}

  private async ler<S extends z.ZodType>(
    esquema: S,
    caminho: string,
    params?: Record<string, string | number>,
  ): Promise<z.output<S>> {
    const r = esquema.safeParse(await this.transporte.get(caminho, params));
    if (r.success) return r.data;
    const onde = r.error.issues[0]?.path.join('.') || 'raiz';
    throw new ErroSptrans(
      `A SPTrans mudou o formato da resposta de ${caminho} (campo ${onde}).`,
      'formato',
      r.error,
    );
  }

  async buscarLinhas(termo: string) {
    return (await this.ler(LinhasBrutas, '/Linha/Buscar', { termosBusca: termo })).map(converterLinha);
  }

  async linhasEmCirculacao() {
    return converterPosicaoGeral(await this.ler(PosicaoGeralBruta, '/Posicao'));
  }

  async buscarParadas(termo: string) {
    return (await this.ler(ParadasBrutas, '/Parada/Buscar', { termosBusca: termo })).map(converterParada);
  }

  async paradasDaLinha(linhaId: number) {
    const params = { codigoLinha: linhaId };
    return (await this.ler(ParadasBrutas, '/Parada/BuscarParadasPorLinha', params)).map(converterParada);
  }

  async veiculosDaLinha(linhaId: number) {
    return converterPosicaoLinha(
      await this.ler(PosicaoLinhaBruta, '/Posicao/Linha', { codigoLinha: linhaId }),
    );
  }

  async previsaoDaParada(paradaId: number) {
    return converterPrevisao(
      await this.ler(PrevisaoParadaBruta, '/Previsao/Parada', { codigoParada: paradaId }),
    );
  }
}
