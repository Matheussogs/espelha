'use strict';

/* Verifica a UI nova: só preview local na aba Transmitir, sem botão de áudio
   na aba Assistir, e áudio saindo por um único elemento. */

const path = require('node:path');
const fs = require('node:fs');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const EXECUTAVEL = require('electron');
const SAIDA = path.join(RAIZ, '.teste');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function abrir(nome) {
  const dados = path.join(SAIDA, nome + '-ui');
  fs.mkdirSync(dados, { recursive: true });
  fs.rmSync(path.join(dados, 'config.json'), { force: true });
  const app = await _electron.launch({
    executablePath: EXECUTAVEL,
    cwd: RAIZ,
    args: [RAIZ, `--user-data-dir=${dados}`, '--no-sandbox'],
    env: { ...process.env, ESPELHA_TESTE: '1' },
    timeout: 60000,
  });
  const janela = await app.firstWindow({ timeout: 60000 });
  janela.on('pageerror', (e) => console.log(`[${nome}:erro]`, e.message));
  await janela.waitForLoadState('domcontentloaded');
  return { app, janela };
}

const ui = (janela) =>
  janela.evaluate(() => {
    const tem = (id) => Boolean(document.getElementById(id));
    const v = document.getElementById('video');
    return {
      abaTransmitir: {
        previewLocal: (() => {
          const p = document.getElementById('preview-host');
          return p && p.srcObject ? `${p.videoWidth}x${p.videoHeight}` : null;
        })(),
        temPreviewRemoto: tem('preview-remoto'),
        botaoAudio: tem('btn-audio-host'),
      },
      abaAssistir: {
        video: v.srcObject ? `${v.videoWidth}x${v.videoHeight}` : null,
        temBotaoAudio: tem('btn-audio-envio'),
        temPip: tem('video-local'),
        controles: Array.from(document.querySelectorAll('#controles button')).map((b) => b.id),
      },
      stats: {
        fps: document.getElementById('stat-fps').textContent,
        taxa: document.getElementById('stat-taxa').textContent,
        perda: document.getElementById('stat-perda').textContent,
      },
    };
  });

(async () => {
  const host = await abrir('host');
  await dormir(3500);
  const amigo = await abrir('amigo');
  await amigo.janela.waitForFunction(
    () => document.getElementById('estado').textContent.includes('aguardando o host compartilhar'),
    { timeout: 40000 }
  );

  await host.janela.evaluate(() => document.querySelector('#btn-transmitir').click());
  await amigo.janela.waitForFunction(() => {
    const v = document.getElementById('video');
    return v && v.srcObject && v.videoWidth > 0;
  }, { timeout: 70000 });
  await dormir(3000);

  console.log('HOST:', JSON.stringify(await ui(host.janela), null, 2));
  console.log('AMIGO:', JSON.stringify(await ui(amigo.janela), null, 2));

  await host.app.close();
  await amigo.app.close();

  const h = await Promise.resolve(null);
  process.exit(0);
})().catch((e) => {
  console.error('FALHA:', e);
  process.exit(2);
});