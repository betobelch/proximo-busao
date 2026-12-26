import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';

export const URL_FALSA = 'https://sptrans.teste/v2.1';
export const TOKEN_FALSO = 'token-de-teste';

/** Olho Vivo de mentira, com sessão: cada login vale até `expirarSessao()`. */
export function criarSptransFalsa() {
  const estado = {
    logins: 0,
    consultas: 0,
    loginsRecusados: 0,
    valida: null as string | null,
    /** Respostas forçadas para as próximas consultas; depois delas, volta ao normal. */
    fila: [] as Array<() => Response | Promise<Response>>,
    respostas: {} as Record<string, unknown>,
  };
  const servidor = setupServer(
    http.post(`${URL_FALSA}/Login/Autenticar`, ({ request }) => {
      estado.logins++;
      if (estado.loginsRecusados > 0) {
        estado.loginsRecusados--;
        return HttpResponse.json(false);
      }
      if (new URL(request.url).searchParams.get('token') !== TOKEN_FALSO) return HttpResponse.json(false);
      estado.valida = `sessao=${estado.logins}`;
      return HttpResponse.json(true, { headers: { 'set-cookie': `${estado.valida}; path=/; HttpOnly` } });
    }),
    http.get(`${URL_FALSA}/*`, async ({ request }) => {
      estado.consultas++;
      const forcada = estado.fila.shift();
      if (forcada) return forcada();
      if (!estado.valida || request.headers.get('cookie') !== estado.valida)
        return HttpResponse.json({ Message: 'Authorization has been denied' }, { status: 401 });
      const caminho = new URL(request.url).pathname.replace('/v2.1', '');
      return HttpResponse.json(estado.respostas[caminho] ?? []);
    }),
  );
  return {
    estado,
    servidor,
    expirarSessao: () => (estado.valida = null),
    reiniciar: () =>
      Object.assign(estado, {
        logins: 0,
        consultas: 0,
        loginsRecusados: 0,
        valida: null,
        fila: [],
        respostas: {},
      }),
  };
}
