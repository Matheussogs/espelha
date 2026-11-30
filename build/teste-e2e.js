'use strict';

/* Teste ponta a ponta: duas instâncias reais do app (host + espectador),
   sinalização pela nuvem do PeerJS e mídia por WebRTC. */

const path = require('node:path');
const fs = require('node:fs');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const EXECUTAVEL = require('electron');
const SAIDA = path.join(RAIZ, '.teste');

function dormir(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function abrir(nome) {
  const dados = path.join(SAIDA, nome);
  fs.mkdirSync(dados, { recursive: true });
  const app = await _electron.launch({
    executablePath: EXECUTAVEL,
    cwd: RAIZ,
    args: [RAIZ, `--user-data-dir=${dados}`, '--no-sandbox'],
    env: { ...process.env, ESPELHA_TESTE: '1' },
    timeout: 60000,
  });
  const janela = await app.firstWindow({ timeout: 60000 });
  janela.on('console', (msg) => {
    const texto = msg.text();
    if (!texto.includes('Electron Security Warning')) console.log(`[${nome}:console]`, texto);
  });
  janela.on('pageerror', (erro) => console.log(`[${nome}:erro]`, erro.message));
  await janela.waitForLoadState('domcontentloaded');
  return { app, janela };
}

(async () => {
  const host = await abrir('host');
  const espectador = await abrir('viewer');

  console.log('> iniciando captura no host');
  await host.janela.click('#btn-transmitir');

  await host.janela.waitForFunction(
    () => Boolean(window.__espelha && window.__espelha.estado().host.codigo),
    { timeout: 45000 }
  );
  const codigo = await host.janela.evaluate(() => window.__espelha.estado().host.codigo);
  console.log('> código da sala:', codigo);

  await host.janela.waitForFunction(
    () => document.getElementById('estado').textContent.includes('transmitindo'),
    { timeout: 45000 }
  );

  const captura = await host.janela.evaluate(() => {
    const trilha = window.__espelha ? null : null;
    return {
      estado: document.getElementById('estado').textContent,
      dica: document.getElementById('dica-host').textContent,
    };
  });
  console.log('> estado do host:', JSON.stringify(captura));

  console.log('> conectando espectador');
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

  await dormir(4000);

  const info = await espectador.janela.evaluate(() => {
    const v = document.getElementById('video');
    const s = v.srcObject;
    return {
      largura: v.videoWidth,
      altura: v.videoHeight,
      prontaState: v.readyState,
      pausado: v.paused,
      mudo: v.muted,
      trilhas: s ? s.getTracks().map((t) => `${t.kind}:${t.readyState}:${t.enabled}`) : [],
      audioSettings: s && s.getAudioTracks()[0] ? s.getAudioTracks()[0].getSettings() : null,
      videoSettings: s && s.getVideoTracks()[0] ? s.getVideoTracks()[0].getSettings() : null,
      fps: document.getElementById('stat-fps').textContent,
      taxa: document.getElementById('stat-taxa').textContent,
      resolucao: document.getElementById('stat-res').textContent,
      selo: !document.getElementById('selo-vivo').classList.contains('oculto'),
      quadro: (() => {
        const q = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : null;
        return q ? { total: q.totalVideoFrames, perdidos: q.droppedVideoFrames } : null;
      })(),
    };
  });
  console.log('> espectador:', JSON.stringify(info, null, 2));

  await dormir(3000);
  const info2 = await espectador.janela.evaluate(() => {
    const v = document.getElementById('video');
    const q = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : null;
    return {
      totalQuadros: q ? q.totalVideoFrames : null,
      perdidos: q ? q.droppedVideoFrames : null,
      fps: document.getElementById('stat-fps').textContent,
      taxa: document.getElementById('stat-taxa').textContent,
    };
  });
  const statsHost = await host.janela.textContent('#stats-host');
  console.log('> espectador (após 3s):', JSON.stringify(info2));
  console.log('> host stats:', statsHost);

  console.log('> cortando transmissão no host');
  await host.janela.click('#btn-parar');
  await dormir(2500);
  const depois = await espectador.janela.evaluate(() => ({
    temFluxo: Boolean(document.getElementById('video').srcObject),
    vazioVisivel: !document.getElementById('vazio').classList.contains('oculto'),
    estado: document.getElementById('estado').textContent,
  }));
  console.log('> espectador após parar:', JSON.stringify(depois));

  await host.app.close();
  await espectador.app.close();

  const aprovado =
    info.largura === 2560 &&
    info.altura === 1440 &&
    info.prontaState >= 2 &&
    info.pausado === false &&
    info.trilhas.some((t) => t.startsWith('video')) &&
    info.trilhas.some((t) => t.startsWith('audio')) &&
    info2.totalQuadros > info.quadro.total &&
    depois.vazioVisivel === true;

  console.log('\nRESULTADO:', aprovado ? 'APROVADO' : 'REPROVADO');
  process.exit(aprovado ? 0 : 1);
})().catch(async (erro) => {
  console.error('FALHA NO TESTE:', erro);
  process.exit(2);
});