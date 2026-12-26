// Grava docs/demonstracao.gif e docs/celular.webp com a API no ar em modo demo (npm run gif).
// O GIF junta um quadro por segundo e toca dez por segundo: movimento dez vezes mais rápido.
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const url = process.env.URL_DEMO ?? 'http://localhost:3400/';
const navegador = await chromium.launch({ channel: 'chrome' });
const quadros = [];

async function abrir(viewport, extra = {}) {
  const p = await navegador.newPage({ viewport, locale: 'pt-BR', ...extra });
  await p.goto(url);
  await p.getByRole('button', { name: '875A-10' }).click();
  await p.getByRole('button', { name: /PERDIZES/ }).waitFor();
  return p;
}

const pagina = await abrir({ width: 1120, height: 680 });
const quadro = async (ms) => quadros.push({ png: await pagina.screenshot(), ms });
await pagina.waitForTimeout(1000);
await quadro(1300);
await pagina.getByRole('button', { name: /PERDIZES/ }).click();
await pagina.locator('.onibus').first().waitFor();
await pagina.waitForTimeout(2500);
await quadro(1200);
// Aproxima de um ônibus para o movimento aparecer.
const onibus = await pagina.locator('.onibus').nth(1).boundingBox();
await pagina.mouse.move(onibus.x + 14, onibus.y + 14);
for (let i = 0; i < 3; i++) {
  await pagina.mouse.wheel(0, -120);
  await pagina.waitForTimeout(700);
}
await pagina.waitForTimeout(1500);
for (let i = 0; i < 30; i++) {
  const inicio = Date.now();
  await quadro(100);
  await pagina.waitForTimeout(Math.max(0, 1000 - (Date.now() - inicio)));
}
await pagina.locator('#paradas button').nth(44).click();
await pagina.locator('.previsao li, .previsao p').first().waitFor();
await pagina.waitForTimeout(1200);
await quadro(2200);
await pagina.getByRole('button', { name: 'Intervalos' }).click();
await pagina.locator('.alvo').nth(8).hover();
await pagina.waitForTimeout(500);
await quadro(2800);

const celular = await abrir({ width: 390, height: 844 }, { deviceScaleFactor: 2 });
await celular.getByRole('button', { name: /PERDIZES/ }).click();
await celular.locator('.onibus').first().waitFor();
await celular.waitForTimeout(2500);
await sharp(await celular.screenshot())
  .webp({ quality: 82 })
  .toFile('docs/celular.webp');
await navegador.close();

const menores = await Promise.all(quadros.map((q) => sharp(q.png).resize({ width: 960 }).png().toBuffer()));
const info = await sharp(menores, { join: { animated: true } })
  .gif({ delay: quadros.map((q) => q.ms), loop: 0, colours: 128, dither: 0, interFrameMaxError: 4 })
  .toFile('docs/demonstracao.gif');
console.log(`docs/demonstracao.gif: ${Math.round(info.size / 1024)} KB, ${quadros.length} quadros`);
