'use strict';

/* Valida o .exe 3.0: dois apps entram na sala única e transmitem sem código. */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const EXE = path.join(RAIZ, 'dist', 'Espelha-win32-x64', 'Espelha.exe');
const SAIDA = path.join(RAIZ, '.teste');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function abrir(nome) {
  const dados = path.join(SAIDA, nome + '-pkgunica');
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

const estado = (janela) =>
  janela.evaluate(() => ({
    texto: document.getElementById('estado').textContent,
    aba: document.querySelector('.aba.ativa')?.dataset.aba,
    papel: window.__espelha ? window.__espelha.depurar().papel : null,
    video: (() => {
      const v = document.getElementById('video');
      return v.srcObject ? `${v.videoWidth}x${v.videoHeight}` : null;
    })(),
    temCodigo: Boolean(document.getElementById('codigo-entrada') || document.getElementById('codigo-sala')),
  }));

(async () => {
  const cena = spawn(require('electron'), [path.join(__dirname, 'cena-pequena.js')], { cwd: RAIZ, stdio: 'ignore' });
  await dormir(2500);

  const host = await abrir('host');
  await dormir(4000);
  console.log('host:', JSON.stringify(await estado(host.janela)));

  const amigo = await abrir('amigo');
  await amigo.janela.waitForFunction(
    () => document.getElementById('estado').textContent.includes('aguardando o host compartilhar'),
    { timeout: 40000 }
  );
  console.log('amigo:', JSON.stringify(await estado(amigo.janela)));

  await host.janela.evaluate(() => document.querySelector('#btn-transmitir').click());
  await amigo.janela.waitForFunction(() => {
    const v = document.getElementById('video');
    return v && v.srcObject && v.videoWidth > 0;
  }, { timeout: 90000 });
  await dormir(2500);

  const hostFinal = await estado(host.janela);
  const amigoFinal = await estado(amigo.janela);
  console.log('host final:', JSON.stringify(hostFinal));
  console.log('amigo final:', JSON.stringify(amigoFinal));

  await host.app.close();
  await amigo.app.close();
  try {
    cena.kill();
  } catch (_) {
    /* ignora */
  }

  const ok =
    hostFinal.temCodigo === false &&
    amigoFinal.temCodigo === false &&
    Boolean(amigoFinal.video) &&
    amigoFinal.papel === 'espectador';

  console.log('\nRESULTADO PACOTE SALA ÚNICA:', ok ? 'APROVADO' : 'REPROVADO');
  process.exit(ok ? 0 : 1);
})().catch((erro) => {
  console.error('FALHA:', erro);
  process.exit(2);
});