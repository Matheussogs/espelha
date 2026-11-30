'use strict';

/* Mede 2K/60 com movimento real na tela.
   Abre uma cena animada em tela cheia, transmite e mede o que chega. */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const EXECUTAVEL = require('electron');
const SAIDA = path.join(RAIZ, '.teste');

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function abrir(nome) {
  const dados = path.join(SAIDA, nome + '-perf');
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

(async () => {
  console.log('> abrindo cena animada em tela cheia (a tela vai ficar ocupada ~35s)');
  const cena = spawn(EXECUTAVEL, [path.join(__dirname, 'cena.js')], { cwd: RAIZ, stdio: 'ignore' });
  await dormir(3000);

  const host = await abrir('host');
  const espectador = await abrir('viewer');

  await host.janela.click('#btn-transmitir');
  await host.janela.waitForFunction(
    () => Boolean(window.__espelha && window.__espelha.estado().host.codigo),
    { timeout: 45000 }
  );
  const codigo = await host.janela.evaluate(() => window.__espelha.estado().host.codigo);

  await espectador.janela.click('.aba[data-aba="assistir"]');
  await espectador.janela.fill('#codigo-entrada', codigo);
  await espectador.janela.click('#btn-conectar');
  await espectador.janela.waitForFunction(
    () => {
      const v = document.getElementById('video');
      return v && v.srcObject && v.videoWidth > 0;
    },
    { timeout: 60000 }
  );

  // aquecimento
  await dormir(6000);

  const lerHost = () =>
    host.janela.evaluate(async () => {
      const pc = window.__pc || null;
      return null;
    });

  // coleta direta via getStats do host (exposto pelo app através da chamada ativa)
  const amostraHost = async () => {
    return host.janela.evaluate(async () => {
      const alvo = window.__chamada;
      if (!alvo || !alvo.peerConnection) return null;
      const pc = alvo.peerConnection;
      const rel = await pc.getStats();
      let video = null;
      let codec = null;
      let par = null;
      const mapa = new Map();
      rel.forEach((r) => mapa.set(r.id, r));
      for (const r of rel.values()) {
        if (r.type === 'outbound-rtp' && r.kind === 'video') video = r;
        if (r.type === 'candidate-pair' && (r.selected || r.nominated)) par = r;
      }
      if (video && video.codecId) codec = mapa.get(video.codecId) || null;
      if (!video) return null;
      const local = par ? mapa.get(par.localCandidateId) : null;
      const remoto = par ? mapa.get(par.remoteCandidateId) : null;
      return {
        bytes: video.bytesSent,
        frames: video.framesEncoded,
        fps: video.framesPerSecond || 0,
        codec: codec ? codec.mimeType : null,
        limitacao: video.qualityLimitationReason || null,
        hardware: {
          encoderEficiente: video.powerEfficientEncoder === true,
          implementacao: video.encoderImplementation || null,
        },
        largura: video.frameWidth,
        altura: video.frameHeight,
        bitrateAlvo: window.__bitrateAlvo || null,
        caminho: local ? `${local.candidateType}/${remoto ? remoto.candidateType : '?'}` : null,
        rtt: par && par.currentRoundTripTime != null ? Math.round(par.currentRoundTripTime * 1000) : null,
      };
    });
  };

  const inicioHost = await amostraHost();
  await espectador.janela.bringToFront();
  await host.janela.bringToFront();
  await espectador.janela.bringToFront();
  await dormir(200);
  await dormir(10000);
  const fimHost = await amostraHost();

  const viewer = await espectador.janela.evaluate(() => {
    const v = document.getElementById('video');
    const q = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : null;
    return {
      total: q ? q.totalVideoFrames : 0,
      perdidos: q ? q.droppedVideoFrames : 0,
      fpsTexto: document.getElementById('stat-fps').textContent,
      taxaTexto: document.getElementById('stat-taxa').textContent,
      audio: v.srcObject.getAudioTracks()[0] ? v.srcObject.getAudioTracks()[0].getSettings().channelCount : null,
    };
  });
  await dormir(6000);
  const viewer2 = await espectador.janela.evaluate(() => {
    const v = document.getElementById('video');
    const q = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : null;
    return {
      total: q ? q.totalVideoFrames : 0,
      perdidos: q ? q.droppedVideoFrames : 0,
      fpsTexto: document.getElementById('stat-fps').textContent,
      taxaTexto: document.getElementById('stat-taxa').textContent,
    };
  });

  const segundos = 10;
  const fpsHost = inicioHost && fimHost ? (fimHost.frames - inicioHost.frames) / segundos : 0;
  const taxaHost = inicioHost && fimHost
    ? ((fimHost.bytes - inicioHost.bytes) * 8) / segundos / 1e6
    : 0;
  const fpsViewer = (viewer2.total - viewer.total) / 6;
  const perdidosPct = viewer2.total ? (viewer2.perdidos / viewer2.total) * 100 : 0;

  console.log('\n===== HOST =====');
  console.log(JSON.stringify({ inicioHost, fimHost }, null, 2));
  console.log(`fps real enviado: ${fpsHost.toFixed(1)} · taxa real: ${taxaHost.toFixed(1)} Mbps`);
  console.log('\n===== ESPECTADOR =====');
  console.log(`fps recebido/decodificado: ${fpsViewer.toFixed(1)} · quadros perdidos: ${perdidosPct.toFixed(1)}%`);
  console.log(JSON.stringify({ viewer, viewer2 }, null, 2));

  await host.app.close();
  await espectador.app.close();
  cena.kill();

  const ok =
    fpsHost >= 50 &&
    fpsViewer >= 50 &&
    fimHost.largura === 2560 &&
    fimHost.altura === 1440 &&
    perdidosPct < 5;

  console.log('\nRESULTADO DESEMPENHO:', ok ? 'APROVADO' : 'REPROVADO');
  process.exit(ok ? 0 : 1);
})().catch((erro) => {
  console.error('FALHA:', erro);
  process.exit(2);
});