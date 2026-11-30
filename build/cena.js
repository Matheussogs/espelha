'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('node:path');

app.whenReady().then(() => {
  const janela = new BrowserWindow({
    fullscreen: true,
    frame: false,
    skipTaskbar: true,
    backgroundColor: '#000000',
    webPreferences: { backgroundThrottling: false },
  });
  janela.setMenuBarVisibility(false);
  janela.loadFile(path.join(__dirname, 'cena.html'));
  janela.setFullScreen(true);
});

app.on('window-all-closed', () => app.quit());