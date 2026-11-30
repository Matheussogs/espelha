'use strict';

/* Valida o executável final: amigo abre o .exe e recebe a transmissão sem
   digitar nada, usando a sala padrão embutida. */

const path = require('node:path');
const fs = require('node:fs');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const EXE = path.join(RAIZ, 'dist', 'Espelha-win32-x64', 'Espelha.exe');
const SAIDA = path.join(RAIZ, '.teste');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

if (!fs.existsSync(EXE)) {
  console.error('executável ausente:', EXE);
  process.exit(2);
}

async function abrir(nome) {
  const dados = path.join(SAIDA, nome + '-pkgzero');
  fs.mkdirSync(dados, { recursive: true });
  fs.rmSync(path.join(dados, 'config.json'), { force: true });
  const app = await _electron.launch({
    executablePath: EXE,
    args: [`--user-data-dir=${dados}`],
    env: { ...process.env, ESPELHA_TESTE: '1' },
    timeout: 90000,
  });
  const janela = await app.firstWindow({ timeout: 90000 });
  janela.on('pageerror', (e) => console.log(`[${nome}:erro]`, e.message));
  await janela.waitForLoadState('domcontentloaded');
  return { app, janela };
}

const estado = (janela) =>
  janela.evaluate(() => ({
    texto: document.getElementById('estado').textContent,
    aba: document.querySelector('.aba.ativa')?.dataset.aba,
    apelido: document.getElementById('apelido').value,
    video: (() => {
      const v = document.getElementById('video');
      return v.srcObject ? `${v.videoWidth}x${v.videoHeight}` : null;
    })(),
  }));

(async () => {
  const host = await abrir('host');
  await dormir(4000);
  console.log('host:', JSON.stringify(await estado(host.janela)));

  const amigo = await abrir('amigo');
  await dormir(5000);
  const esperando = await estado(amigo.janela);
  console.log('amigo:', JSON.stringify(esperando));

  const abaHost = await host.janela.evaluate(() => document.querySelector('.aba.ativa')?.dataset.aba);
  await host.janela.evaluate((sel) => document.querySelector(sel).click(), abaHost === 'assistir' ? '#btn-compartilhar-2' : '#btn-transmitir');
  await amigo.janela.waitForFunction(() => {
    const v = document.getElementById('video');
    return v && v.srcObject && v.videoWidth > 0;
  }, { timeout: 90000 });
  await dormir(2500);
  const vendo = await estado(amigo.janela);
  console.log('amigo vendo:', JSON.stringify(vendo));

  await host.app.close();
  await amigo.app.close();

  const ok =
    esperando.apelido === 'CoachRafao' &&
    esperando.aba === 'assistir' &&
    vendo.video === '2560x1440';

  console.log('\nRESULTADO PACOTE ZERO CLIQUE:', ok ? 'APROVADO' : 'REPROVADO');
  process.exit(ok ? 0 : 1);
})().catch((erro) => {
  console.error('FALHA:', erro);
  process.exit(2);
});