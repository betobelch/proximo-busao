import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import type { z } from 'zod';
import { ErroHttp } from '../shared/erros.js';
import type { Problema } from './esquemas.js';

function enviar(
  req: FastifyRequest,
  res: FastifyReply,
  p: Pick<z.infer<typeof Problema>, 'title' | 'status' | 'detail' | 'erros'> & { tipo: string },
) {
  const { tipo, ...resto } = p;
  const corpo = {
    type: `urn:proximo-busao:erro:${tipo}`,
    ...resto,
    // Só o caminho: a query pode trazer dados de quem consulta.
    instance: req.url.split('?', 1)[0]!,
    requisicaoId: req.id,
  };
  // Como texto, para não passar pelo serializador da rota.
  return res.code(p.status).type('application/problem+json').serializer(JSON.stringify).send(corpo);
}

/** Todo erro da API sai por aqui, em application/problem+json (RFC 7807). */
export function registrarProblemas(app: FastifyInstance) {
  app.setErrorHandler((err: FastifyError, req, res) => {
    if (hasZodFastifySchemaValidationErrors(err))
      return enviar(req, res, {
        tipo: 'parametros-invalidos',
        title: 'Parâmetros inválidos',
        status: 400,
        detail: 'Um ou mais parâmetros não são válidos.',
        erros: err.validation.map((v) => ({
          campo: v.instancePath.replace(/^\//, '').replaceAll('/', '.') || (err.validationContext ?? 'corpo'),
          mensagem: v.message ?? 'valor inválido',
        })),
      });
    if (err instanceof ErroHttp) {
      if (err.status >= 500) req.log.warn({ err }, err.message);
      if (err.extras.retryAfter) res.header('retry-after', err.extras.retryAfter);
      return enviar(req, res, {
        tipo: err.tipo,
        title: err.titulo,
        status: err.status,
        detail: err.message,
      });
    }
    const status = err.statusCode ?? 500;
    if (status >= 400 && status < 500)
      return enviar(req, res, {
        tipo: status === 429 ? 'limite-excedido' : 'requisicao-invalida',
        title: status === 429 ? 'Limite de requisições excedido' : 'Requisição inválida',
        status,
        detail: err.message,
      });
    req.log.error({ err }, 'erro não tratado');
    return enviar(req, res, {
      tipo: 'interno',
      title: 'Erro interno',
      status: 500,
      detail: 'Algo falhou do nosso lado. Informe o requisicaoId ao relatar o problema.',
    });
  });
  app.setNotFoundHandler((req, res) =>
    enviar(req, res, {
      tipo: 'nao-encontrado',
      title: 'Recurso não encontrado',
      status: 404,
      detail: `Não existe ${req.method} ${req.url.split('?', 1)[0]}. Veja /docs.`,
    }),
  );
}
