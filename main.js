'use strict';

const { app, BrowserWindow, ipcMain, desktopCapturer, session, clipboard } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const ESQUEMA = 'espelha';

let janela = null;
let fonteEscolhida = null;
let convitePendente = null;

function arquivoConfig() {
  return path.join(app.getPath('userData'), 'config.json');
}

function lerJson(caminho, padrao) {
  try {
    return JSON.parse(fs.readFileSync(caminho, 'utf8'));
  } catch (_) {
    return padrao;
  }
}

function lerConfig() {
  const base = lerJson(path.join(__dirname, 'padrao.json'), {});
  const doUsuario = lerJson(arquivoConfig(), null);

  if (!doUsuario) return base;

  const mesclado = { ...base, ...doUsuario };

  // Sala padrão nova no build vence config antiga de versões anteriores.
  if (base.semente && doUsuario.semente !== base.semente) {
    mesclado.apelido = base.apelido;
    mesclado.nome = base.nome;
    mesclado.semente = base.semente;
    delete mesclado.ultimaSala;
    salvarConfig(mesclado);
  }

  return mesclado;
}

function salvarConfig(dados) {
  try {
    fs.mkdirSync(path.dirname(arquivoConfig()), { recursive: true });
    fs.writeFileSync(arquivoConfig(), JSON.stringify(dados, null, 2), 'utf8');
    return true;
  } catch (erro) {
    console.error('[config]', erro);
    return false;
  }
}

function apelidoPadrao() {
  let bruto = '';
  try {
    bruto = os.userInfo().username || '';
  } catch (_) {
    bruto = '';
  }
  const limpo = bruto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
    .slice(0, 20);
  return limpo || 'meu-pc';
}

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

/* "espelha://entrar/ABC123" → ABC123 */
function extrairCodigo(argv) {
  for (const bruto of argv || []) {
    const texto = String(bruto).trim();
    const achado = texto.match(/^espelha:\/\/entrar\/([A-Za-z0-9]{4,10})\/?$/i);
    if (achado) return achado[1].toUpperCase();
  }
  return null;
}

function entregarConvite(codigo) {
  if (!codigo) return;
  if (janela && !janela.webContents.isLoading()) {
    janela.webContents.send('convite', codigo);
  } else {
    convitePendente = codigo;
  }
}

function trazerParaFrente() {
  if (!janela) return;
  if (janela.isMinimized()) janela.restore();
  janela.show();
  janela.focus();
}

function criarJanela() {
  janela = new BrowserWindow({
    show: process.env.ESPELHA_TESTE !== '1',
    width: 1040,
    height: 720,
    minWidth: 820,
    minHeight: 560,
    backgroundColor: '#0a0c10',
    autoHideMenuBar: true,
    title: 'Espelha',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  janela.setMenuBarVisibility(false);
  janela.loadFile(path.join(__dirname, 'src', 'index.html'));

  janela.webContents.on('did-finish-load', () => {
    if (convitePendente) {
      janela.webContents.send('convite', convitePendente);
      convitePendente = null;
    }
  });

  janela.on('closed', () => { janela = null; });
}

const instanciaUnica = app.requestSingleInstanceLock();

if (!instanciaUnica) {
  app.quit();
} else {
  app.on('second-instance', (_evento, argv) => {
    entregarConvite(extrairCodigo(argv));
    trazerParaFrente();
  });

  // macOS: link chega por evento próprio.
  app.on('open-url', (evento, url) => {
    evento.preventDefault();
    entregarConvite(extrairCodigo([url]));
  });

  app.whenReady().then(() => {
    try {
      app.setAsDefaultProtocolClient(ESQUEMA);
    } catch (erro) {
      console.warn('[protocolo]', erro);
    }

    const codigoInicial = extrairCodigo(process.argv);
    if (codigoInicial) convitePendente = codigoInicial;

    // Captura de tela + áudio do sistema (loopback, só Windows).
    session.defaultSession.setDisplayMediaRequestHandler(
      async (request, callback) => {
        try {
          const fontes = await desktopCapturer.getSources({
            types: ['screen'],
            thumbnailSize: { width: 240, height: 135 },
          });
          const alvo = fontes.find((f) => f.id === fonteEscolhida) || fontes[0];
          if (!alvo) return callback(null);
          callback({ video: alvo, audio: 'loopback' });
        } catch (erro) {
          console.error('[captura]', erro);
          callback(null);
        }
      },
      { useSystemPicker: false }
    );

    ipcMain.handle('telas', async () => {
      const fontes = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 240, height: 135 },
      });
      return fontes.map((f) => ({
        id: f.id,
        nome: f.name,
        miniatura: f.thumbnail.toDataURL(),
        largura: f.display_id ? null : null,
      }));
    });

    ipcMain.handle('escolher-tela', (_evento, id) => {
      fonteEscolhida = id;
      return true;
    });

    ipcMain.handle('sempre-no-topo', (_evento, flag) => {
      if (janela) janela.setAlwaysOnTop(Boolean(flag));
      return Boolean(flag);
    });

    ipcMain.handle('copiar', (_evento, texto) => {
      clipboard.writeText(String(texto));
      return true;
    });

    ipcMain.handle('config-ler', () => {
      const salvo = lerConfig();
      return {
        apelido: typeof salvo.apelido === 'string' ? salvo.apelido : apelidoPadrao(),
        nome: typeof salvo.nome === 'string' ? salvo.nome : salvo.apelido || apelidoPadrao(),
        qualidade: salvo.qualidade || 'original',
        bitrate: salvo.bitrate || '30',
        ultimaSala: typeof salvo.ultimaSala === 'string' ? salvo.ultimaSala : '',
      };
    });

    ipcMain.handle('config-salvar', (_evento, dados) => {
      const atual = lerConfig();
      const novo = { ...atual };
      if (dados && typeof dados.apelido === 'string') {
        novo.apelido = dados.apelido
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/[^a-z0-9-]/g, '')
          .slice(0, 24);
      }
      if (dados && typeof dados.autoIniciar === 'boolean') novo.autoIniciar = dados.autoIniciar;
      if (dados && typeof dados.nome === 'string') novo.nome = dados.nome.trim().slice(0, 24);
      if (dados && typeof dados.qualidade === 'string') novo.qualidade = dados.qualidade;
      if (dados && typeof dados.bitrate === 'string') novo.bitrate = dados.bitrate;
      if (dados && typeof dados.ultimaSala === 'string') {
        novo.ultimaSala = dados.ultimaSala.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 24);
      }
      salvarConfig(novo);
      return novo;
    });

    ipcMain.handle('apelido-padrao', () => apelidoPadrao());

    ipcMain.handle('convite-pendente', () => {
      const codigo = convitePendente;
      convitePendente = null;
      return codigo;
    });

    ipcMain.handle('protocolo-ok', () => {
      try {
        return app.isDefaultProtocolClient(ESQUEMA);
      } catch (_) {
        return false;
      }
    });

    ipcMain.handle('registrar-protocolo', () => {
      try {
        return app.setAsDefaultProtocolClient(ESQUEMA);
      } catch (_) {
        return false;
      }
    });

    criarJanela();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) criarJanela();
      else trazerParaFrente();
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});