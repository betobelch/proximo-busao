export const FUSO = 'America/Sao_Paulo';

const partes = new Intl.DateTimeFormat('en-CA', {
  timeZone: FUSO,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

export interface HoraLocal {
  /** AAAA-MM-DD em São Paulo. */
  data: string;
  hora: number;
  minuto: number;
  segundo: number;
  /** 0 = domingo … 6 = sábado. */
  diaSemana: number;
}

export function horaLocal(quando: Date): HoraLocal {
  const p = Object.fromEntries(partes.formatToParts(quando).map((x) => [x.type, x.value]));
  const data = `${p.year}-${p.month}-${p.day}`;
  return {
    data,
    hora: Number(p.hour),
    minuto: Number(p.minute),
    segundo: Number(p.second),
    diaSemana: new Date(`${data}T00:00:00Z`).getUTCDay(),
  };
}

/** Instante de uma data e hora de parede em São Paulo. */
export function instanteLocal(data: string, hora = 0, minuto = 0): Date {
  const comoUtc = Date.parse(`${data}T00:00:00Z`) + (hora * 60 + minuto) * 60_000;
  const l = horaLocal(new Date(comoUtc));
  const desvio = Date.parse(`${l.data}T00:00:00Z`) + (l.hora * 60 + l.minuto) * 60_000 - comoUtc;
  return new Date(comoUtc - desvio);
}

export function somarDias(data: string, dias: number): string {
  return new Date(Date.parse(`${data}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
}

export const minutosDoDia = (hhmm: string): number => {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** Minutos de `de` até `ate` (HH:MM), atravessando a meia-noite quando preciso. */
export function minutosEntre(de: string, ate: string): number {
  const d = (((minutosDoDia(ate) - minutosDoDia(de)) % 1440) + 1440) % 1440;
  // Uma previsão um pouco atrasada em relação à consulta é "agora", não "daqui a 23 h".
  return d > 1380 ? 0 : d;
}

export const hhmm = (quando: Date): string => {
  const l = horaLocal(quando);
  return `${String(l.hora).padStart(2, '0')}:${String(l.minuto).padStart(2, '0')}`;
};
