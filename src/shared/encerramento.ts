import type { Logger } from './log.js';

/**
 * Desligamento gracioso: em SIGTERM/SIGINT executa os passos na ordem dada e sai.
 * Um passo que falha não impede os seguintes; passado o prazo, sai com código 1.
 */
export function aoEncerrar(log: Logger, passos: Array<[string, () => Promise<unknown>]>, prazoMs = 15_000) {
  let encerrando = false;
  const encerrar = async (sinal: string) => {
    if (encerrando) return;
    encerrando = true;
    log.info({ sinal }, 'encerrando');
    setTimeout(() => {
      log.error('prazo de encerramento esgotado');
      process.exit(1);
    }, prazoMs).unref();
    let codigo = 0;
    for (const [nome, passo] of passos) {
      try {
        await passo();
      } catch (err) {
        codigo = 1;
        log.error({ err, passo: nome }, 'falha ao encerrar');
      }
    }
    log.info('encerrado');
    process.exit(codigo);
  };
  process.on('SIGTERM', () => void encerrar('SIGTERM'));
  process.on('SIGINT', () => void encerrar('SIGINT'));
  // Permite que um processo pai peça o encerramento no Windows, onde SIGTERM mata na hora.
  process.on('message', (m) => m === 'encerrar' && void encerrar('mensagem'));
}
