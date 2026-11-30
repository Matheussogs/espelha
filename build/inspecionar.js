'use strict';

const path = require('node:path');
const fs = require('node:fs');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const EXECUTAVEL = require('electron');
const SAIDA = path.join(RAIZ, '.teste');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const dados = path.join(SAIDA, 'inspecao');
  fs.mkdirSync(dados, { recursive: true });
  const app = await _electron.launch({
    executablePath: EXECUTAVEL,
    cwd: RAIZ,
    args: [RAIZ, `--user-data-dir=${dados}`, '--no-sandbox'],
    timeout: 60000,
  });
  const janela = await app.firstWindow({ timeout: 60000 });
  janela.on('console', (m) => console.log('[console]', m.text()));
  await janela.waitForLoadState('domcontentloaded');
  await dormir(1200);

  await janela.screenshot({ path: path.join(SAIDA, 'tela-transmitir.png') });

  await janela.click('#btn-transmitir');
  await janela.waitForFunction(
    () => Boolean(window.__espelha && window.__espelha.estado().host.codigo),
    { timeout: 45000 }
  );
  await dormir(1500);

  const audio = await janela.evaluate(async () => {
    const s = window.__streamLocal;
    const t = s && s.getAudioTracks()[0];
    const dispositivos = await navigator.mediaDevices.enumerateDevices();
    return {
      temTrack: Boolean(t),
      settings: t ? t.getSettings() : null,
      constraints: t ? t.getConstraints() : null,
      dispositivos: dispositivos.map((d) => `${d.kind}: ${d.label || '(sem nome)'}`),
    };
  });
  console.log('AUDIO:', JSON.stringify(audio, null, 2));

  await janela.screenshot({ path: path.join(SAIDA, 'tela-transmitindo.png') });

  await janela.click('.aba[data-aba="assistir"]');
  await dormir(400);
  await janela.screenshot({ path: path.join(SAIDA, 'tela-assistir.png') });

  await app.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});