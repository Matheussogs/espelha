'use strict';

/* Sala fixa: o app abre já registrado na sala, sem capturar nada; o espectador
   entra e espera; o host só clica em "Começar a transmitir". */

const path = require('node:path');
const fs = require('node:fs');
const { _electron } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const EXECUTAVEL = require('electron');
const SAIDA = path.join(RAIZ, '.teste');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function abrir(nome, config) {
  const dados = path.join(SAIDA, nome + '-fixa');
  fs.mkdirSync(dados, { recursive: true });
  if (config) fs.writeFileSync(path.join(dados, 'config.json'), JSON.stringify(config), 'utf8');
  const app = await _electron.launch({
    executablePath: EXECUTAVEL,
    cwd: RAIZ,
    args: [RAIZ, `--user-data-dir=${dados}`, '--no-sandbox'],
    timeout: 60000,
  });
  const janela = await app.firstWindow({ timeout: 60000 });
  janela.on('pageerror', (e) => console.log(`[${nome}:erro]`, e.message));
  await janela.waitForLoadState('domcontentloaded');
  return { app, janela };
}

const estado = (janela) =>
  janela.evaluate(() => ({
    texto: document.getElementById('estado').textContent,
    sala: document.getElementById('apelido').value,
    previa: document.getElementById('codigo-sala').textContent,
    previewVisivel: !document.getElementById('preview-host').classList.contains('oculto'),
    botao: document.getElementById('btn-transmitir').classList.contains('oculto')
      ? 'parar'
      : 'transmitir',
    servidor: window.__espelha ? window.__espelha.estado().host.codigo : null,
  }));

(async () => {
  const host = await abrir('host', { apelido: 'sala-teste', qualidade: 'original', bitrate: '30' });
  await dormir(3500);

  const inicial = await estado(host.janela);
  console.log('host ao abrir:', JSON.stringify(inicial));

  const espectador = await abrir('viewer', { apelido: 'pc-do-amigo' });
  await espectador.janela.click('.aba[data-aba="assistir"]');
  await espectador.janela.fill('#codigo-entrada', 'sala-teste');
  await espectador.janela.click('#btn-conectar');
  await dormir(3000);

  const esperando = await estado(host.janela);
  console.log('host com espectador na sala:', JSON.stringify(esperando));

  console.log('> host clicando em começar a transmitir');
  await host.janela.click('#btn-transmitir');
  await espectador.janela.waitForFunction(() => {
    const v = document.getElementById('video');
    return v && v.srcObject && v.videoWidth > 0;
  }, { timeout: 60000 });
  await dormir(2500);

  const transmitindo = await estado(host.janela);
  const recebido = await espectador.janela.evaluate(() => {
    const v = document.getElementById('video');
    return { largura: v.videoWidth, altura: v.videoHeight, estado: document.getElementById('estado').textContent };
  });
  console.log('host transmitindo:', JSON.stringify(transmitindo));
  console.log('espectador recebendo:', JSON.stringify(recebido));

  console.log('> host parando a transmissão (deve continuar na sala)');
  await host.janela.click('#btn-parar');
  await dormir(2500);
  const aposParar = await estado(host.janela);
  console.log('host após parar:', JSON.stringify(aposParar));

  console.log('> trocando o apelido da sala');
  await host.janela.fill('#apelido', 'outra-sala');
  await host.janela.dispatchEvent('#apelido', 'change');
  await dormir(2500);
  const trocado = await estado(host.janela);
  const configSalva = JSON.parse(fs.readFileSync(path.join(SAIDA, 'host-fixa', 'config.json'), 'utf8'));
  console.log('host com apelido novo:', JSON.stringify(trocado), '| config:', JSON.stringify(configSalva));

  await host.app.close();
  await espectador.app.close();

  const ok =
    inicial.sala === 'sala-teste' &&
    inicial.previa === 'espelha://entrar/sala-teste' &&
    inicial.servidor === 'sala-teste' &&
    inicial.previewVisivel === false &&
    inicial.botao === 'transmitir' &&
    inicial.texto.includes('na sala') &&
    esperando.texto.includes('esperando') &&
    transmitindo.previewVisivel === true &&
    recebido.largura === 2560 &&
    aposParar.previewVisivel === false &&
    aposParar.botao === 'transmitir' &&
    aposParar.texto.includes('na sala') &&
    trocado.sala === 'outra-sala' &&
    trocado.servidor === 'outra-sala' &&
    configSalva.apelido === 'outra-sala';

  console.log('\nRESULTADO SALA FIXA:', ok ? 'APROVADO' : 'REPROVADO');
  process.exit(ok ? 0 : 1);
})().catch((erro) => {
  console.error('FALHA:', erro);
  process.exit(2);
});