/** Modelo de domínio: o que o resto da aplicação enxerga. */

export interface Linha {
  /** Código da SPTrans, único por linha e sentido. */
  id: number;
  letreiro: string;
  /** 1: terminal principal → secundário. 2: secundário → principal. */
  sentido: 1 | 2;
  origem: string;
  destino: string;
  circular: boolean;
}

export interface Parada {
  id: number;
  nome: string;
  endereco: string | null;
  latitude: number;
  longitude: number;
}

export interface Veiculo {
  prefixo: string;
  acessivel: boolean;
  latitude: number;
  longitude: number;
  /** Instante da captura da posição, ISO 8601 em UTC. */
  atualizadoEm: string;
}

export interface VeiculosDaLinha {
  horarioConsulta: string;
  veiculos: Veiculo[];
}

export interface ChegadaPrevista extends Veiculo {
  /** HH:MM em São Paulo. */
  chegadaPrevista: string;
  minutos: number;
}

export interface PrevisaoDaLinha {
  linha: Omit<Linha, 'circular'>;
  chegadas: ChegadaPrevista[];
}

export interface PrevisaoDaParada {
  horarioConsulta: string;
  /** Nula quando a SPTrans não tem ônibus previsto para a parada. */
  parada: Parada | null;
  linhas: PrevisaoDaLinha[];
}

/** Contrato do cliente. A versão real e a do modo demo só diferem no transporte. */
export interface ClienteSptrans {
  buscarLinhas(termo: string): Promise<Linha[]>;
  linhasEmCirculacao(): Promise<Linha[]>;
  buscarParadas(termo: string): Promise<Parada[]>;
  paradasDaLinha(linhaId: number): Promise<Parada[]>;
  veiculosDaLinha(linhaId: number): Promise<VeiculosDaLinha>;
  previsaoDaParada(paradaId: number): Promise<PrevisaoDaParada>;
}

/** Leva um GET até a origem dos dados e devolve o JSON ainda não validado. */
export interface Transporte {
  get(caminho: string, params?: Record<string, string | number>): Promise<unknown>;
  /** Para /saude: não faz chamadas externas. */
  estado(): EstadoTransporte;
}

export interface EstadoTransporte {
  modo: 'demo' | 'real';
  sessao: 'simulada' | 'nao-iniciada' | 'ativa' | 'falhou';
  disjuntor: 'fechado' | 'aberto' | 'meio-aberto';
  ultimoSucessoEm: string | null;
}
