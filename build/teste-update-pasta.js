'use strict';

/* Ciclo real: 3.2.9 (pasta antiga) → 3.3.0 (pasta nova), via HTTP local.
   Confere versão nova, exe e remoção automática da pasta antiga. */

const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const BASE = path.join(RAIZ, '.teste', 'up');
const ANTIGA = path.join(BASE, 'Espelha-win32-x64');
const NOVA = path.join(BASE, 'Espelha-3.3.0');
const ZIP_ANTIGO = path.join(RAIZ, 'dist', 'Espelha-3.2.9-win64.zip');
const URL_NOVA = 'http://127.0.0.1:8123/Espelha-3.3.0-win64.zip';
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

const versaoEm = (pasta) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(pasta, 'resources', 'app', 'package.json'), 'utf8')).version;
  } catch (_) {
    return null;
  }
};

(async () => {
  fs.rmSync(BASE, { recursive: true, force: true });
  fs.mkdirSync(BASE, { recursive: true });
  execFileSync('powershell.exe', [
    '-NoProfile',
    '-Command',
    `Expand-Archive -LiteralPath '${ZIP_ANTIGO}' -DestinationPath '${BASE}' -Force`,
  ]);
  console.log('versão da pasta antiga:', versaoEm(ANTIGA));

  const app = await _electron.launch({
    executablePath: path.join(ANTIGA, 'Espelha.exe'),
    args: [`--user-data-dir=${path.join(BASE, 'dados')}`],
    env: { ...process.env, ESPELHA_TESTE: '1' },
    timeout: 90000,
  });
  const janela = await app.firstWindow({ timeout: 90000 });
  await janela.waitForLoadState('domcontentloaded');

  console.log('> instalando 3.3.0 de', URL_NOVA);
  const retorno = await janela
    .evaluate((url) => window.api.instalarAtualizacao(url), URL_NOVA)
    .catch((e) => ({ erroPagina: String(e.message || e) }));
  console.log('retorno:', JSON.stringify(retorno));

  let versaoNova = null;
  for (let i = 0; i < 40; i += 1) {
    await dormir(3000);
    versaoNova = versaoEm(NOVA);
    if (versaoNova) break;
  }
  console.log('versão na pasta nova:', versaoNova);

  // o app novo roda e limpa a pasta antiga em ~5s após abrir
  await dormir(30000);
  const novaExiste = fs.existsSync(path.join(NOVA, 'Espelha.exe'));
  const antigaExiste = fs.existsSync(ANTIGA);
  const sobras = fs.readdirSync(BASE);

  console.log('exe na pasta nova:', novaExiste);
  console.log('pasta antiga removida:', !antigaExiste);
  console.log('conteúdo do diretório:', sobras.join(', '));

  try {
    execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Get-Process -Name Espelha -ErrorAction SilentlyContinue | Stop-Process -Force']);
  } catch (_) {
    /* ignora */
  }

  const ok = versaoNova === '3.3.0' && novaExiste === true && antigaExiste === false;
  console.log('\nRESULTADO UPDATER AUTOMÁTICO:', ok ? 'APROVADO' : 'REPROVADO');
  process.exit(ok ? 0 : 1);
})().catch((e) => {
  console.error('FALHA:', e);
  process.exit(2);
});