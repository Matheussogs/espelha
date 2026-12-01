'use strict';

/* Sala única sem código: primeiro que abre é host; o outro entra como
   espectador sozinho; host compartilha e a imagem aparece. Depois o
   espectador assume a sala (cessão) e transmite. Tudo invisível. */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const EXECUTAVEL = require('electron');
const SAIDA = path.join(RAIZ, '.teste');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function abrir(nome) {
  const dados = path.join(SAIDA, nome + '-unica');
  fs.mkdirSync(dados, { recursive: true });
  fs.rmSync(path.join(dados, 'config.json'), { force: true });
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
    papel: window.__espelha ? window.__espelha.depurar().papel : null,
    video: (() => {
      const v = document.getElementById('video');
      return v.srcObject ? `${v.videoWidth}x${v.videoHeight}` : null;
    })(),
  }));

(async () => {
  const cena = spawn(EXECUTAVEL, [path.join(__dirname, 'cena-pequena.js')], { cwd: RAIZ, stdio: 'ignore' });
  await dormir(2500);

  const host = await abrir('host');
  await dormir(3500);
  console.log('host:', JSON.stringify(await estado(host.janela)));

  const amigo = await abrir('amigo');
  await amigo.janela.waitForFunction(
    () => document.getElementById('estado').textContent.includes('aguardando o host compartilhar'),
    { timeout: 30000 }
  );
  console.log('amigo (zero cliques):', JSON.stringify(await estado(amigo.janela)));

  console.log('> host compartilha');
  await host.janela.evaluate(() => document.querySelector('#btn-transmitir').click());
  await amigo.janela.waitForFunction(() => {
    const v = document.getElementById('video');
    return v && v.srcObject && v.videoWidth > 0;
  }, { timeout: 70000 });
  console.log('amigo vendo:', JSON.stringify(await estado(amigo.janela)));

  console.log('> host para; amigo assume a sala e transmite');
  await host.janela.evaluate(() => document.querySelector('#btn-parar').click());
  await dormir(2500);
  await amigo.janela.evaluate(() => {
    const aba = document.querySelector('.aba.ativa')?.dataset.aba;
    document.querySelector(aba === 'assistir' ? '#btn-compartilhar-2' : '#btn-transmitir').click();
  });

  await host.janela.waitForFunction(() => {
    const v = document.getElementById('video');
    return v && v.srcObject && v.videoWidth > 0;
  }, { timeout: 70000 }).catch(() => {});

  await dormir(3000);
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
    amigoFinal.video === '2560x1440' ||
    hostFinal.video === '2560x1440';

  console.log('\nRESULTADO SALA ÚNICA:', ok ? 'APROVADO' : 'REPROVADO');
  process.exit(ok ? 0 : 1);
})().catch((erro) => {
  console.error('FALHA:', erro);
  process.exit(2);
});