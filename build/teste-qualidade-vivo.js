'use strict';

/* Qualidade AO VIVO: troca de resolução no meio da transmissão, sem
   desconectar e sem renegociar. */

const path = require('node:path');
const fs = require('node:fs');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const EXECUTAVEL = require('electron');
const SAIDA = path.join(RAIZ, '.teste');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function abrir(nome) {
  const dados = path.join(SAIDA, nome + '-vivo');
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

async function lerEnvio(janela) {
  return janela.evaluate(async () => {
    const chamada = window.__chamada;
    if (!chamada || !chamada.peerConnection) return null;
    const rel = await chamada.peerConnection.getStats();
    let video = null;
    rel.forEach((r) => {
      if (r.type === 'outbound-rtp' && r.kind === 'video') video = r;
    });
    return video
      ? {
          largura: video.frameWidth,
          altura: video.frameHeight,
          fps: video.framesPerSecond || 0,
          escala: window.__espelha.fator(),
          conexao: chamada.peerConnection.connectionState,
          marcador: chamada.__marcador || null,
        }
      : null;
  });
}

async function lerRecepcao(janela) {
  return janela.evaluate(() => {
    const v = document.getElementById('video');
    return {
      largura: v.videoWidth,
      altura: v.videoHeight,
      ativo: Boolean(v.srcObject),
      estado: document.getElementById('estado').textContent,
    };
  });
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
  await dormir(3000);

  // marcador para provar que a MESMA chamada continua de pé depois da troca
  await host.janela.evaluate(() => {
    if (window.__chamada) window.__chamada.__marcador = 'mesma-conexao';
  });

  const antes = await lerEnvio(host.janela);
  const antesViewer = await lerRecepcao(viewer.janela);
  console.log('ANTES  → host:', JSON.stringify(antes), '| viewer:', JSON.stringify(antesViewer));

  console.log('> trocando para 1280x720 ao vivo');
  await host.janela.selectOption('#qualidade', '1280x720');
  await dormir(4000);
  const depois = await lerEnvio(host.janela);
  const depoisViewer = await lerRecepcao(viewer.janela);
  console.log('DEPOIS → host:', JSON.stringify(depois), '| viewer:', JSON.stringify(depoisViewer));

  console.log('> voltando para Original ao vivo');
  await host.janela.selectOption('#qualidade', 'original');
  await dormir(4000);
  const volta = await lerEnvio(host.janela);
  const voltaViewer = await lerRecepcao(viewer.janela);
  console.log('VOLTA  → host:', JSON.stringify(volta), '| viewer:', JSON.stringify(voltaViewer));

  console.log('> trocando para 1920x1080 ao vivo');
  await host.janela.selectOption('#qualidade', '1920x1080');
  await dormir(3500);
  const meio = await lerEnvio(host.janela);
  const meioViewer = await lerRecepcao(viewer.janela);
  console.log('MEIO   → host:', JSON.stringify(meio), '| viewer:', JSON.stringify(meioViewer));

  await host.app.close();
  await viewer.app.close();

  const ok =
    antes.largura === 2560 &&
    antesViewer.largura === 2560 &&
    depois.largura === 1280 &&
    depois.altura === 720 &&
    depoisViewer.largura === 1280 &&
    depois.marcador === 'mesma-conexao' &&
    depois.conexao === 'connected' &&
    volta.largura === 2560 &&
    voltaViewer.largura === 2560 &&
    Math.abs(meio.largura - 1920) <= 8 &&
    Math.abs(meioViewer.largura - 1920) <= 8 &&
    depoisViewer.ativo === true;

  console.log('\nRESULTADO AO VIVO:', ok ? 'APROVADO' : 'REPROVADO');
  process.exit(ok ? 0 : 1);
})().catch((erro) => {
  console.error('FALHA:', erro);
  process.exit(2);
});