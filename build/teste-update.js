'use strict';

/* Verifica a checagem de atualização no app real (versão atual = última). */

const path = require('node:path');
const fs = require('node:fs');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const EXECUTAVEL = require('electron');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const dados = path.join(RAIZ, '.teste', 'update-check');
  fs.mkdirSync(dados, { recursive: true });

  const app = await _electron.launch({
    executablePath: EXECUTAVEL,
    cwd: RAIZ,
    args: [RAIZ, `--user-data-dir=${dados}`, '--no-sandbox'],
    env: { ...process.env, ESPELHA_TESTE: '1' },
    timeout: 60000,
  });
  const janela = await app.firstWindow({ timeout: 60000 });
  janela.on('pageerror', (e) => console.log('[erro]', e.message));
  await janela.waitForLoadState('domcontentloaded');

  const versao = await janela.evaluate(() => window.api.appVersao());
  const info = await janela.evaluate(() => window.api.verificarAtualizacao());
  await dormir(2000);
  const botao = await janela.evaluate(() => {
    const b = document.getElementById('btn-update');
    return { oculto: b.classList.contains('oculto'), texto: b.textContent };
  });

  console.log('versão do app:', versao);
  console.log('github:', JSON.stringify(info));
  console.log('botão de update:', JSON.stringify(botao));

  await app.close();

  const ok =
    versao === '3.2.0' &&
    info.ok === true &&
    info.versao === '3.2.0' &&
    info.nova === false &&
    botao.oculto === true;

  console.log('\nRESULTADO UPDATE CHECK:', ok ? 'APROVADO' : 'REPROVADO');
  process.exit(ok ? 0 : 1);
})().catch((e) => {
  console.error('FALHA:', e);
  process.exit(2);
});