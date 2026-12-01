'use strict';

const { app, desktopCapturer, screen } = require('electron');

app.whenReady().then(async () => {
  const displays = screen.getAllDisplays().map((d) => ({ id: d.id, bounds: d.bounds, primary: d.id === screen.getPrimaryDisplay().id }));
  const fontes = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 10, height: 10 } });
  console.log('displays:', JSON.stringify(displays, null, 2));
  console.log('fontes:', JSON.stringify(fontes.map((f) => ({ id: f.id, name: f.name, display_id: f.display_id })), null, 2));
  app.quit();
});