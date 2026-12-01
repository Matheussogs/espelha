'use strict';

/* Sala única + os dois transmitindo ao mesmo tempo: mede as duas direções. */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const EXECUTAVEL = require('electron');
const SAIDA = path.join(RAIZ, '.teste');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function abrir(nome) {
  const dados = path.join(SAIDA, nome + '-biunica');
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

const medir = (janela, nomeEnvio, nomeRecebido) =>
  janela.evaluate(
    async ([envio, recebido]) => {
      const saida = { envio: null, recebido: null };
      const c1 = window[envio];
      if (c1 && c1.peerConnection) {
        const rel = await c1.peerConnection.getStats();
        let v = null;
        let codec = null;
        const mapa = new Map();
        rel.forEach((r) => mapa.set(r.id, r));
        for (const r of rel.values()) {
          if (r.type === 'outbound-rtp' && r.kind === 'video') v = r;
        }
        if (v && v.codecId) codec = mapa.get(v.codecId);
        if (v) {
          saida.envio = {
            bytes: v.bytesSent,
            frames: v.framesEncoded,
            fps: v.framesPerSecond || 0,
            resolucao: `${v.frameWidth}x${v.frameHeight}`,
            lim: v.qualityLimitationReason || null,
            codec: codec ? codec.mimeType : null,
            hardware: v.powerEfficientEncoder === true,
          };
        }
      }
      const c2 = window[recebido];
      if (c2 && c2.peerConnection) {
        const rel2 = await c2.peerConnection.getStats();
        let v = null;
        for (const r of rel2.values()) {
          if (r.type === 'inbound-rtp' && r.kind === 'video') v = r;
        }
        if (v) {
          saida.recebido = {
            bytes: v.bytesReceived,
            frames: v.framesDecoded,
            fps: v.framesPerSecond || 0,
            resolucao: `${v.frameWidth}x${v.frameHeight}`,
            perdidos: v.packetsLost || 0,
            recebidos: v.packetsReceived || 0,
          };
        }
      }
      return saida;
    },
    [nomeEnvio, nomeRecebido]
  );

const taxa = (a, b, campo, s) => (a && b && a[campo] != null && b[campo] != null ? ((b[campo] - a[campo]) * 8) / s / 1e6 : 0);

(async () => {
  const cena = spawn(EXECUTAVEL, [path.join(__dirname, 'cena-secundaria.js')], { cwd: RAIZ, stdio: 'ignore' });
  await dormir(2500);

  const host = await abrir('host');
  await dormir(3500);
  const amigo = await abrir('amigo');
  await amigo.janela.waitForFunction(
    () => document.getElementById('estado').textContent.includes('aguardando o host compartilhar'),
    { timeout: 40000 }
  );

  console.log('> host compartilha');
  await host.janela.evaluate(() => document.querySelector('#btn-transmitir').click());
  await amigo.janela.waitForFunction(() => {
    const v = document.getElementById('video');
    return v && v.srcObject && v.videoWidth > 0;
  }, { timeout: 70000 });

  console.log('> amigo compartilha também (em paralelo)');
  await amigo.janela.evaluate(() => {
    const aba = document.querySelector('.aba.ativa')?.dataset.aba;
    document.querySelector(aba === 'assistir' ? '#btn-compartilhar-2' : '#btn-transmitir').click();
  });
  await host.janela.waitForFunction(() => {
    const v = document.getElementById('preview-remoto');
    return v && v.srcObject && v.videoWidth > 0;
  }, { timeout: 70000 });

  await dormir(6000);
  const h1 = await medir(host.janela, '__chamada', '__chamadaRemota');
  const a1 = await medir(amigo.janela, '__chamadaEnvio', '__chamadaViewer');
  await dormir(12000);
  const h2 = await medir(host.janela, '__chamada', '__chamadaRemoto');
  const a2 = await medir(amigo.janela, '__chamadaEnvio', '__chamadaViewer');

  const resumo = (rotulo, de, para) => {
    const fpsEnv = de.envio && para.envio ? (para.envio.frames - de.envio.frames) / 12 : 0;
    const fpsRec = de.recebido && para.recebido ? (para.recebido.frames - de.recebido.frames) / 12 : 0;
    const subida = taxa(de.envio, para.envio, 'bytes', 12);
    const descida = taxa(de.recebido, para.recebido, 'bytes', 12);
    const perdidos = para.recebido ? para.recebido.perdidos : 0;
    const recebidos = para.recebido ? para.recebido.recebidos : 0;
    console.log(`\n== ${rotulo} ==`);
    console.log(`envio:  ${para.envio ? para.envio.resolucao : '-'} · ${fpsEnv.toFixed(1)} fps · ${subida.toFixed(1)} Mbps · ${para.envio ? para.envio.lim : '-'} · ${para.envio && para.envio.codec} · hw=${para.envio ? para.envio.hardware : '-'}`);
    console.log(`recebe: ${para.recebido ? para.recebido.resolucao : '-'} · ${fpsRec.toFixed(1)} fps · ${descida.toFixed(1)} Mbps · perda ${recebidos ? ((perdidos / (perdidos + recebidos)) * 100).toFixed(1) : '0'}%`);
    return { fpsEnv, fpsRec };
  };

  const rh = resumo('HOST', h1, h2);
  const ra = resumo('AMIGO', a1, a2);

  const videoAmigo = await amigo.janela.evaluate(() => {
    const v = document.getElementById('video');
    const p = document.getElementById('preview-remoto');
    return {
      assistir: v.srcObject ? `${v.videoWidth}x${v.videoHeight}` : null,
      transmitir: p && p.srcObject ? `${p.videoWidth}x${p.videoHeight}` : null,
    };
  });
  const previewHost = await host.janela.evaluate(() => {
    const v = document.getElementById('preview-remoto');
    return `${v.videoWidth}x${v.videoHeight}`;
  });
  console.log(`\ntelas: amigo vê ${videoAmigo} · host vê ${previewHost}`);

  await host.app.close();
  await amigo.app.close();
  try {
    cena.kill();
  } catch (_) {
    /* ignora */
  }

  const ok =
    rh.fpsEnv > 0 && ra.fpsEnv > 0 &&
    Boolean(videoAmigo.assistir) &&
    Boolean(videoAmigo.transmitir) &&
    Boolean(previewHost);

  console.log('\nRESULTADO BIDIRECIONAL SALA ÚNICA:', ok ? 'APROVADO' : 'REPROVADO');
  process.exit(ok ? 0 : 1);
})().catch((erro) => {
  console.error('FALHA:', erro);
  process.exit(2);
});