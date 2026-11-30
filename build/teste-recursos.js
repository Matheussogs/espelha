'use strict';

/* Valida os recursos novos: preview no host, qualidade Original, zoom por
   scroll, colar link de convite e abertura por deep link. */

const path = require('node:path');
const fs = require('node:fs');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const EXECUTAVEL = require('electron');
const SAIDA = path.join(RAIZ, '.teste');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function abrir(nome, argsExtra = []) {
  const dados = path.join(SAIDA, nome + '-rec');
  fs.mkdirSync(dados, { recursive: true });
  const app = await _electron.launch({
    executablePath: EXECUTAVEL,
    cwd: RAIZ,
    args: [RAIZ, `--user-data-dir=${dados}`, '--no-sandbox', ...argsExtra],
    timeout: 60000,
  });
  const janela = await app.firstWindow({ timeout: 60000 });
  janela.on('pageerror', (e) => console.log(`[${nome}:erro]`, e.message));
  await janela.waitForLoadState('domcontentloaded');
  return { app, janela };
}

(async () => {
  const host = await abrir('host');
  await dormir(600);

  const opcoes = await host.janela.evaluate(() =>
    Array.from(document.querySelectorAll('#qualidade option')).map((o) => o.value)
  );
  console.log('opções de qualidade:', opcoes.join(', '));

  await host.janela.click('#btn-transmitir');
  await host.janela.waitForFunction(
    () => Boolean(window.__espelha && window.__espelha.estado().host.codigo),
    { timeout: 45000 }
  );
  const codigo = await host.janela.evaluate(() => window.__espelha.estado().host.codigo);
  await dormir(1200);

  const preview = await host.janela.evaluate(() => {
    const v = document.getElementById('preview-host');
    return {
      visivel: !v.classList.contains('oculto'),
      largura: v.videoWidth,
      altura: v.videoHeight,
      tocando: !v.paused,
    };
  });
  console.log('preview no host:', JSON.stringify(preview));

  const botaoLink = await host.janela.evaluate(() => ({
    habilitado: !document.getElementById('btn-link').disabled,
    texto: document.getElementById('btn-link').textContent,
  }));
  console.log('botão de convite:', JSON.stringify(botaoLink));

  const espectador = await abrir('viewer');
  await espectador.janela.click('.aba[data-aba="assistir"]');
  await espectador.janela.fill('#codigo-entrada', `espelha://entrar/${codigo}`);
  await espectador.janela.click('#btn-conectar');
  await espectador.janela.waitForFunction(() => {
    const v = document.getElementById('video');
    return v && v.srcObject && v.videoWidth > 0;
  }, { timeout: 60000 });
  await dormir(2500);

  const recebido = await espectador.janela.evaluate(() => {
    const v = document.getElementById('video');
    return { largura: v.videoWidth, altura: v.videoHeight };
  });
  console.log('vídeo recebido (link colado):', JSON.stringify(recebido));

  const zoom = await espectador.janela.evaluate(() => {
    const palco = document.getElementById('palco');
    const caixa = palco.getBoundingClientRect();
    const x = caixa.left + caixa.width / 2;
    const y = caixa.top + caixa.height / 2;
    for (let i = 0; i < 6; i += 1) {
      palco.dispatchEvent(
        new WheelEvent('wheel', { deltaY: -120, clientX: x, clientY: y, bubbles: true, cancelable: true })
      );
    }
    const v = document.getElementById('video');
    return {
      transform: v.style.transform,
      badge: document.getElementById('zoom-badge').textContent,
      badgeVisivel: !document.getElementById('zoom-badge').classList.contains('oculto'),
    };
  });
  console.log('zoom após 6 passos de scroll:', JSON.stringify(zoom));

  const reset = await espectador.janela.evaluate(() => {
    document.getElementById('btn-zoom').click();
    const v = document.getElementById('video');
    return { transform: v.style.transform, badgeVisivel: !document.getElementById('zoom-badge').classList.contains('oculto') };
  });
  console.log('após resetar zoom:', JSON.stringify(reset));

  await host.app.close();
  await espectador.app.close();
  await dormir(1500);

  console.log('> testando deep link (espelha://entrar/XYZ123)');
  const convidado = await abrir('convite', ['espelha://entrar/XYZ123']);
  await dormir(1500);
  const link = await convidado.janela.evaluate(() => ({
    aba: document.querySelector('.aba.ativa')?.dataset.aba,
    codigo: document.getElementById('codigo-entrada').value,
  }));
  console.log('deep link:', JSON.stringify(link));
  await convidado.app.close();

  const ok =
    preview.visivel &&
    preview.largura === 2560 &&
    preview.altura === 1440 &&
    botaoLink.habilitado &&
    recebido.largura === 2560 &&
    recebido.altura === 1440 &&
    zoom.transform.includes('scale(1.9') &&
    zoom.badgeVisivel &&
    reset.transform.includes('scale(1)') &&
    link.aba === 'assistir' &&
    link.codigo === 'XYZ123';

  console.log('\nRESULTADO RECURSOS:', ok ? 'APROVADO' : 'REPROVADO');
  process.exit(ok ? 0 : 1);
})().catch((erro) => {
  console.error('FALHA:', erro);
  process.exit(2);
});