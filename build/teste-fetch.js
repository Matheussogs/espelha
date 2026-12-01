'use strict';

const { app } = require('electron');

app.whenReady().then(async () => {
  const url = process.argv[process.argv.length - 1];
  console.log('testando fetch:', url);
  try {
    const r = await fetch(url);
    console.log('status:', r.status, '| content-length:', r.headers.get('content-length'));
    const buf = Buffer.from(await r.arrayBuffer());
    console.log('baixado:', buf.length, 'bytes');
  } catch (erro) {
    console.log('ERRO:', erro && erro.message, '| causa:', erro && erro.cause && erro.cause.message);
  }
  app.quit();
});