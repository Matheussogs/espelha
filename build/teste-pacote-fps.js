'use strict';

/* Valida o .exe final: código da sala, vídeo 2K e troca de FPS ao vivo. */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const EXE = path.join(RAIZ, 'dist', 'Espelha-win32-x64', 'Espelha.exe');
const SAIDA = path.join(RAIZ, '.teste');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function abrir(nome) {
  const dados = path.join(SAIDA, nome + '-pkgfps');
  fs.mkdirSync(dados, { recursive: true });
  fs.rmSync(path.join(dados, 'config.json'), { force: true });
  const app = await _electron.launch({
    executablePath: EXE,
    args: [`--user-data-dir=${dados}`],
    env: { ...process.env, ESPELHA_TESTE: '1' },
    timeout: 90000,
  });
  const janela = await app.firstWindow({ timeout: 90000 });
  janela.on('pageerror', (e) => console.log(`[${nome}:erro]`, e.message));
  await janela.waitForLoadState('domcontentloaded');
  return { app, janela };
}

const envio = (janela) =>
  janela.evaluate(async () => {
    const c = window.__chamada;
    if (!c || !c.peerConnection) return null;
    const rel = await c.peerConnection.getStats();
    let v = null;
    rel.forEach((r) => {
      if (r.type === 'outbound-rtp' && r.kind === 'video') v = r;
    });
    return v ? { frames: v.framesEncoded } : null;
  });

(async () => {
  const cena = spawn(require('electron'), [path.join(__dirname, 'cena-pequena.js')], { cwd: RAIZ, stdio: 'ignore' });
  await dormir(2500);

  const host = await abrir('host');
  await host.janela.evaluate(() => document.querySelector('#btn-transmitir').click());
  await host.janela.waitForFunction(
    () => /^[A-Z0-9]{6}$/.test(document.getElementById('codigo-sala').textContent.trim()),
    { timeout: 60000 }
  );
  const codigo = (await host.janela.textContent('#codigo-sala')).trim();
  console.log('código no app empacotado:', codigo);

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
  }, { timeout: 90000 });

  const resolucao = await amigo.janela.evaluate(() => {
    const v = document.getElementById('video');
    return `${v.videoWidth}x${v.videoHeight}`;
  });
  console.log('vídeo no espectador:', resolucao);

  await dormir(4000);
  const a = await envio(host.janela);
  await dormir(6000);
  const b = await envio(host.janela);
  const fps60 = (b.frames - a.frames) / 6;

  await host.janela.evaluate(() => {
    const s = document.getElementById('fps');
    s.value = '30';
    s.dispatchEvent(new Event('change'));
  });
  await dormir(4000);
  const c1 = await envio(host.janela);
  await dormir(6000);
  const c2 = await envio(host.janela);
  const fps30 = (c2.frames - c1.frames) / 6;
  console.log(`fps 60 → ${fps60.toFixed(1)} | fps 30 → ${fps30.toFixed(1)}`);

  await host.app.close();
  await amigo.app.close();
  try {
    cena.kill();
  } catch (_) {
    /* ignora */
  }

  const ok = resolucao === '2560x1440' && fps60 >= 40 && fps30 >= 24 && fps30 <= 36;
  console.log('\nRESULTADO PACOTE 2.0:', ok ? 'APROVADO' : 'REPROVADO');
  process.exit(ok ? 0 : 1);
})().catch((erro) => {
  console.error('FALHA:', erro);
  process.exit(2);
});