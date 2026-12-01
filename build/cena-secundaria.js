'use strict';

/* Cena de movimento pequena, posicionada na tela SECUNDÁRIA (a que o Chromium
   consegue capturar mesmo com HDR ligado na principal). */

const { app, BrowserWindow, screen } = require('electron');
const path = require('node:path');

app.whenReady().then(() => {
  const displays = screen.getAllDisplays();
  const primaria = screen.getPrimaryDisplay();
  const alvo = displays.find((d) => d.id !== primaria.id) || primaria;

  const largura = 480;
  const altura = 270;
  const janela = new BrowserWindow({
    width: largura,
    height: altura,
    x: alvo.bounds.x + Math.round(alvo.bounds.width / 2) - largura / 2,
    y: alvo.bounds.y + Math.round(alvo.bounds.height / 2) - altura / 2,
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