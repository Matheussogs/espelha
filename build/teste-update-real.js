'use strict';

/* Ciclo completo de atualização numa cópia isolada:
   - extrai o binário 3.2.1
   - manda instalar a 3.2.2
   - confere versão final e se NÃO criou subpasta */

const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const BASE = path.join(RAIZ, '.teste', 'v321');
const PASTA = path.join(BASE, 'Espelha-win32-x64');
const ZIP = path.join(RAIZ, 'dist', 'Espelha-3.2.1-win64.zip');
const URL_ATUAL = 'https://github.com/Matheussogs/espelha/releases/download/v3.2.2/Espelha-3.2.2-win64.zip';
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

function limpar() {
  try {
    fs.rmSync(BASE, { recursive: true, force: true });
  } catch (_) {
    /* ignora */
  }
}

(async () => {
  limpar();
  fs.mkdirSync(BASE, { recursive: true });
  execFileSync('powershell.exe', [
    '-NoProfile',
    '-Command',
    `Expand-Archive -LiteralPath '${ZIP}' -DestinationPath '${BASE}' -Force`,
  ]);

  const antes = JSON.parse(fs.readFileSync(path.join(PASTA, 'resources', 'app', 'package.json'), 'utf8')).version;
  console.log('versão antes:', antes);

  const app = await _electron.launch({
    executablePath: path.join(PASTA, 'Espelha.exe'),
    args: [`--user-data-dir=${path.join(RAIZ, '.teste', 'v321-dados')}`],
    env: { ...process.env, ESPELHA_TESTE: '1' },
    timeout: 90000,
  });
  const janela = await app.firstWindow({ timeout: 90000 });
  await janela.waitForLoadState('domcontentloaded');

  const info = await janela.evaluate(() => window.api.verificarAtualizacao());
  console.log('detectou:', info.versao, '| nova?', info.nova);

  console.log('> disparando instalação (baixa ~151 MB e reinicia)');
  janela
    .evaluate((url) => window.api.instalarAtualizacao(url), URL_ATUAL)
    .catch(() => null);

  // espera o download + script (até 3 min)
  for (let i = 0; i < 36; i += 1) {
    await dormir(5000);
    let versao = null;
    try {
      versao = JSON.parse(fs.readFileSync(path.join(PASTA, 'resources', 'app', 'package.json'), 'utf8')).version;
    } catch (_) {
      /* arquivo em uso */
    }
    if (versao && versao !== antes) {
      console.log(`> arquivos trocados após ~${(i + 1) * 5}s (versão ${versao})`);
      break;
    }
  }

  const depois = JSON.parse(fs.readFileSync(path.join(PASTA, 'resources', 'app', 'package.json'), 'utf8')).version;
  const subpasta = fs.existsSync(path.join(PASTA, 'Espelha-win32-x64'));
  const arquivos = fs.readdirSync(PASTA).length;

  console.log('versão depois:', depois);
  console.log('criou subpasta Espelha-win32-x64?', subpasta);
  console.log('arquivos na pasta:', arquivos);

  try {
    execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Get-Process -Name Espelha -ErrorAction SilentlyContinue | Stop-Process -Force']);
  } catch (_) {
    /* ignora */
  }

  const ok = antes === '3.2.1' && depois === '3.2.2' && subpasta === false && arquivos > 50;
  console.log('\nRESULTADO UPDATE REAL:', ok ? 'APROVADO' : 'REPROVADO');
  process.exit(ok ? 0 : 1);
})().catch((e) => {
  console.error('FALHA:', e);
  process.exit(2);
});