'use strict';

/* Migração: PC que já rodou versão antiga (config com "matheus") deve passar a
   usar a sala nova do build (CoachRafao). */

const path = require('node:path');
const fs = require('node:fs');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const EXECUTAVEL = require('electron');
const SAIDA = path.join(RAIZ, '.teste');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const dados = path.join(SAIDA, 'migracao');
  fs.mkdirSync(dados, { recursive: true });
  // config de versão antiga, sem semente
  fs.writeFileSync(
    path.join(dados, 'config.json'),
    JSON.stringify({ apelido: 'matheus', qualidade: 'original', bitrate: '30', ultimaSala: 'b8vs5h' }),
    'utf8'
  );

  const app = await _electron.launch({
    executablePath: EXECUTAVEL,
    cwd: RAIZ,
    args: [RAIZ, `--user-data-dir=${dados}`, '--no-sandbox'],
    timeout: 60000,
  });
  const janela = await app.firstWindow({ timeout: 60000 });
  await janela.waitForLoadState('domcontentloaded');
  await dormir(4000);

  const estado = await janela.evaluate(() => ({
    campo: document.getElementById('apelido').value,
    previa: document.getElementById('codigo-sala').textContent,
    servidor: window.__espelha ? window.__espelha.estado().host.codigo : null,
    texto: document.getElementById('estado').textContent,
  }));
  const configDepois = JSON.parse(fs.readFileSync(path.join(dados, 'config.json'), 'utf8'));
  console.log('estado:', JSON.stringify(estado));
  console.log('config migrada:', JSON.stringify(configDepois));

  await app.close();

  const ok =
    estado.campo === 'CoachRafao' &&
    estado.servidor === 'coachrafao' &&
    estado.previa === 'espelha://entrar/coachrafao' &&
    configDepois.semente === 'coachrafao-1' &&
    configDepois.ultimaSala === undefined;

  console.log('\nRESULTADO MIGRAÇÃO:', ok ? 'APROVADO' : 'REPROVADO');
  process.exit(ok ? 0 : 1);
})().catch((erro) => {
  console.error('FALHA:', erro);
  process.exit(2);
});