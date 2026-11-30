'use strict';

/* Empacota o app em pasta portátil (sem instalador, sem admin). */

const path = require('node:path');
const fs = require('node:fs');
const { packager } = require('@electron/packager');

const RAIZ = path.join(__dirname, '..');

(async () => {
  const caminhos = await packager({
    dir: RAIZ,
    out: path.join(RAIZ, 'dist'),
    name: 'Espelha',
    appVersion: '1.4.0',
    platform: 'win32',
    arch: 'x64',
    icon: path.join(RAIZ, 'build', 'icone.ico'),
    overwrite: true,
    prune: true,
    asar: false,
    appCopyright: 'Uso pessoal',
    win32metadata: {
      CompanyName: 'Espelha',
      FileDescription: 'Compartilhamento de tela P2P 2K/60',
      ProductName: 'Espelha',
    },
    ignore: [
      /^\/\.teste/,
      /^\/dist/,
      /^\/build\/(?!icone)/,
      /^\/node_modules($|\/)/,
      /^\/\.git/,
      /^\/README\.md$/,
      /^\/dist\.zip$/,
    ],
  });

  for (const caminho of caminhos) {
    const exe = path.join(caminho, 'Espelha.exe');
    const tamanho = fs.existsSync(exe)
      ? (fs.statSync(exe).size / 1024 / 1024).toFixed(1)
      : '?';
    console.log('pacote:', caminho);
    console.log('exe:', exe, `(${tamanho} MB)`);
  }
})().catch((erro) => {
  console.error(erro);
  process.exit(1);
});