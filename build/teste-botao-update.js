'use strict';

/* Roda o binário 3.2.0 e confirma se ele detecta a 3.2.1 (botão aparece). */

const path = require('node:path');
const fs = require('node:fs');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const EXE = path.join(RAIZ, '.teste', 'v320', 'Espelha-win32-x64', 'Espelha.exe');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  if (!fs.existsSync(EXE)) {
    console.error('binário 3.2.0 ausente');
    process.exit(2);
  }
  const dados = path.join(RAIZ, '.teste', 'v320-dados');
  fs.mkdirSync(dados, { recursive: true });

  const app = await _electron.launch({
    executablePath: EXE,
    args: [`--user-data-dir=${dados}`],
    env: { ...process.env, ESPELHA_TESTE: '1' },
    timeout: 90000,
  });
  const janela = await app.firstWindow({ timeout: 90000 });
  janela.on('pageerror', (e) => console.log('[erro]', e.message));
  await janela.waitForLoadState('domcontentloaded');

  const versao = await janela.evaluate(() => window.api.appVersao());
  const info = await janela.evaluate(() => window.api.verificarAtualizacao());
  console.log('versão instalada:', versao);
  console.log('github latest:', info.versao, '| nova?', info.nova, '| zip?', Boolean(info.zip));

  // espera a checagem automática do boot
  await dormir(4000);
  const botao = await janela.evaluate(() => {
    const b = document.getElementById('btn-update');
    return {
      oculto: b.classList.contains('oculto'),
      visivel: b.offsetWidth > 0 && getComputedStyle(b).display !== 'none',
      texto: b.textContent,
    };
  });
  console.log('botão:', JSON.stringify(botao));

  await app.close();

  const ok = versao === '3.2.0' && info.nova === true && botao.oculto === false && botao.texto.includes('3.2.1');
  console.log('\nRESULTADO BOTÃO DE UPDATE:', ok ? 'APROVADO' : 'REPROVADO');
  process.exit(ok ? 0 : 1);
})().catch((e) => {
  console.error('FALHA:', e);
  process.exit(2);
});