export interface Ponto {
  latitude: number;
  longitude: number;
}

const RAIO_TERRA_M = 6_371_008.8;
const rad = (g: number) => (g * Math.PI) / 180;

export function distanciaM(a: Ponto, b: Ponto): number {
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * RAIO_TERRA_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Menor distância de `p` ao segmento a→b, e a fração do segmento onde ela ocorre.
 * Projeção plana local: erro desprezível nas distâncias de uma linha de ônibus.
 */
export function distanciaAoSegmento(p: Ponto, a: Ponto, b: Ponto): { metros: number; fracao: number } {
  const kx = rad(1) * RAIO_TERRA_M * Math.cos(rad(p.latitude));
  const ky = rad(1) * RAIO_TERRA_M;
  const ax = (a.longitude - p.longitude) * kx;
  const ay = (a.latitude - p.latitude) * ky;
  const dx = (b.longitude - a.longitude) * kx;
  const dy = (b.latitude - a.latitude) * ky;
  const n = dx * dx + dy * dy;
  const fracao = n === 0 ? 0 : Math.min(1, Math.max(0, -(ax * dx + ay * dy) / n));
  return { metros: Math.hypot(ax + fracao * dx, ay + fracao * dy), fracao };
}
