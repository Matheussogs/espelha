'use strict';

/* Os dois compartilhando ao mesmo tempo: host vê o espectador e espectador vê
   o host, simultaneamente, na mesma sala. */

const path = require('node:path');
const fs = require('node:fs');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const EXECUTAVEL = require('electron');
const SAIDA = path.join(RAIZ, '.teste');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function abrir(nome) {
  const dados = path.join(SAIDA, nome + '-bi');
  fs.mkdirSync(dados, { recursive: true });
  fs.writeFileSync(
    path.join(dados, 'config.json'),
    JSON.stringify({ apelido: 'bidirecional', nome: 'Bidirecional', semente: 'coachrafao-1', qualidade: 'original', bitrate: '20' }),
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
  await janela.waitForLoadState('domcontentloaded');
  return { app, janela };
}

const ler = (janela) =>
  janela.evaluate(() => {
    const remoto = document.getElementById('video');
    const local = document.getElementById('video-local');
    return {
      remoto: remoto && remoto.srcObject ? `${remoto.videoWidth}x${remoto.videoHeight}` : null,
      local: local && local.srcObject ? `${local.videoWidth}x${local.videoHeight}` : null,
      aba: document.querySelector('.aba.ativa')?.dataset.aba,
      texto: document.getElementById('estado').textContent,
    };
  });

const lerHost = (janela) =>
  janela.evaluate(() => {
    const rem = document.getElementById('preview-remoto');
    const prev = document.getElementById('preview-host');
    return {
      remoto: rem && rem.srcObject ? `${rem.videoWidth}x${rem.videoHeight}` : null,
      meu: prev && prev.srcObject ? `${prev.videoWidth}x${prev.videoHeight}` : null,
      texto: document.getElementById('estado').textContent,
    };
  });

(async () => {
  const host = await abrir('host');
  await dormir(3500);
  console.log('host:', JSON.stringify(await lerHost(host.janela)));

  const amigo = await abrir('amigo');
  await amigo.janela.waitForFunction(
    () => document.getElementById('estado').textContent.includes('aguardando o host compartilhar'),
    { timeout: 25000 }
  );
  console.log('amigo:', JSON.stringify(await ler(amigo.janela)));

  console.log('> host compartilha');
  await host.janela.evaluate(() => document.querySelector('#btn-transmitir').click());
  await amigo.janela.waitForFunction(() => {
    const v = document.getElementById('video');
    return v && v.srcObject && v.videoWidth > 0;
  }, { timeout: 70000 });
  await dormir(2000);
  console.log('amigo recebendo:', JSON.stringify(await ler(amigo.janela)));

  console.log('> amigo compartilha também (sem ceder a sala)');
  const abaAmigo = await amigo.janela.evaluate(() => document.querySelector('.aba.ativa')?.dataset.aba);
  await amigo.janela.evaluate((sel) => document.querySelector(sel).click(), abaAmigo === 'assistir' ? '#btn-compartilhar-2' : '#btn-transmitir');
  await host.janela.waitForFunction(() => {
    const v = document.getElementById('preview-remoto');
    return v && v.srcObject && v.videoWidth > 0;
  }, { timeout: 70000 });
  await dormir(3000);

  const hostFinal = await lerHost(host.janela);
  const amigoFinal = await ler(amigo.janela);
  console.log('HOST final:', JSON.stringify(hostFinal));
  console.log('AMIGO final:', JSON.stringify(amigoFinal));

  await host.app.close();
  await amigo.app.close();

  const ok =
    hostFinal.meu === '2560x1440' &&
    hostFinal.remoto === '2560x1440' &&
    amigoFinal.remoto === '2560x1440' &&
    amigoFinal.local === '2560x1440';

  console.log('\nRESULTADO BIDIRECIONAL:', ok ? 'APROVADO' : 'REPROVADO');
  process.exit(ok ? 0 : 1);
})().catch((erro) => {
  console.error('FALHA:', erro);
  process.exit(2);
});