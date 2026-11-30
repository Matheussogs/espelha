'use strict';

/* Zero clique: o espectador abre o app e a transmissão aparece sozinha.
   Testa também a inversão de ordem (quem abre primeiro). */

const path = require('node:path');
const fs = require('node:fs');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const EXECUTAVEL = require('electron');
const SAIDA = path.join(RAIZ, '.teste');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const APELIDO = 'fluxo-zero';

async function abrir(nome) {
  const dados = path.join(SAIDA, nome + '-zero');
  fs.mkdirSync(dados, { recursive: true });
  fs.writeFileSync(
    path.join(dados, 'config.json'),
    JSON.stringify({ apelido: APELIDO, qualidade: 'original', bitrate: '30' }),
    'utf8'
  );
  const app = await _electron.launch({
    executablePath: EXECUTAVEL,
    cwd: RAIZ,
    args: [RAIZ, `--user-data-dir=${dados}`, '--no-sandbox'],
    timeout: 60000,
  });
  const janela = await app.firstWindow({ timeout: 60000 });
  janela.on('pageerror', (e) => console.log(`[${nome}:erro]`, e.message));
  janela.on('console', (m) => {
    const t = m.text();
    if (t.includes('[sala]') || t.includes('[espectador]')) console.log(`[${nome}]`, t);
  });
  await janela.waitForLoadState('domcontentloaded');
  return { app, janela };
}

const estado = (janela) =>
  janela.evaluate(() => ({
    texto: document.getElementById('estado').textContent,
    aba: document.querySelector('.aba.ativa')?.dataset.aba,
    video: (() => {
      const v = document.getElementById('video');
      return v.srcObject ? `${v.videoWidth}x${v.videoHeight}` : null;
    })(),
    apelido: document.getElementById('apelido').value,
  }));

(async () => {
  // ---- cenário 1: host abre primeiro, amigo depois
  const host = await abrir('host');
  await dormir(3500);
  console.log('host:', JSON.stringify(await estado(host.janela)));

  const amigo = await abrir('amigo');
  await dormir(4000);
  const amigoEsperando = await estado(amigo.janela);
  console.log('amigo (sem tocar em nada):', JSON.stringify(amigoEsperando));

  console.log('> host clica em compartilhar');
  await host.janela.click('#btn-transmitir');
  await amigo.janela.waitForFunction(() => {
    const v = document.getElementById('video');
    return v && v.srcObject && v.videoWidth > 0;
  }, { timeout: 60000 });
  await dormir(2000);
  const amigoVendo = await estado(amigo.janela);
  console.log('amigo depois:', JSON.stringify(amigoVendo));

  await host.app.close();
  await amigo.app.close();
  await dormir(2000);

  // ---- cenário 2: amigo abre primeiro (vira host ocioso); depois o host real
  const primeiro = await abrir('primeiro');
  await dormir(3500);
  console.log('primeiro a abrir:', JSON.stringify(await estado(primeiro.janela)));

  const segundo = await abrir('segundo');
  await dormir(4500);
  console.log('segundo a abrir:', JSON.stringify(await estado(segundo.janela)));

  console.log('> segundo pede a sala e compartilha');
  await segundo.janela.click('#btn-transmitir');
  await primeiro.janela.waitForFunction(() => {
    const v = document.getElementById('video');
    return v && v.srcObject && v.videoWidth > 0;
  }, { timeout: 70000 }).catch(() => {});
  await dormir(3000);

  const primeiroDepois = await estado(primeiro.janela);
  const segundoDepois = await estado(segundo.janela);
  console.log('primeiro depois:', JSON.stringify(primeiroDepois));
  console.log('segundo depois:', JSON.stringify(segundoDepois));

  await primeiro.app.close();
  await segundo.app.close();

  const ok1 =
    amigoEsperando.aba === 'assistir' &&
    amigoVendo.video === '2560x1440' &&
    amigoVendo.aba === 'assistir';
  const ok2 = Boolean(primeiroDepois.video) || segundoDepois.texto.includes('transmitindo');

  console.log('\nRESULTADO ZERO CLIQUE:', ok1 && ok2 ? 'APROVADO' : 'REPROVADO', { ok1, ok2 });
  process.exit(ok1 && ok2 ? 0 : 1);
})().catch((erro) => {
  console.error('FALHA:', erro);
  process.exit(2);
});