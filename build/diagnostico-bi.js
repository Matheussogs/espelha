'use strict';

const path = require('node:path');
const fs = require('node:fs');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const EXECUTAVEL = require('electron');
const SAIDA = path.join(RAIZ, '.teste');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function abrir(nome) {
  const dados = path.join(SAIDA, nome + '-diag');
  fs.mkdirSync(dados, { recursive: true });
  fs.writeFileSync(
    path.join(dados, 'config.json'),
    JSON.stringify({ apelido: 'diagbi', nome: 'diagbi', semente: 'coachrafao-1', qualidade: 'original', bitrate: '30' }),
    'utf8'
  );
  const app = await _electron.launch({
    executablePath: EXECUTAVEL,
    cwd: RAIZ,
    args: [RAIZ, `--user-data-dir=${dados}`, '--no-sandbox'],
    env: { ...process.env, ESPELHA_TESTE: '1' },
    timeout: 60000,
  });
  const janela = await app.firstWindow({ timeout: 60000 });
  janela.on('pageerror', (e) => console.log(`[${nome}:erro]`, e.message));
  janela.on('console', (m) => {
    const t = m.text();
    if (t.includes('[sala]') || t.includes('[espectador]')) console.log(`[${nome}]`, t);
  });
  await janela.waitForLoadState('domcontentloaded');
  return { app, janela };
}

const estado = (janela) =>
  janela.evaluate(() => ({
    texto: document.getElementById('estado').textContent,
    aba: document.querySelector('.aba.ativa')?.dataset.aba,
    perfil: window.__espelha ? window.__espelha.estado() : null, depurar: window.__espelha ? window.__espelha.depurar() : null,
    visivel: document.visibilityState,
  }));

(async () => {
  const host = await abrir('host');
  for (let i = 0; i < 6; i += 1) {
    await dormir(1500);
    console.log(`host +${(i + 1) * 1.5}s:`, JSON.stringify(await estado(host.janela)));
  }
  const amigo = await abrir('amigo');
  for (let i = 0; i < 12; i += 1) {
    await dormir(2000);
    console.log(`amigo +${(i + 1) * 2}s:`, JSON.stringify(await estado(amigo.janela)));
    console.log(`   host:`, JSON.stringify(await estado(host.janela)));
  }
  await host.app.close();
  await amigo.app.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});