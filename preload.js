'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  telas: () => ipcRenderer.invoke('telas'),
  escolherTela: (id) => ipcRenderer.invoke('escolher-tela', id),
  sempreNoTopo: (flag) => ipcRenderer.invoke('sempre-no-topo', flag),
  copiar: (texto) => ipcRenderer.invoke('copiar', texto),
  configLer: () => ipcRenderer.invoke('config-ler'),
  appVersao: () => ipcRenderer.invoke('app-versao'),
  verificarAtualizacao: () => ipcRenderer.invoke('verificar-atualizacao'),
  instalarAtualizacao: (url) => ipcRenderer.invoke('instalar-atualizacao', url),
  abrirExterno: (url) => ipcRenderer.invoke('abrir-externo', url),
  displaysInfo: () => ipcRenderer.invoke('displays-info'),
  configSalvar: (dados) => ipcRenderer.invoke('config-salvar', dados),
  apelidoPadrao: () => ipcRenderer.invoke('apelido-padrao'),
  convitePendente: () => ipcRenderer.invoke('convite-pendente'),
  protocoloOk: () => ipcRenderer.invoke('protocolo-ok'),
  registrarProtocolo: () => ipcRenderer.invoke('registrar-protocolo'),
  onConvite: (callback) => {
    const ouvinte = (_evento, codigo) => callback(codigo);
    ipcRenderer.on('convite', ouvinte);
    return () => ipcRenderer.removeListener('convite', ouvinte);
  },
});