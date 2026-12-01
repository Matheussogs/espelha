'use strict';

/* Diagnóstico de exibição: o que cada aba mostra em cada lado. */

const path = require('node:path');
const fs = require('node:fs');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const EXECUTAVEL = require('electron');
const SAIDA = path.join(RAIZ, '.teste');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function abrir(nome) {
  const dados = path.join(SAIDA, nome + '-exib');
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

const ver = (janela) =>
  janela.evaluate(() => {
    const det = (id) => {
      const v = document.getElementById(id);
      if (!v) return 'sem elemento';
      return {
        temFluxo: Boolean(v.srcObject),
        tamanho: v.srcObject ? `${v.videoWidth}x${v.videoHeight}` : null,
        pausado: v.paused,
        visivel: getComputedStyle(v).display !== 'none' && v.offsetWidth > 0,
        classes: v.className,
      };
    };
    return {
      aba: document.querySelector('.aba.ativa')?.dataset.aba,
      video: det('video'),
      preview: det('preview-remoto'),
      local: det('preview-host'),
      texto: document.getElementById('estado').textContent,
      stats: {
        visivel: !document.getElementById('statbar').classList.contains('oculto'),
        fps: document.getElementById('stat-fps').textContent,
        taxa: document.getElementById('stat-taxa').textContent,
        res: document.getElementById('stat-res').textContent,
        perda: document.getElementById('stat-perda').textContent,
      },
      previewMudo: document.getElementById('preview-remoto').muted,
      papel: window.__espelha ? window.__espelha.depurar().papel : null,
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

  console.log('> host transmite');
  await host.janela.evaluate(() => document.querySelector('#btn-transmitir').click());
  await dormir(5000);
  console.log('host (após transmitir):', JSON.stringify(await ver(host.janela)));
  console.log('amigo (recebendo):', JSON.stringify(await ver(amigo.janela)));

  console.log('> amigo transmite também');
  await amigo.janela.evaluate(() => {
    const aba = document.querySelector('.aba.ativa')?.dataset.aba;
    document.querySelector(aba === 'assistir' ? '#btn-compartilhar-2' : '#btn-transmitir').click();
  });
  await dormir(6000);

  await host.janela.evaluate(() => document.querySelector('.aba[data-aba="assistir"]').click());
  await dormir(1500);
  console.log('HOST na aba ASSISTIR:', JSON.stringify(await ver(host.janela)));
  console.log('HOST final:', JSON.stringify(await ver(host.janela), null, 2));
  console.log('AMIGO final:', JSON.stringify(await ver(amigo.janela), null, 2));

  await host.app.close();
  await amigo.app.close();
})().catch((e) => {
  console.error('FALHA:', e);
  process.exit(2);
});