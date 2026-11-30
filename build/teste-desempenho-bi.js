'use strict';

/* Mede as duas direções ao mesmo tempo: fps, bitrate, limitação e perda.
   Roda com janelas invisíveis (ESPELHA_TESTE=1). */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const EXECUTAVEL = require('electron');
const SAIDA = path.join(RAIZ, '.teste');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function abrir(nome) {
  const dados = path.join(SAIDA, nome + '-perfbi');
  fs.mkdirSync(dados, { recursive: true });
  fs.writeFileSync(
    path.join(dados, 'config.json'),
    JSON.stringify({
      apelido: 'perfbi',
      nome: 'perfbi',
      semente: 'coachrafao-1',
      qualidade: 'original',
      bitrate: '30',
    }),
    'utf8'
  );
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

/* lê os dois lados: envio (sua tela) e recebimento (tela do outro) */
const medir = (janela, nomeEnvio, nomeRecebido) =>
  janela.evaluate(
    async ([envio, recebido]) => {
      const saida = { envio: null, recebido: null };
      const alvoEnvio = window[envio];
      if (alvoEnvio && alvoEnvio.peerConnection) {
        const rel = await alvoEnvio.peerConnection.getStats();
        let video = null;
        let codec = null;
        const mapa = new Map();
        rel.forEach((r) => mapa.set(r.id, r));
        for (const r of rel.values()) {
          if (r.type === 'outbound-rtp' && r.kind === 'video') video = r;
        }
        if (video && video.codecId) codec = mapa.get(video.codecId);
        if (video) {
          saida.envio = {
            bytes: video.bytesSent,
            frames: video.framesEncoded,
            fps: video.framesPerSecond || 0,
            resolucao: `${video.frameWidth}x${video.frameHeight}`,
            limitacao: video.qualityLimitationReason || null,
            codec: codec ? codec.mimeType : null,
            hardware: video.powerEfficientEncoder === true,
          };
        }
      }
      const alvoRecebido = window[recebido];
      if (alvoRecebido && alvoRecebido.peerConnection) {
        const rel2 = await alvoRecebido.peerConnection.getStats();
        let video = null;
        for (const r of rel2.values()) {
          if (r.type === 'inbound-rtp' && r.kind === 'video') video = r;
        }
        if (video) {
          saida.recebido = {
            bytes: video.bytesReceived,
            frames: video.framesDecoded,
            fps: video.framesPerSecond || 0,
            resolucao: `${video.frameWidth}x${video.frameHeight}`,
            perdidos: video.packetsLost || 0,
            recebidos: video.packetsReceived || 0,
          };
        }
      }
      return saida;
    },
    [nomeEnvio, nomeRecebido]
  );

const taxa = (a, b, campo, segundos) =>
  a && b && a[campo] != null && b[campo] != null ? ((b[campo] - a[campo]) * 8) / segundos / 1e6 : 0;

(async () => {
  // movimento de verdade na tela para o encoder (janelinha no canto)
  const cena = spawn(EXECUTAVEL, [path.join(__dirname, 'cena-pequena.js')], { cwd: RAIZ, stdio: 'ignore' });
  await dormir(2500);

  const host = await abrir('host');
  await dormir(3000);
  const amigo = await abrir('amigo');
  await amigo.janela.waitForFunction(
    () => document.getElementById('estado').textContent.includes('aguardando o host compartilhar'),
    { timeout: 30000 }
  );

  await host.janela.evaluate(() => document.querySelector('#btn-transmitir').click());
  await amigo.janela.waitForFunction(() => {
    const v = document.getElementById('video');
    return v && v.srcObject && v.videoWidth > 0;
  }, { timeout: 70000 });

  const abaAmigo = await amigo.janela.evaluate(() => document.querySelector('.aba.ativa')?.dataset.aba);
  await amigo.janela.evaluate((sel) => document.querySelector(sel).click(), abaAmigo === 'assistir' ? '#btn-compartilhar-2' : '#btn-transmitir');
  await host.janela.waitForFunction(() => {
    const v = document.getElementById('preview-remoto');
    return v && v.srcObject && v.videoWidth > 0;
  }, { timeout: 70000 });

  console.log('> os dois estão enviando; medindo 12s');
  await dormir(5000);

  const h1 = await medir(host.janela, '__chamada', '__chamadaRemota');
  const a1 = await medir(amigo.janela, '__chamadaEnvio', '__chamadaViewer');
  await dormir(12000);
  const h2 = await medir(host.janela, '__chamada', '__chamadaRemota');
  const a2 = await medir(amigo.janela, '__chamadaEnvio', '__chamadaViewer');

  const resumo = (rotulo, de, para) => {
    const fpsEnv = de.envio && para.envio ? (para.envio.frames - de.envio.frames) / 12 : 0;
    const fpsRec = de.recebido && para.recebido ? (para.recebido.frames - de.recebido.frames) / 12 : 0;
    const subida = taxa(de.envio, para.envio, 'bytes', 12);
    const descida = taxa(de.recebido, para.recebido, 'bytes', 12);
    const perdidos = para.recebido ? para.recebido.perdidos : 0;
    const recebidos = para.recebido ? para.recebido.recebidos : 0;
    console.log(`\n== ${rotulo} ==`);
    console.log(`envio:   ${para.envio ? para.envio.resolucao : '-'} · ${fpsEnv.toFixed(1)} fps · ${subida.toFixed(1)} Mbps · ${para.envio ? para.envio.limitacao : '-'} · ${para.envio && para.envio.codec} · hardware=${para.envio ? para.envio.hardware : '-'}`);
    console.log(`recebe:  ${para.recebido ? para.recebido.resolucao : '-'} · ${fpsRec.toFixed(1)} fps · ${descida.toFixed(1)} Mbps · perda ${recebidos ? ((perdidos / (perdidos + recebidos)) * 100).toFixed(1) : '0'}%`);
    return { fpsEnv, fpsRec, subida, descida };
  };

  const rh = resumo('HOST (tua máquina)', h1, h2);
  const ra = resumo('AMIGO', a1, a2);

  await host.app.close();
    await amigo.app.close();
    try {
      cena.kill();
    } catch (_) {
      /* ignora */
    }

  const ok =
    rh.fpsEnv >= 45 && rh.fpsRec >= 45 && ra.fpsEnv >= 45 && ra.fpsRec >= 45;

  console.log('\nRESULTADO BIDIRECIONAL 2K60:', ok ? 'APROVADO' : 'REPROVADO');
  console.log(`host env ${rh.fpsEnv.toFixed(1)} / rec ${rh.fpsRec.toFixed(1)} | amigo env ${ra.fpsEnv.toFixed(1)} / rec ${ra.fpsRec.toFixed(1)}`);
  process.exit(ok ? 0 : 1);
})().catch((erro) => {
  console.error('FALHA:', erro);
  process.exit(2);
});