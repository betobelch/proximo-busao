// De onde a interface tira os dados. A demo estática (npm run exportar:demo) troca este arquivo
// por scripts/demo-estatica.ts, que responde as mesmas chamadas com o simulador no navegador.

/** GET na API. Lança Error com uma mensagem que pode ser mostrada. */
export async function api(caminho) {
  let r;
  try {
    r = await fetch(caminho);
  } catch {
    throw new Error('Sem conexão com o servidor. Confira sua internet e tente de novo.');
  }
  const corpo = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(corpo.detail ?? 'O servidor não respondeu como esperado. Tente de novo.');
  return corpo;
}

/** Posições ao vivo de uma linha, como um EventSource. */
export const aoVivo = (linhaId) => new EventSource(`/linhas/${linhaId}/ao-vivo`);
