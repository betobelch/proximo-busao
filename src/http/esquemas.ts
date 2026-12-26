import { z } from 'zod';
import type { Lido } from '../shared/cache.js';

export const Id = z.object({ id: z.coerce.number().int().positive().max(2_147_483_647) });
export const Busca = z
  .string()
  .trim()
  .min(2, 'use pelo menos 2 caracteres')
  .max(80)
  .meta({ description: 'Número ou parte do nome' });

export const Paginacao = {
  pagina: z.coerce.number().int().min(1).max(10_000).default(1),
  porPagina: z.coerce.number().int().min(1).max(100).default(20),
};

const Meta = z.object({
  atualizadoEm: z.iso.datetime().meta({ description: 'Quando o dado foi buscado na origem' }),
  desatualizado: z
    .boolean()
    .meta({ description: 'true: a SPTrans falhou e este é o último valor conhecido' }),
  simulado: z.boolean().meta({ description: 'true: dado do modo demo, não de ônibus reais' }),
});
const MetaPaginada = Meta.extend({
  paginacao: z.object({
    pagina: z.number().int(),
    porPagina: z.number().int(),
    total: z.number().int(),
    paginas: z.number().int(),
  }),
});

export const resposta = <T extends z.ZodType>(dados: T) => z.object({ dados, meta: Meta });
export const lista = <T extends z.ZodType>(item: T) => z.object({ dados: z.array(item), meta: MetaPaginada });

export const Problema = z
  .object({
    type: z.string(),
    title: z.string(),
    status: z.number().int(),
    detail: z.string(),
    instance: z.string(),
    requisicaoId: z.string(),
    erros: z.array(z.object({ campo: z.string(), mensagem: z.string() })).optional(),
  })
  .meta({ id: 'Problema', description: 'Erro no formato RFC 7807' });

const problema = (description: string) => ({
  description,
  content: { 'application/problem+json': { schema: Problema } },
});
export const erros = {
  comuns: { 400: problema('Parâmetros inválidos'), 429: problema('Limite de requisições excedido') },
  naoEncontrado: { 404: problema('Não encontrado') },
  naoAutorizado: { 401: problema('Chave ausente ou errada') },
  sptrans: {
    502: problema('A SPTrans falhou'),
    503: problema('Serviço ou SPTrans fora do ar'),
    504: problema('A SPTrans demorou demais'),
  },
};

const Coordenadas = { latitude: z.number(), longitude: z.number() };

export const LinhaSaida = z
  .object({
    id: z.number().int().meta({ description: 'Código da SPTrans, único por linha e sentido' }),
    letreiro: z.string().meta({ example: '875A-10' }),
    sentido: z.union([z.literal(1), z.literal(2)]),
    origem: z.string(),
    destino: z.string(),
    circular: z.boolean(),
  })
  .meta({ id: 'Linha' });

export const LinhaDetalhada = LinhaSaida.extend({
  sentidos: z.array(LinhaSaida.pick({ id: true, sentido: true, origem: true, destino: true })),
}).meta({ id: 'LinhaDetalhada' });

export const ParadaSaida = z
  .object({ id: z.number().int(), nome: z.string(), endereco: z.string().nullable(), ...Coordenadas })
  .meta({ id: 'Parada' });

export const VeiculoSaida = z
  .object({
    prefixo: z.string(),
    acessivel: z.boolean(),
    ...Coordenadas,
    atualizadoEm: z.string().meta({ description: 'Captura da posição, em UTC' }),
  })
  .meta({ id: 'Veiculo' });

export const VeiculosSaida = z
  .object({ horarioConsulta: z.string(), veiculos: z.array(VeiculoSaida) })
  .meta({ id: 'VeiculosDaLinha' });

export const PrevisaoSaida = z
  .object({
    horarioConsulta: z.string(),
    parada: ParadaSaida,
    linhas: z.array(
      z.object({
        linha: LinhaSaida.omit({ circular: true }),
        chegadas: z.array(
          VeiculoSaida.extend({
            chegadaPrevista: z.string().meta({ example: '14:32' }),
            minutos: z.number().int(),
          }),
        ),
      }),
    ),
  })
  .meta({ id: 'PrevisaoDaParada' });

export const criarMeta = (simulado: boolean) => ({
  um: <T>(r: Lido<T>) => ({
    dados: r.valor,
    meta: { atualizadoEm: r.em, desatualizado: r.desatualizado, simulado },
  }),
  pagina: <T>(r: Lido<T[]>, p: { pagina: number; porPagina: number }) => ({
    dados: r.valor.slice((p.pagina - 1) * p.porPagina, p.pagina * p.porPagina),
    meta: {
      atualizadoEm: r.em,
      desatualizado: r.desatualizado,
      simulado,
      paginacao: {
        pagina: p.pagina,
        porPagina: p.porPagina,
        total: r.valor.length,
        paginas: Math.ceil(r.valor.length / p.porPagina),
      },
    },
  }),
});
