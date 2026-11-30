'use strict';

const path = require('node:path');
const fs = require('node:fs');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const EXECUTAVEL = require('electron');
const SAIDA = path.join(RAIZ, '.teste');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function abrir(nome) {
  const dados = path.join(SAIDA, nome + '-sdp');
  fs.mkdirSync(dados, { recursive: true });
  const app = await _electron.launch({
    executablePath: EXECUTAVEL,
    cwd: RAIZ,
    args: [RAIZ, `--user-data-dir=${dados}`, '--no-sandbox'],
    timeout: 60000,
  });
  const janela = await app.firstWindow({ timeout: 60000 });
  await janela.waitForLoadState('domcontentloaded');
  return { app, janela };
}

(async () => {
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
  await dormir(2500);

  const sdp = await host.janela.evaluate(() => {
    const pc = window.__chamada && window.__chamada.peerConnection;
    return pc ? pc.localDescription.sdp : null;
  });
  const linhas = String(sdp || '').split('\r\n');
  const indiceAudio = linhas.findIndex((l) => l.startsWith('m=audio'));
  console.log('m-line audio:', linhas[indiceAudio]);
  if (indiceAudio >= 0) {
    const pt = linhas[indiceAudio].split(' ')[3];
    console.log('fmtp opus:', linhas.find((l) => l.startsWith(`a=fmtp:${pt} `)));
    console.log('rtpmap:', linhas.find((l) => l.startsWith(`a=rtpmap:${pt} `)));
  }

  const recebido = await viewer.janela.evaluate(() => {
    const pc = window.__chamadaViewer ? window.__chamadaViewer.peerConnection : null;
    const alvo = document.querySelector('video').srcObject;
    const t = alvo && alvo.getAudioTracks()[0];
    return {
      settings: t ? t.getSettings() : null,
      trilha: t ? { muted: t.muted, enabled: t.enabled, state: t.readyState } : null,
    };
  });
  console.log('recebido:', JSON.stringify(recebido, null, 2));

  // mede se o áudio tem conteúdo (RMS) no espectador
  const rms = await viewer.janela.evaluate(async () => {
    const v = document.getElementById('video');
    const fluxo = v.srcObject;
    if (!fluxo || !fluxo.getAudioTracks().length) return null;
    const ctx = new AudioContext();
    const fonte = ctx.createMediaStreamSource(fluxo);
    const analisador = ctx.createAnalyser();
    analisador.fftSize = 1024;
    fonte.connect(analisador);
    const dados = new Float32Array(analisador.fftSize);
    let pico = 0;
    for (let i = 0; i < 30; i += 1) {
      analisador.getFloatTimeDomainData(dados);
      let soma = 0;
      for (const x of dados) soma += x * x;
      pico = Math.max(pico, Math.sqrt(soma / dados.length));
      await new Promise((r) => setTimeout(r, 60));
    }
    await ctx.close();
    return pico;
  });
  console.log('RMS do áudio recebido:', rms);

  await host.app.close();
  await viewer.app.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});