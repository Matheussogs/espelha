'use strict';

const { app, BrowserWindow, ipcMain, desktopCapturer, session, clipboard, screen, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawn, execFileSync } = require('node:child_process');

const REPO_GITHUB = 'Matheussogs/espelha';

const ESQUEMA = 'espelha';

let janela = null;
let fonteEscolhida = null;
let convitePendente = null;

function arquivoConfig() {
  return path.join(app.getPath('userData'), 'config.json');
}

/* Escolhe a tela primária (a lista de fontes não tem ordem garantida). */
function telaPrimaria(fontes) {
  try {
    const id = String(screen.getPrimaryDisplay().id);
    return fontes.find((f) => String(f.display_id) === id) || null;
  } catch (_) {
    return null;
  }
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

/* Remove pastas de versões antigas (rodando da pasta nova, elas não estão em uso). */
function limparPastasAntigas() {
  try {
    const atual = path.resolve(path.dirname(app.getPath('exe')));
    const pai = path.dirname(atual);
    for (const nome of fs.readdirSync(pai)) {
      if (!/^Espelha-(win32-x64|\d+(\.\d+)*(-\d+)?)$/.test(nome)) continue;
      const alvo = path.resolve(path.join(pai, nome));
      if (alvo === atual) continue;
      try {
        fs.rmSync(alvo, { recursive: true, force: true });
        console.log('[limpeza] removida pasta antiga:', alvo);
      } catch (erro) {
        console.warn('[limpeza] não removi', alvo, erro && erro.message);
      }
    }
  } catch (_) {
    /* opcional */
  }
}

function compararVersoes(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d;
  }
  return 0;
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
          const alvo = fontes.find((f) => f.id === fonteEscolhida) || telaPrimaria(fontes) || fontes[0];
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
              primaria: String(f.display_id) === String(screen.getPrimaryDisplay().id),
            }));
    });

    ipcMain.handle('app-versao', () => app.getVersion());

    ipcMain.handle('verificar-atualizacao', async () => {
      try {
        const url = `https://api.github.com/repos/${REPO_GITHUB}/releases/latest`;
                const resposta = await fetch(url, {
                  headers: { 'User-Agent': 'Espelha', Accept: 'application/vnd.github+json' },
                });
                if (!resposta.ok) {
                  return { ok: false, erro: `HTTP ${resposta.status}`, url, corpo: (await resposta.text()).slice(0, 200) };
                }
        const dados = await resposta.json();
        const versao = String(dados.tag_name || '').replace(/^v/i, '');
        const atual = app.getVersion();
        const asset = (dados.assets || []).find((a) => a.name.endsWith('.zip'));
        return {
          ok: true,
          atual,
          versao,
          nova: versao !== atual && compararVersoes(versao, atual) > 0,
          zip: asset ? asset.browser_download_url : null,
          notas: dados.body || '',
          pagina: dados.html_url,
        };
      } catch (erro) {
        return { ok: false, erro: String((erro && erro.message) || erro) };
      }
    });

    ipcMain.handle('instalar-atualizacao', async (_evento, url) => {
      try {
        if (!url) return { ok: false, erro: 'sem URL' };

        // 1) baixa o zip para o temporário
        const zip = path.join(app.getPath('temp'), 'espelha-update.zip');
        const resposta = await fetch(url);
        if (!resposta.ok) return { ok: false, erro: `download HTTP ${resposta.status}` };
        fs.writeFileSync(zip, Buffer.from(await resposta.arrayBuffer()));

        // 2) extrai numa pasta de trabalho (não mexe na pasta em uso)
        const trabalho = path.join(app.getPath('temp'), 'espelha-extraido');
        fs.rmSync(trabalho, { recursive: true, force: true });
        execFileSync('powershell.exe', [
          '-NoProfile',
          '-Command',
          `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${trabalho}' -Force`,
        ], { windowsHide: true });

        const itens = fs.readdirSync(trabalho, { withFileTypes: true });
        const sub = itens.find(
          (i) => i.isDirectory() && fs.existsSync(path.join(trabalho, i.name, 'Espelha.exe'))
        );
        const origem = sub ? path.join(trabalho, sub.name) : trabalho;

        // 3) cria a pasta da versão nova AO LADO da atual (sem tocar nos arquivos em uso)
        const pastaAtual = path.dirname(app.getPath('exe'));
        const pai = path.dirname(pastaAtual);
        const achado = String(url).match(/Espelha-([\d.]+)-win64\.zip/i);
        const versao = achado ? achado[1] : String(Date.now());
        let pastaNova = path.join(pai, `Espelha-${versao}`);
        let n = 2;
        while (fs.existsSync(pastaNova)) {
          pastaNova = path.join(pai, `Espelha-${versao}-${n}`);
          n += 1;
        }
        fs.mkdirSync(pastaNova, { recursive: true });
        execFileSync('powershell.exe', [
          '-NoProfile',
          '-Command',
          `Copy-Item -Path '${path.join(origem, '*')}' -Destination '${pastaNova}' -Recurse -Force`,
        ], { windowsHide: true });
        fs.rmSync(trabalho, { recursive: true, force: true });

        const novoExe = path.join(pastaNova, 'Espelha.exe');
        if (!fs.existsSync(novoExe)) return { ok: false, erro: 'extração não gerou o executável' };

        // 4) agenda a remoção da pasta antiga (best-effort) e abre a nova versão
        const limpeza = path.join(app.getPath('temp'), 'espelha-limpar.ps1');
        fs.writeFileSync(
          limpeza,
          [
            'Start-Sleep -Seconds 20',
            `Remove-Item -LiteralPath '${pastaAtual}' -Recurse -Force -ErrorAction SilentlyContinue`,
          ].join(String.fromCharCode(13, 10)),
          'utf8'
        );
        const launcher = path.join(app.getPath('temp'), 'espelha-launcher.ps1');
        fs.writeFileSync(
          launcher,
          `Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "${limpeza}"' }`,
          'utf8'
        );
        try {
          spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', launcher], {
            detached: true,
            stdio: 'ignore',
            windowsHide: true,
          }).unref();
        } catch (_) {
          /* opcional */
        }

        await shell.openPath(novoExe);
        setTimeout(() => app.exit(0), 1500);
        return { ok: true, pasta: pastaNova };
      } catch (erro) {
        return { ok: false, erro: String((erro && erro.message) || erro) };
      }
    });

    ipcMain.handle('abrir-externo', (_evento, url) => {
      if (typeof url === 'string' && /^https?:\/\//i.test(url)) shell.openExternal(url);
      return true;
    });

    ipcMain.handle('displays-info', async () => {
      const fontes = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 0, height: 0 },
      });
      return { telas: fontes.length, monitores: screen.getAllDisplays().length };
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
        fps: salvo.fps || '60',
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
      if (dados && typeof dados.fps === 'string') novo.fps = dados.fps;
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
    setTimeout(limparPastasAntigas, 5000);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) criarJanela();
      else trazerParaFrente();
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});