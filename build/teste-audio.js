'use strict';

/* Valida o áudio do sistema ponta a ponta: toca um tom no PC, captura por
   loopback, envia e mede o RMS no espectador. */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const EXECUTAVEL = require('electron');
const SAIDA = path.join(RAIZ, '.teste');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function abrir(nome) {
  const dados = path.join(SAIDA, nome + '-audio');
  fs.mkdirSync(dados, { recursive: true });
  const app = await _electron.launch({
    executablePath: EXECUTAVEL,
    cwd: RAIZ,
    args: [RAIZ, `--user-data-dir=${dados}`, '--no-sandbox'],
    timeout: 60000,
  });
  const janela = await app.firstWindow({ timeout: 60000 });
  janela.on('pageerror', (e) => console.log(`[${nome}:erro]`, e.message));
  await janela.waitForLoadState('domcontentloaded');
  return { app, janela };
}

async function medirRms(janela, expressaoFluxo) {
  return janela.evaluate(async (expr) => {
    const fluxo = eval(expr);
    if (!fluxo || !fluxo.getAudioTracks().length) return null;
    const ctx = new AudioContext();
    const fonte = ctx.createMediaStreamSource(fluxo);
    const analisador = ctx.createAnalyser();
    analisador.fftSize = 2048;
    fonte.connect(analisador);
    const dados = new Float32Array(analisador.fftSize);
    let pico = 0;
    for (let i = 0; i < 40; i += 1) {
      analisador.getFloatTimeDomainData(dados);
      let soma = 0;
      for (const x of dados) soma += x * x;
      pico = Math.max(pico, Math.sqrt(soma / dados.length));
      await new Promise((r) => setTimeout(r, 50));
    }
    await ctx.close();
    return pico;
  }, expressaoFluxo);
}

(async () => {
  const som = spawn(EXECUTAVEL, [path.join(__dirname, 'som.js')], { cwd: RAIZ, stdio: 'ignore' });
  await dormir(2500);

  const host = await abrir('host');
  const viewer = await abrir('viewer');

  await host.janela.click('#btn-transmitir');
  await host.janela.waitForFunction(
    () => Boolean(window.__espelha && window.__espelha.estado().host.codigo),
    { timeout: 45000 }
  );
  const codigo = await host.janela.evaluate(() => window.__espelha.estado().host.codigo);

  await viewer.janela.click('.aba[data-aba="assistir"]');
  await viewer.janela.fill('#codigo-entrada', codigo);
  await viewer.janela.click('#btn-conectar');
  await viewer.janela.waitForFunction(() => {
    const v = document.getElementById('video');
    return v && v.srcObject && v.videoWidth > 0;
  }, { timeout: 60000 });
  await dormir(3000);

  const rmsHost = await medirRms(host.janela, 'window.__streamLocal');
  const rmsViewer = await medirRms(viewer.janela, 'document.getElementById("video").srcObject');
  const canais = await viewer.janela.evaluate(() => {
    const t = document.getElementById('video').srcObject.getAudioTracks()[0];
    return t ? { settings: t.getSettings(), muted: t.muted } : null;
  });
  const sdp = await host.janela.evaluate(() => {
    const pc = window.__chamada && window.__chamada.peerConnection;
    if (!pc) return null;
    return pc.localDescription.sdp.split('\r\n').find((l) => l.includes('useinbandfec'));
  });

  console.log('RMS no host (captura):', rmsHost);
  console.log('RMS no espectador (recebido):', rmsViewer);
  console.log('track recebida:', JSON.stringify(canais));
  console.log('fmtp opus no SDP:', sdp);

  await host.app.close();
  await viewer.app.close();
  som.kill();

  const ok = rmsViewer !== null && rmsViewer > 0.005;
  console.log('\nRESULTADO ÁUDIO:', ok ? 'APROVADO' : 'REPROVADO');
  process.exit(ok ? 0 : 1);
})().catch((e) => {
  console.error('FALHA:', e);
  process.exit(2);
});