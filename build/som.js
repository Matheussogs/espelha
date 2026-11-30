'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('node:path');

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

app.whenReady().then(() => {
  const janela = new BrowserWindow({
    width: 320,
    height: 200,
    show: false,
    skipTaskbar: true,
    webPreferences: { backgroundThrottling: false },
  });
  janela.loadFile(path.join(__dirname, 'som.html'));
  janela.webContents.on('did-finish-load', () => {
    console.log('[som] janela de tom carregada');
  });
});

app.on('window-all-closed', () => app.quit());