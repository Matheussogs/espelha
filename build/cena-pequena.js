'use strict';

/* Cena de movimento PEQUENA no canto da tela (não tela cheia), só para dar
   conteúdo real ao encoder durante a medição. */

const { app, BrowserWindow, screen } = require('electron');
const path = require('node:path');

app.whenReady().then(() => {
  const area = screen.getPrimaryDisplay().workAreaSize;
  const largura = 480;
  const altura = 270;
  const janela = new BrowserWindow({
    width: largura,
    height: altura,
    x: area.width - largura - 16,
    y: area.height - altura - 16,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    backgroundColor: '#000000',
    webPreferences: { backgroundThrottling: false },
  });
  janela.setMenuBarVisibility(false);
  janela.loadFile(path.join(__dirname, 'cena.html'));
});

app.on('window-all-closed', () => app.quit());