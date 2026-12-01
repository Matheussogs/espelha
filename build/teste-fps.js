'use strict';

/* Fluxo por código + FPS ao vivo (60 → 30 → 60). Janelas invisíveis. */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const EXECUTAVEL = require('electron');
const SAIDA = path.join(RAIZ, '.teste');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function abrir(nome) {
  const dados = path.join(SAIDA, nome + '-fps');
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

const envio = (janela) =>
  janela.evaluate(async () => {
    const chamada = window.__chamada;
    if (!chamada || !chamada.peerConnection) return null;
    const rel = await chamada.peerConnection.getStats();
    let v = null;
    rel.forEach((r) => {
      if (r.type === 'outbound-rtp' && r.kind === 'video') v = r;
    });
    return v ? { frames: v.framesEncoded, fps: v.framesPerSecond || 0, lim: v.qualityLimitationReason } : null;
  });

(async () => {
  const cena = spawn(EXECUTAVEL, [path.join(__dirname, 'cena-pequena.js')], { cwd: RAIZ, stdio: 'ignore' });
  await dormir(2500);

  const host = await abrir('host');
  await host.janela.evaluate(() => document.querySelector('#btn-transmitir').click());
  await host.janela.waitForFunction(
    () => /^[A-Z0-9]{6}$/.test(document.getElementById('codigo-sala').textContent.trim()),
    { timeout: 45000 }
  );
  const codigo = (await host.janela.textContent('#codigo-sala')).trim();
  console.log('código:', codigo);

  const amigo = await abrir('amigo');
  await amigo.janela.evaluate((c) => {
    document.querySelector('.aba[data-aba="assistir"]').click();
    const campo = document.getElementById('codigo-entrada');
    campo.value = c;
    campo.dispatchEvent(new Event('input'));
    document.querySelector('#btn-conectar').click();
  }, codigo.toLowerCase());

  await amigo.janela.waitForFunction(() => {
    const v = document.getElementById('video');
    return v && v.srcObject && v.videoWidth > 0;
  }, { timeout: 60000 });
  console.log('espectador conectado pelo código');

  await dormir(6000);
  const a1 = await envio(host.janela);
  await dormir(8000);
  const a2 = await envio(host.janela);
  const fps60 = (a2.frames - a1.frames) / 8;
  console.log(`60 fps → ${fps60.toFixed(1)} fps (limitação: ${a2.lim})`);

  console.log('> trocando para 30 fps ao vivo');
  await host.janela.evaluate(() => {
    const s = document.getElementById('fps');
    s.value = '30';
    s.dispatchEvent(new Event('change'));
  });
  await dormir(5000);
  const b1 = await envio(host.janela);
  await dormir(8000);
  const b2 = await envio(host.janela);
  const fps30 = (b2.frames - b1.frames) / 8;
  console.log(`30 fps → ${fps30.toFixed(1)} fps (limitação: ${b2.lim})`);

  console.log('> voltando para 60 fps');
  await host.janela.evaluate(() => {
    const s = document.getElementById('fps');
    s.value = '60';
    s.dispatchEvent(new Event('change'));
  });
  await dormir(5000);
  const c1 = await envio(host.janela);
  await dormir(8000);
  const c2 = await envio(host.janela);
  const fps60b = (c2.frames - c1.frames) / 8;
  console.log(`60 fps (volta) → ${fps60b.toFixed(1)} fps`);

  const recebido = await amigo.janela.evaluate(() => {
    const v = document.getElementById('video');
    return `${v.videoWidth}x${v.videoHeight}`;
  });
  console.log('espectador recebendo:', recebido);

  await host.app.close();
  await amigo.app.close();
  try {
    cena.kill();
  } catch (_) {
    /* ignora */
  }

  const ok = fps60 >= 45 && fps30 >= 25 && fps30 <= 36 && fps60b >= 45 && recebido.startsWith('2560');
  console.log('\nRESULTADO FPS + CÓDIGO:', ok ? 'APROVADO' : 'REPROVADO');
  process.exit(ok ? 0 : 1);
})().catch((erro) => {
  console.error('FALHA:', erro);
  process.exit(2);
});