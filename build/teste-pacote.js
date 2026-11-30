'use strict';

/* Testa o executável empacotado (dist/Espelha-win32-x64/Espelha.exe):
   abre duas instâncias, transmite e confere vídeo + áudio chegando. */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const EXE = path.join(RAIZ, 'dist', 'Espelha-win32-x64', 'Espelha.exe');
const SAIDA = path.join(RAIZ, '.teste');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

if (!fs.existsSync(EXE)) {
  console.error('executável não encontrado:', EXE);
  process.exit(2);
}

async function abrir(nome) {
  const dados = path.join(SAIDA, nome + '-pacote');
  fs.mkdirSync(dados, { recursive: true });
  const app = await _electron.launch({
    executablePath: EXE,
    args: [`--user-data-dir=${dados}`],
    timeout: 90000,
  });
  const janela = await app.firstWindow({ timeout: 90000 });
  janela.on('pageerror', (e) => console.log(`[${nome}:erro]`, e.message));
  await janela.waitForLoadState('domcontentloaded');
  return { app, janela };
}

(async () => {
  const som = spawn(require('electron'), [path.join(__dirname, 'som.js')], { cwd: RAIZ, stdio: 'ignore' });

  const host = await abrir('host');
  const viewer = await abrir('viewer');

  const telas = await host.janela.evaluate(async () => {
    const lista = document.querySelectorAll('#lista-telas .tela-item');
    return lista.length;
  });
  console.log('miniaturas de tela listadas:', telas);

  await host.janela.click('#btn-transmitir');
  await host.janela.waitForFunction(
    () => Boolean(window.__espelha && window.__espelha.estado().host.codigo),
    { timeout: 60000 }
  );
  const codigo = await host.janela.evaluate(() => window.__espelha.estado().host.codigo);

  await viewer.janela.click('.aba[data-aba="assistir"]');
  await viewer.janela.fill('#codigo-entrada', codigo.toLowerCase());
  await viewer.janela.click('#btn-conectar');
  await viewer.janela.waitForFunction(() => {
    const v = document.getElementById('video');
    return v && v.srcObject && v.videoWidth > 0;
  }, { timeout: 60000 });
  await dormir(3500);

  const resultado = await viewer.janela.evaluate(() => {
    const v = document.getElementById('video');
    const s = v.srcObject;
    return {
      resolucao: `${v.videoWidth}×${v.videoHeight}`,
      pausado: v.paused,
      trilhas: s.getTracks().map((t) => `${t.kind}:${t.readyState}`),
      fps: document.getElementById('stat-fps').textContent,
      taxa: document.getElementById('stat-taxa').textContent,
      selo: !document.getElementById('selo-vivo').classList.contains('oculto'),
    };
  });
  console.log('espectador no app empacotado:', JSON.stringify(resultado));

  await host.app.close();
  await viewer.app.close();
  try { som.kill(); } catch (_) {}

  const ok =
    resultado.resolucao === '2560×1440' &&
    resultado.pausado === false &&
    resultado.trilhas.includes('video:live') &&
    resultado.trilhas.includes('audio:live');

  console.log('\nRESULTADO PACOTE:', ok ? 'APROVADO' : 'REPROVADO');
  process.exit(ok ? 0 : 1);
})().catch((erro) => {
  console.error('FALHA:', erro);
  process.exit(2);
});