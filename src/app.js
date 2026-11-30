'use strict';

/* ==========================================================================
   Espelha — compartilhamento de tela P2P (1 espectador, só assistir)
   Sinalização: PeerJS Cloud (sem abrir portas, sem VPN)
   Mídia: WebRTC P2P (STUN), H.264 preferido, até 2K/60
   ========================================================================== */

const PREFIXO_SALA = 'espelha-';
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const $ = (id) => document.getElementById(id);

const el = {
  estado: $('estado'),
  abas: document.querySelectorAll('.aba'),
  telas: { transmitir: $('tela-transmitir'), assistir: $('tela-assistir') },

  listaTelas: $('lista-telas'),
  previewHost: $('preview-host'),
  qualidade: $('qualidade'),
  bitrate: $('bitrate'),
  btnTransmitir: $('btn-transmitir'),
  btnParar: $('btn-parar'),
  codigoSala: $('codigo-sala'),
  apelido: $('apelido'),
  btnLink: $('btn-link'),
  btnCopiar: $('btn-copiar'),
  dicaHost: $('dica-host'),
  statsHost: $('stats-host'),

  entrada: $('codigo-entrada'),
  btnConectar: $('btn-conectar'),
  btnDesconectar: $('btn-desconectar'),
  selo: $('selo-vivo'),
  palco: $('palco'),
  video: $('video'),
  vazio: $('vazio'),
  controles: $('controles'),
  btnSom: $('btn-som'),
  btnZoom: $('btn-zoom'),
  zoomBadge: $('zoom-badge'),
  btnCheia: $('btn-cheia'),
  btnTopo: $('btn-topo'),
  btnSair: $('btn-sair'),
  statbar: $('statbar'),
  statFps: $('stat-fps'),
  statTaxa: $('stat-taxa'),
  statRes: $('stat-res'),
  statPerda: $('stat-perda'),

  toast: $('toast'),
};

/* ------------------------------- utilidades ------------------------------ */

let relogioToast = null;
function aviso(texto, tipo = '') {
  el.toast.textContent = texto;
  el.toast.className = 'toast' + (tipo ? ' ' + tipo : '');
  clearTimeout(relogioToast);
  relogioToast = setTimeout(() => el.toast.classList.add('oculto'), 4200);
}

function definirEstado(texto, tipo = '') {
  el.estado.textContent = texto;
  el.estado.className = 'estado' + (tipo ? ' ' + tipo : '');
}

function gerarCodigo(tamanho = 6) {
  const bytes = new Uint8Array(tamanho);
  crypto.getRandomValues(bytes);
  let saida = '';
  for (let i = 0; i < tamanho; i += 1) saida += ALFABETO[bytes[i] % ALFABETO.length];
  return saida.toLowerCase();
}

function normalizarCodigo(bruto) {
  const texto = String(bruto || '').trim();
  const doLink = texto.match(/espelha:\/\/entrar\/([A-Za-z0-9]{4,10})/i);
  if (doLink) return doLink[1].toUpperCase();
  return texto
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/^ESPELHA/, '');
}

const mbps = (bytesPorSegundo) => (bytesPorSegundo * 8) / 1e6;
const n = (valor, casas = 0) => Number(valor || 0).toFixed(casas);

/* Prefere H.264 (encoder de hardware no Windows) sem remover os outros codecs:
   apenas reordena os payload types da m-line de vídeo. Se o outro lado não
   tiver H.264, a negociação cai naturalmente no próximo da lista. */
function preferirH264(sdp) {
  if (typeof sdp !== 'string') return sdp;
  const h264 = new Set();
  for (const linha of sdp.split(/\r\n/)) {
    const achado = linha.match(/^a=rtpmap:(\d+) H264\/90000/i);
    if (achado) h264.add(achado[1]);
  }
  if (!h264.size) return sdp;

  const linhas = sdp.split(/\r\n/);
  const indice = linhas.findIndex((l) => l.startsWith('m=video '));
  if (indice < 0) return sdp;

  const partes = linhas[indice].split(' ');
  const payloads = partes.slice(3);
  const prioridade = payloads.filter((p) => h264.has(p));
  const resto = payloads.filter((p) => !h264.has(p));
  linhas[indice] = [...partes.slice(0, 3), ...prioridade, ...resto].join(' ');
  return linhas.join('\r\n');
}

/* Habilita Opus estéreo no SDP (por padrão o Chromium negocia mono). */
function habilitarEstereo(sdp) {
  const achado = sdp.match(/a=rtpmap:(\d+) opus\/48000\/2/i);
  if (!achado) return sdp;
  const pt = achado[1];
  const regex = new RegExp(`a=fmtp:${pt} ([^\\r\\n]*)`, 'i');
  const linha = sdp.match(regex);
  if (!linha) return sdp;
  if (/stereo=1/i.test(linha[1])) return sdp;
  return sdp.replace(regex, `a=fmtp:${pt} ${linha[1]};stereo=1;sprop-stereo=1`);
}

function transformarSdp(sdp) {
  return habilitarEstereo(preferirH264(sdp));
}

/* ------------------------------ abas ------------------------------------ */

function trocarAba(alvo) {
  el.abas.forEach((b) => b.classList.toggle('ativa', b.dataset.aba === alvo));
  Object.entries(el.telas).forEach(([nome, secao]) => {
    secao.classList.toggle('ativa', nome === alvo);
  });
  if (alvo === 'assistir' && !peerAssistir) el.entrada.focus();
}

el.abas.forEach((aba) => {
  aba.addEventListener('click', () => trocarAba(aba.dataset.aba));
});

/* ============================== TRANSMITIR =============================== */

let streamLocal = null;
let peerHost = null;
let codigoSala = '';
let chamadaAtual = null;
let timerStatsHost = null;
let amostraHost = null;
let telasCarregadas = false;
let fatorEscala = 1;
let apelidoAtual = '';
let nomeSala = '';
let espectadorPendente = null;
let espectadorConectado = null;
let tentativasHost = 0;

/* Apelido/código digitado → identificador da sala (minúsculo, URL-safe). */
function idDaSala(bruto) {
  const texto = String(bruto || '').trim();
  const doLink = texto.match(/espelha:\/\/entrar\/([A-Za-z0-9-]{3,32})/i);
  const valor = (doLink ? doLink[1] : texto).toLowerCase();
  const limpo = valor.replace(/[^a-z0-9-]/g, '').slice(0, 24);
  return limpo.length >= 3 ? limpo : null;
}

/* Resolução alvo escolhida no seletor; null = original (nativa). */
function alvoQualidade() {
  const escolha = el.qualidade.value;
  if (escolha === 'original') return null;
  const [w, h] = escolha.split('x').map(Number);
  return w && h ? { w, h } : null;
}

/* Fator de redução para caber no alvo, a partir da captura nativa.
   Nunca amplia (mínimo 1). */
function calcularFator() {
  const trilha = streamLocal && streamLocal.getVideoTracks()[0];
  if (!trilha) return 1;
  const conf = trilha.getSettings();
  const alvo = alvoQualidade();
  if (!alvo || !conf.width || !conf.height) return 1;
  const bruto = Math.max(conf.width / alvo.w, conf.height / alvo.h);
  return Math.max(1, Math.round(bruto * 10000) / 10000);
}

function resolucaoEfetiva() {
  const trilha = streamLocal && streamLocal.getVideoTracks()[0];
  if (!trilha) return null;
  const conf = trilha.getSettings();
  if (!conf.width) return null;
  return {
    largura: Math.round(conf.width / fatorEscala),
    altura: Math.round(conf.height / fatorEscala),
  };
}

/* Troca de qualidade AO VIVO: recalcula o fator e reaplica no encoder da
   conexão em curso. Nada de parar e começar de novo. */
function aplicarQualidadeAoVivo() {
  if (!streamLocal) return;
  fatorEscala = calcularFator();
  if (chamadaAtual) aplicarPerfilDeEnvio(chamadaAtual);

  const efetiva = resolucaoEfetiva();
  if (efetiva) {
    aviso(`Qualidade ao vivo: ${efetiva.largura}×${efetiva.altura}`);
  }
}

async function carregarTelas() {
  if (telasCarregadas || !window.api) return;
  try {
    const telas = await window.api.telas();
    el.listaTelas.innerHTML = '';
    telas.forEach((tela, indice) => {
      const botao = document.createElement('button');
      botao.className = 'tela-item' + (indice === 0 ? ' sel' : '');
      botao.dataset.id = tela.id;
      botao.innerHTML = `<img src="${tela.miniatura}" alt=""><span>${tela.nome}</span>`;
      botao.addEventListener('click', () => {
        el.listaTelas.querySelectorAll('.tela-item').forEach((b) => b.classList.remove('sel'));
        botao.classList.add('sel');
        window.api.escolherTela(tela.id);
      });
      el.listaTelas.appendChild(botao);
    });
    if (telas[0]) await window.api.escolherTela(telas[0].id);
    telasCarregadas = true;
  } catch (erro) {
    console.error('telas', erro);
    aviso('Não foi possível listar as telas.', 'erro');
  }
}

async function iniciarTransmissao() {
  if (streamLocal) return;

  // Captura SEMPRE na resolução nativa da tela. A qualidade escolhida vira um
  // fator de redução no encoder (scaleResolutionDownBy), que pode ser trocado
  // ao vivo sem renegociar a conexão nem reiniciar a transmissão.
  const limiteVideo = { frameRate: { ideal: 60, max: 60 } };

  el.btnTransmitir.disabled = true;
  el.btnTransmitir.textContent = 'Preparando captura…';

  try {
    const captura = await navigator.mediaDevices.getDisplayMedia({
      video: limiteVideo,
      audio: {
        channelCount: { ideal: 2 },
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        sampleRate: { ideal: 48000 },
      },
    });

    streamLocal = captura;
    window.__streamLocal = captura;
    fatorEscala = calcularFator();
    const trilhaVideo = captura.getVideoTracks()[0];
    if (trilhaVideo) {
      trilhaVideo.contentHint = 'detail';
      trilhaVideo.addEventListener('ended', () => pararTransmissao());
    }

    const semAudio = captura.getAudioTracks().length === 0;
    if (semAudio) aviso('Captura sem áudio do sistema — o vídeo vai sem som.', 'erro');

    const trilhaAudio = captura.getAudioTracks()[0];
    if (trilhaAudio) {
      try {
        const conf = trilhaAudio.getSettings();
        if (!conf.channelCount || conf.channelCount < 2) {
          await trilhaAudio.applyConstraints({
            channelCount: 2,
            sampleRate: 48000,
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          });
        }
        console.log('[audio] canais:', trilhaAudio.getSettings().channelCount);
      } catch (erro) {
        console.warn('[audio] constraints recusadas', erro);
      }
    }

    if (papel === 'host' && !peerHost) abrirSala();

    el.previewHost.srcObject = captura;
    el.previewHost.classList.remove('oculto');

    const configuracao = trilhaVideo ? trilhaVideo.getSettings() : null;
    if (configuracao && configuracao.width) {
      aviso(`Transmitindo ${configuracao.width}×${configuracao.height} · ${Math.round(configuracao.frameRate || 0)} fps`);
    }

    el.btnTransmitir.classList.add('oculto');
    el.btnParar.classList.remove('oculto');
    el.btnParar.textContent = 'Parar transmissão';
    definirEstado('transmitindo · sala ' + codigoSala, 'ok');

    if (papel === 'host') {
      const alvo = espectadorPendente || espectadorConectado;
      espectadorPendente = null;
      if (alvo) ligarPara(alvo);
    } else if (papel === 'espectador') {
      enviarParaHost();
    }
  } catch (erro) {
    console.error('captura', erro);
    el.btnTransmitir.disabled = false;
    el.btnTransmitir.textContent = 'Começar a transmitir';
    if (erro && erro.name === 'NotAllowedError') {
      aviso('Captura cancelada.', 'erro');
    } else {
      aviso('Falha ao capturar a tela: ' + (erro && erro.message ? erro.message : erro), 'erro');
    }
  }
}

/* ID exclusivo de quem transmite: dois PCs nunca disputam o mesmo ID. */
function idDoHost(apelido) {
  return `${PREFIXO_SALA}${apelido}-host`;
}

function abrirSala() {
  papel = 'host';
  limparTentativas();
  if (peerHost) {
    peerHost.destroy();
    peerHost = null;
  }
  codigoSala = idDaSala(apelidoAtual) || gerarCodigo();
  const id = idDoHost(codigoSala);

  peerHost = new Peer(id, {
    debug: 0,
    sdpTransform: transformarSdp,
    config: {
      iceServers: [
        { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
        { urls: ['stun:global.stun.twilio.com:3478'] },
      ],
      bundlePolicy: 'max-bundle',
      rtcpMuxPolicy: 'require',
    },
  });

  el.codigoSala.textContent = `espelha://entrar/${codigoSala}`;
  el.btnCopiar.disabled = false;
  el.btnLink.disabled = false;
  el.dicaHost.textContent = 'Você já está na sala. Clique em "Começar a transmitir" quando quiser.';
  el.statsHost.textContent = '';

  peerHost.on('open', () => {
    tentativasHost = 0;
    if (streamLocal) definirEstado('transmitindo · sala ' + codigoSala, 'ok');
    else definirEstado('na sala ' + codigoSala + ' · aguardando', 'ok');
  });

  peerHost.on('connection', (conn) => {
    espectadorConectado = conn.peer;
    conn.on('data', (dados) => {
      if (dados && dados.tipo === 'quero-ver') {
        if (streamLocal) {
          ligarPara(conn.peer);
        } else {
          espectadorPendente = conn.peer;
          el.dicaHost.textContent = 'Tem alguém na sala esperando. Clique em "Começar a transmitir".';
          definirEstado('espectador esperando · comece a transmitir', 'ok');
        }
      }
      if (dados && dados.tipo === 'tchau') encerrarChamada();

      if (dados && dados.tipo === 'quero-hospedar') {
        if (!streamLocal) {
          conn.send({ tipo: 'cedo' });
          setTimeout(() => {
            if (peerHost) {
              try {
                peerHost.destroy();
              } catch (_) {
                /* ignora */
              }
              peerHost = null;
            }
            // Depois de ceder, este PC passa a assistir quem assumiu.
            setTimeout(() => {
              if (!streamLocal) virarEspectador();
            }, 1500);
          }, 500);
        } else {
          conn.send({ tipo: 'ocupado' });
        }
      }
    });
    conn.on('close', () => {
      if (espectadorConectado === conn.peer) espectadorConectado = null;
      if (conn.peer === (chamadaAtual && chamadaAtual.peer)) encerrarChamada();
    });
  });

  peerHost.on('disconnected', () => {
    if (!peerHost || peerHost.destroyed) return;
    setTimeout(() => {
      try {
        peerHost.reconnect();
      } catch (_) {
        /* ignora */
      }
    }, 800);
  });

  peerHost.on('error', (erro) => {
    console.error('peer host', erro);
    const tipo = erro && erro.type;
    if (tipo === 'unavailable-id') {
      // Pode ser uma sessão anterior desse MESMO PC ainda morrendo no servidor:
      // tenta de novo antes de aceitar o papel de espectador.
      tentativasHost += 1;
      try {
        if (peerHost) peerHost.destroy();
      } catch (_) {
        /* ignora */
      }
      peerHost = null;

      if (tentativasHost <= 1) {
        setTimeout(() => {
          if (papel === 'host' && !peerHost) abrirSala();
        }, 1500);
        return;
      }
      console.log('[sala] host já registrado, entrando como espectador');
      virarEspectador();
      return;
    }
    if (tipo === 'network' || tipo === 'server-error' || tipo === 'socket-error') {
      definirEstado('sem servidor de sinalização', 'erro');
      aviso('Não consegui falar com o servidor de sinalização. Verifique a internet.', 'erro');
      return;
    }
    if (tipo === 'peer-unavailable') {
      aviso('O espectador saiu da sala.', 'erro');
      return;
    }
    aviso('Erro de conexão: ' + (erro && erro.message ? erro.message : tipo), 'erro');
  });
}

/* ---------------- modo espectador automático (sem digitar nada) ---------- */

let papel = 'host';
let conexaoHost = null;
let timerRetry = null;

function limparTentativas() {
  clearInterval(timerRetry);
  timerRetry = null;
}

/* Entra como espectador na sala de quem está transmitindo e fica tentando
   até o host abrir o app. Não pede código, não pede clique. */
function virarEspectador() {
  const apelido = codigoSala || idDaSala(apelidoAtual) || gerarCodigo();
  papel = 'espectador';
  if (peerHost) {
    try {
      peerHost.destroy();
    } catch (_) {
      /* ignora */
    }
    peerHost = null;
  }

  trocarAba('assistir');
  el.entrada.value = nomeSala || apelido;
  definirEstado('entrando na sala ' + apelido + '…');

  const tentar = () => {
    if (papel !== 'espectador') return;
    if (conexaoHost && conexaoHost.open) return;

    if (peerAssistir) {
      try {
        peerAssistir.destroy();
      } catch (_) {
        /* ignora */
      }
      peerAssistir = null;
    }

    peerAssistir = new Peer({
      debug: 0,
      sdpTransform: transformarSdp,
      config: {
        iceServers: [
          { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
          { urls: ['stun:global.stun.twilio.com:3478'] },
        ],
        bundlePolicy: 'max-bundle',
        rtcpMuxPolicy: 'require',
      },
    });

    peerAssistir.on('open', () => {
      conexaoHost = peerAssistir.connect(idDoHost(apelido), {
        reliable: true,
        serialization: 'json',
      });

      conexaoHost.on('open', () => {
        conexaoHost.send({ tipo: 'quero-ver' });
        definirEstado('na sala ' + apelido + ' · aguardando o host compartilhar', 'ok');
      });

      conexaoHost.on('close', () => {
        conexaoHost = null;
        if (papel === 'espectador') definirEstado('aguardando o host…');
      });
    });

    peerAssistir.on('call', (chamada) => {
      chamadaAssistir = chamada;
      window.__chamadaViewer = chamada;
      chamada.answer();
      chamada.on('stream', (fluxo) => tocar(fluxo));
      chamada.on('close', () => {
        definirEstado('transmissão encerrada', 'erro');
        encerrarRecepcao();
      });
      aplicarFpsNoRecebimento(chamada);
      iniciarStatsViewer(chamada);
    });

    peerAssistir.on('error', (erro) => {
      const tipo = erro && erro.type;
      if (tipo === 'peer-unavailable') {
        definirEstado('aguardando o host abrir o app…');
      } else if (tipo === 'network' || tipo === 'server-error' || tipo === 'socket-error') {
        definirEstado('sem servidor de sinalização', 'erro');
      } else {
        console.warn('[espectador]', tipo, erro && erro.message);
      }
    });
  };

  tentar();
  limparTentativas();
  timerRetry = setInterval(tentar, 6000);
}

/* Pede ao host ocioso que libere a sala para este PC transmitir. */
function pedirCessao() {
  return new Promise((resolve) => {
    if (!conexaoHost || !conexaoHost.open) {
      resolve(false);
      return;
    }
    let resolvido = false;
    const prazo = setTimeout(() => finalizar(false), 3000);
    const ouvinte = (dados) => {
      if (dados && dados.tipo === 'cedo') finalizar(true);
      if (dados && dados.tipo === 'ocupado') finalizar(false);
    };
    function finalizar(valor) {
      if (resolvido) return;
      resolvido = true;
      clearTimeout(prazo);
      try {
        conexaoHost.off('data', ouvinte);
      } catch (_) {
        /* ignora */
      }
      resolve(valor);
    }
    conexaoHost.on('data', ouvinte);
    try {
      conexaoHost.send({ tipo: 'quero-hospedar' });
    } catch (_) {
      finalizar(false);
    }
  });
}

function ligarPara(peerId) {
  if (!streamLocal) return;
  encerrarChamada();
  espectadorPendente = null;

  const chamada = peerHost.call(peerId, streamLocal, { sdpTransform: transformarSdp });
  chamadaAtual = chamada;
  window.__chamada = chamada;

  el.dicaHost.textContent = 'Espectador conectado.';
  definirEstado('transmitindo ao vivo', 'ok');

  chamada.on('close', () => {
    if (chamadaAtual === chamada) encerrarChamada();
  });
  chamada.on('error', (erro) => {
    console.error('chamada', erro);
    aviso('Falha na conexão P2P com o espectador.', 'erro');
  });

  aplicarPerfilDeEnvio(chamada);
  iniciarStatsHost(chamada);
}

function aplicarPerfilDeEnvio(chamada, tentativa = 0) {
  const pc = chamada.peerConnection;
  if (!pc) return;
  const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
  if (!sender) {
    if (tentativa < 12) setTimeout(() => aplicarPerfilDeEnvio(chamada, tentativa + 1), 250);
    return;
  }

  const parametros = sender.getParameters();
  const atual = (parametros.encodings && parametros.encodings[0]) || {};
  parametros.degradationPreference = 'maintain-resolution';
  parametros.encodings = [
    {
      ...atual,
      maxBitrate: Number(el.bitrate.value) * 1_000_000,
      maxFramerate: 60,
      scaleResolutionDownBy: fatorEscala || 1,
      priority: 'high',
      networkPriority: 'high',
    },
  ];

  sender
    .setParameters(parametros)
    .catch((erro) => {
      // setParameters é atômico: se recusar, reaplica só o bitrate.
      console.warn('setParameters recusado, tentando só bitrate', erro);
      const simples = sender.getParameters();
      simples.encodings = (simples.encodings && simples.encodings.length ? simples.encodings : [{}]).map((e) => ({
        ...e,
        maxBitrate: Number(el.bitrate.value) * 1_000_000,
      }));
      return sender.setParameters(simples).catch((e2) => console.warn('bitrate não aplicado', e2));
    });
}

function iniciarStatsHost(chamada) {
  clearInterval(timerStatsHost);
  amostraHost = null;
  timerStatsHost = setInterval(async () => {
    const pc = chamada.peerConnection;
    if (!pc || pc.connectionState === 'closed') return;
    try {
      const relatorio = await pc.getStats();
      const mapa = new Map();
      relatorio.forEach((r) => mapa.set(r.id, r));
      let video = null;
      let candidato = null;
      mapa.forEach((r) => {
        if (r.type === 'outbound-rtp' && r.kind === 'video') video = r;
        if (r.type === 'candidate-pair' && (r.selected || r.nominated || r.state === 'succeeded')) candidato = r;
      });
      if (!video) return;

      const agora = performance.now();
      let taxa = 0;
      let fps = video.framesPerSecond || 0;
      if (amostraHost) {
        const segundos = (agora - amostraHost.tempo) / 1000;
        if (segundos > 0.2) {
          taxa = mbps((video.bytesSent - amostraHost.bytes) / segundos);
          if (!fps) fps = (video.framesEncoded - amostraHost.frames) / segundos;
        }
      }
      amostraHost = { tempo: agora, bytes: video.bytesSent, frames: video.framesEncoded };

      const resolucao = video.frameWidth && video.frameHeight ? `${video.frameWidth}×${video.frameHeight}` : '—';
      const rtt = candidato && candidato.currentRoundTripTime != null
        ? ` · RTT ${n(candidato.currentRoundTripTime * 1000)} ms`
        : '';
      const caminho = candidato ? ` · ${caminhoIce(mapa, candidato)}` : '';
      el.statsHost.textContent = `${resolucao} · ${n(fps)} fps · ${n(taxa, 1)} Mbps${caminho}${rtt}`;
    } catch (_) {
      /* ignora ciclo */
    }
  }, 1000);
}

function caminhoIce(mapa, par) {
  try {
    const local = mapa.get(par.localCandidateId);
    const remoto = mapa.get(par.remoteCandidateId);
    if (!local) return 'conectando';
    if (local.candidateType === 'relay') return 'via relay TURN';
    if (remoto && remoto.candidateType === 'relay') return 'via relay TURN';
    return local.candidateType === 'host' ? 'LAN direta' : 'P2P direto';
  } catch (_) {
    return 'conectado';
  }
}

function encerrarChamada() {
  clearInterval(timerStatsHost);
  timerStatsHost = null;
  amostraHost = null;
  if (chamadaAtual) {
    try {
      chamadaAtual.close();
    } catch (_) {
      /* ignora */
    }
    chamadaAtual = null;
    window.__chamada = null;
  }
  if (streamLocal) {
    el.dicaHost.textContent = 'Você já está na sala. Clique em "Começar a transmitir" quando quiser.';
    el.statsHost.textContent = '';
    definirEstado('transmitindo · sala ' + codigoSala + ' · aguardando', 'ok');
  }
}

function pararTransmissao() {
  encerrarChamada();
  if (streamLocal) {
    streamLocal.getTracks().forEach((t) => t.stop());
    streamLocal = null;
  }
  window.__streamLocal = null;
  fatorEscala = 1;
  el.previewHost.srcObject = null;
  el.previewHost.classList.add('oculto');
  el.btnParar.classList.add('oculto');
  el.btnTransmitir.classList.remove('oculto');
  el.btnTransmitir.disabled = false;
  el.btnTransmitir.textContent = 'Começar a transmitir';
  if (peerHost) {
    el.dicaHost.textContent = 'Você já está na sala. Clique em "Começar a transmitir" quando quiser.';
    definirEstado('na sala ' + codigoSala + ' · aguardando', 'ok');
  } else {
    definirEstado('pronto');
  }
}

el.btnTransmitir.addEventListener('click', iniciarTransmissao);
el.btnParar.addEventListener('click', pararTransmissao);
el.bitrate.addEventListener('change', () => {
  if (chamadaAtual) aplicarPerfilDeEnvio(chamadaAtual);
});
el.qualidade.addEventListener('change', aplicarQualidadeAoVivo);

async function copiarTexto(texto) {
  try {
    if (window.api && window.api.copiar) {
      await window.api.copiar(texto);
      return true;
    }
    await navigator.clipboard.writeText(texto);
    return true;
  } catch (_) {
    return false;
  }
}

el.btnLink.addEventListener('click', async () => {
  if (!codigoSala) return;
  const link = `espelha://entrar/${codigoSala}`;
  const ok = await copiarTexto(link);
  aviso(ok ? 'Link de convite copiado. Quem abrir, entra direto.' : 'Copie manualmente: ' + link, ok ? '' : 'erro');
});

el.btnCopiar.addEventListener('click', async () => {
  if (!codigoSala) return;
  const ok = await copiarTexto(codigoSala);
  aviso(ok ? 'Código copiado: ' + codigoSala : 'Copie manualmente: ' + codigoSala, ok ? '' : 'erro');
});

/* =============================== ASSISTIR ================================ */

let peerAssistir = null;
let conexaoAssistir = null;
let chamadaAssistir = null;
let timerStatsViewer = null;
let amostraViewer = null;
let somLigado = false;

function conectar() {
  const codigo = idDaSala(el.entrada.value);
  if (!codigo) {
    aviso('Digite o apelido da sala (ou cole o link de convite).', 'erro');
    el.entrada.focus();
    return;
  }
  if (window.api) window.api.configSalvar({ ultimaSala: codigo });

  el.btnConectar.disabled = true;
  el.btnConectar.textContent = 'Conectando…';
  definirEstado('procurando sala…');

  peerAssistir = new Peer({
    debug: 0,
    sdpTransform: transformarSdp,
    config: {
      iceServers: [
        { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
        { urls: ['stun:global.stun.twilio.com:3478'] },
      ],
      bundlePolicy: 'max-bundle',
      rtcpMuxPolicy: 'require',
    },
  });

  let respondeu = false;
  const prazo = setTimeout(() => {
    if (!respondeu) {
      aviso('O host não respondeu. Confira o código e se a transmissão está no ar.', 'erro');
      desconectar();
    }
  }, 20000);

  peerAssistir.on('open', () => {
    conexaoAssistir = peerAssistir.connect(idDoHost(codigo), {
      reliable: true,
      serialization: 'json',
    });

    conexaoAssistir.on('open', () => {
      conexaoAssistir.send({ tipo: 'quero-ver' });
      definirEstado('conectado · recebendo…', 'ok');
    });

    conexaoAssistir.on('close', () => {
      if (respondeu) {
        definirEstado('conexão encerrada', 'erro');
        encerrarRecepcao();
      }
    });
  });

  peerAssistir.on('call', (chamada) => {
    respondeu = true;
    clearTimeout(prazo);
    chamadaAssistir = chamada;
    window.__chamadaViewer = chamada;

    chamada.answer();
    chamada.on('stream', (fluxo) => {
      tocar(fluxo);
    });

    chamada.on('close', () => {
      definirEstado('transmissão encerrada', 'erro');
      encerrarRecepcao();
    });

    aplicarFpsNoRecebimento(chamada);
    iniciarStatsViewer(chamada);
  });

  peerAssistir.on('error', (erro) => {
    console.error('peer viewer', erro);
    const tipo = erro && erro.type;
    clearTimeout(prazo);
    if (tipo === 'peer-unavailable') {
      aviso('Sala não encontrada. Confira o código.', 'erro');
      desconectar();
      return;
    }
    if (tipo === 'network' || tipo === 'server-error' || tipo === 'socket-error') {
      aviso('Sem conexão com o servidor de sinalização.', 'erro');
      desconectar();
      return;
    }
    aviso('Erro: ' + (erro && erro.message ? erro.message : tipo), 'erro');
  });
}

function aplicarFpsNoRecebimento(chamada) {
  const pc = chamada.peerConnection;
  if (!pc) return;
  pc.getTransceivers().forEach((t) => {
    if (t.receiver && t.receiver.track && t.receiver.track.kind === 'video') {
      try {
        t.receiver.playoutDelayHint = 0;
      } catch (_) {
        /* opcional */
      }
    }
  });
}

async function tocar(fluxo) {
  trocarAba('assistir');
  el.entrada.value = codigoSala || el.entrada.value;
  definirEstado('recebendo · ' + (codigoSala || 'sala'), 'ok');
  el.video.srcObject = fluxo;
  el.video.classList.add('ativo');
  el.vazio.classList.add('oculto');
  el.controles.classList.remove('oculto');
  el.statbar.classList.remove('oculto');
  el.selo.classList.remove('oculto');
  el.btnConectar.classList.add('oculto');
  el.btnDesconectar.classList.remove('oculto');
  el.btnConectar.disabled = false;
  el.btnConectar.textContent = 'Conectar';

  try {
    el.video.muted = false;
    await el.video.play();
    somLigado = true;
    el.btnSom.textContent = '🔊';
  } catch (_) {
    el.video.muted = true;
    somLigado = false;
    el.btnSom.textContent = '🔇';
    try {
      await el.video.play();
    } catch (erro) {
      console.warn('play bloqueado', erro);
    }
    aviso('Clique no 🔊 para ativar o som do PC do host.');
  }
}

function iniciarStatsViewer(chamada) {
  clearInterval(timerStatsViewer);
  amostraViewer = null;
  timerStatsViewer = setInterval(async () => {
    const pc = chamada.peerConnection;
    if (!pc || pc.connectionState === 'closed') return;
    try {
      const relatorio = await pc.getStats();
      let video = null;
      let audio = null;
      relatorio.forEach((r) => {
        if (r.type === 'inbound-rtp' && r.kind === 'video') video = r;
        if (r.type === 'inbound-rtp' && r.kind === 'audio') audio = r;
      });
      if (!video) return;

      const agora = performance.now();
      let taxa = 0;
      let fps = video.framesPerSecond || 0;
      if (amostraViewer) {
        const segundos = (agora - amostraViewer.tempo) / 1000;
        if (segundos > 0.2) {
          taxa = mbps((video.bytesReceived - amostraViewer.bytes) / segundos);
          if (!fps) fps = (video.framesDecoded - amostraViewer.frames) / segundos;
        }
      }
      amostraViewer = { tempo: agora, bytes: video.bytesReceived, frames: video.framesDecoded };

      const resolucao = video.frameWidth && video.frameHeight ? `${video.frameWidth}×${video.frameHeight}` : '—';
      const perda = video.packetsLost && video.packetsReceived
        ? `${n((video.packetsLost / (video.packetsLost + video.packetsReceived)) * 100, 1)}%`
        : '0%';

      el.statFps.textContent = `${n(fps)} fps`;
      el.statTaxa.textContent = `${n(taxa, 1)} Mbps`;
      el.statRes.textContent = resolucao;
      el.statPerda.textContent = `${perda} perda`;
      el.statPerda.style.color = perda === '0%' ? '' : '#ffb020';
      if (!audio) el.statTaxa.title = 'sem áudio recebido';
    } catch (_) {
      /* ignora ciclo */
    }
  }, 1000);
}

function encerrarRecepcao() {
  clearInterval(timerStatsViewer);
  timerStatsViewer = null;
  amostraViewer = null;
  el.selo.classList.add('oculto');
  el.controles.classList.add('oculto');
  el.statbar.classList.add('oculto');
  el.btnDesconectar.classList.add('oculto');
  el.btnConectar.classList.remove('oculto');
  el.btnConectar.disabled = false;
  el.btnConectar.textContent = 'Conectar';
  el.video.classList.remove('ativo');
  el.video.srcObject = null;
  el.vazio.classList.remove('oculto');
  resetarLupa();
}

function desconectar() {
  papel = 'nenhum';
  limparTentativas();
  conexaoHost = null;
  if (conexaoAssistir) {
    try {
      conexaoAssistir.send({ tipo: 'tchau' });
    } catch (_) {
      /* ignora */
    }
    try {
      conexaoAssistir.close();
    } catch (_) {
      /* ignora */
    }
    conexaoAssistir = null;
  }
  if (chamadaAssistir) {
    try {
      chamadaAssistir.close();
    } catch (_) {
      /* ignora */
    }
    chamadaAssistir = null;
  }
  if (peerAssistir) {
    try {
      peerAssistir.destroy();
    } catch (_) {
      /* ignora */
    }
    peerAssistir = null;
  }
  encerrarRecepcao();
  definirEstado('pronto');
}

el.btnConectar.addEventListener('click', conectar);
$('btn-compartilhar-2').addEventListener('click', () => {
  trocarAba('transmitir');
  iniciarTransmissao();
});
el.entrada.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') conectar();
});
el.entrada.addEventListener('input', () => {
  const posicao = el.entrada.selectionStart;
  el.entrada.value = el.entrada.value.toUpperCase();
  el.entrada.setSelectionRange(posicao, posicao);
});
el.btnDesconectar.addEventListener('click', desconectar);
el.btnSair.addEventListener('click', desconectar);

el.btnSom.addEventListener('click', async () => {
  somLigado = !somLigado;
  el.video.muted = !somLigado;
  if (somLigado) {
    try {
      await el.video.play();
    } catch (_) {
      /* ignora */
    }
  }
  el.btnSom.textContent = somLigado ? '🔊' : '🔇';
});

el.btnCheia.addEventListener('click', async () => {
  if (document.fullscreenElement) {
    await document.exitFullscreen();
    el.palco.classList.remove('tela-cheia');
  } else {
    await el.palco.requestFullscreen();
    el.palco.classList.add('tela-cheia');
  }
});

el.btnTopo.addEventListener('click', async () => {
  if (!window.api) return;
  const ativo = el.btnTopo.dataset.ativo === '1';
  const novo = !ativo;
  await window.api.sempreNoTopo(novo);
  el.btnTopo.dataset.ativo = novo ? '1' : '0';
  el.btnTopo.textContent = novo ? '📍' : '📌';
});

/* ------------------------------- zoom / pan ----------------------------- */

const lupa = { escala: 1, x: 0, y: 0, arrastando: false, px: 0, py: 0, baseX: 0, baseY: 0 };

function aplicarLupa() {
  el.video.style.transform = `translate(${lupa.x}px, ${lupa.y}px) scale(${lupa.escala})`;
  el.zoomBadge.textContent = `${lupa.escala.toFixed(1)}×`;
  el.zoomBadge.classList.toggle('oculto', lupa.escala === 1);
}

function resetarLupa() {
  lupa.escala = 1;
  lupa.x = 0;
  lupa.y = 0;
  lupa.arrastando = false;
  el.video.classList.remove('arrastando');
  aplicarLupa();
}

function zoomNoPonto(evento) {
  const antes = lupa.escala;
  const fator = evento.deltaY < 0 ? 1.12 : 1 / 1.12;
  const depois = Math.min(8, Math.max(1, antes * fator));
  if (depois === antes) return;

  const caixa = el.palco.getBoundingClientRect();
  const cx = evento.clientX - caixa.left - caixa.width / 2;
  const cy = evento.clientY - caixa.top - caixa.height / 2;

  lupa.x = cx - (cx - lupa.x) * (depois / antes);
  lupa.y = cy - (cy - lupa.y) * (depois / antes);
  lupa.escala = depois;
  if (depois === 1) {
    lupa.x = 0;
    lupa.y = 0;
  }
  aplicarLupa();
}

el.palco.addEventListener(
  'wheel',
  (evento) => {
    if (!el.video.classList.contains('ativo')) return;
    evento.preventDefault();
    zoomNoPonto(evento);
  },
  { passive: false }
);

el.palco.addEventListener('pointerdown', (evento) => {
  if (lupa.escala <= 1 || evento.button !== 0) return;
  if (evento.target.closest('.controles')) return;
  lupa.arrastando = true;
  lupa.px = evento.clientX;
  lupa.py = evento.clientY;
  lupa.baseX = lupa.x;
  lupa.baseY = lupa.y;
  el.video.classList.add('arrastando');
  try {
    el.palco.setPointerCapture(evento.pointerId);
  } catch (_) {
    /* ignora */
  }
});

el.palco.addEventListener('pointermove', (evento) => {
  if (!lupa.arrastando) return;
  lupa.x = lupa.baseX + (evento.clientX - lupa.px);
  lupa.y = lupa.baseY + (evento.clientY - lupa.py);
  aplicarLupa();
});

['pointerup', 'pointercancel', 'pointerleave'].forEach((tipo) => {
  el.palco.addEventListener(tipo, () => {
    lupa.arrastando = false;
    el.video.classList.remove('arrastando');
  });
});

el.btnZoom.addEventListener('click', resetarLupa);

/* duplo clique no vídeo = tela cheia */
el.video.addEventListener('dblclick', () => el.btnCheia.click());

window.addEventListener('beforeunload', () => {
  try {
    peerAssistir && peerAssistir.destroy();
    peerHost && peerHost.destroy();
  } catch (_) {
    /* ignora */
  }
});

/* ------------------------------- inicialização -------------------------- */

carregarTelas();
definirEstado('pronto');

/* ------------------------- convite por link ----------------------------- */

async function tratarConvite(codigo) {
  const limpo = idDaSala(codigo);
  if (!limpo) return;
  trocarAba('assistir');
  el.entrada.value = limpo;
  if (!peerAssistir) conectar();
}

/* Abre o app já dentro da sala fixa (sem capturar nada). */
async function entrarNaSalaPadrao() {
  if (window.api) {
    try {
      const conf = await window.api.configLer();
      apelidoAtual = idDaSala(conf.apelido) || (await window.api.apelidoPadrao());
      nomeSala = conf.nome || apelidoAtual;
      if (conf.qualidade) el.qualidade.value = conf.qualidade;
      if (conf.bitrate) el.bitrate.value = conf.bitrate;
    } catch (erro) {
      console.warn('[config]', erro);
    }
  }
  el.apelido.value = nomeSala || apelidoAtual;
  abrirSala();
}

el.apelido.addEventListener('change', async () => {
  const novo = idDaSala(el.apelido.value);
  if (!novo) {
    el.apelido.value = apelidoAtual;
    aviso('Apelido inválido: use letras, números e hífen (3 a 24).', 'erro');
    return;
  }
  const estavaTransmitindo = Boolean(streamLocal);
  const exibicao = el.apelido.value.trim().slice(0, 24) || novo;
  apelidoAtual = novo;
  nomeSala = exibicao;
  el.apelido.value = exibicao;
  if (window.api) window.api.configSalvar({ apelido: novo, nome: exibicao });
  abrirSala();
  if (estavaTransmitindo) {
    aviso(`Sala agora é "${novo}". Quem estava assistindo precisa entrar de novo.`);
  }
});

el.qualidade.addEventListener('change', () => {
  if (window.api) window.api.configSalvar({ qualidade: el.qualidade.value });
});

el.bitrate.addEventListener('change', () => {
  if (window.api) window.api.configSalvar({ bitrate: el.bitrate.value });
});

if (window.api) {
  window.api.onConvite((codigo) => tratarConvite(codigo));
  window.api.convitePendente().then((codigo) => {
    if (codigo) tratarConvite(codigo);
  });
  window.api.protocoloOk().then((ok) => {
    if (!ok) window.api.registrarProtocolo();
  });
}

entrarNaSalaPadrao();

window.__espelha = {
  preferirH264,
  gerarCodigo,
  idDaSala,
  fator: () => fatorEscala,
  resolucao: () => resolucaoEfetiva(),
  depurar: () => ({
    papel,
    host: peerHost
      ? { id: peerHost.id, open: peerHost.open, disconnected: peerHost.disconnected, destroyed: peerHost.destroyed }
      : null,
    espectador: peerAssistir
      ? { id: peerAssistir.id, open: peerAssistir.open, disconnected: peerAssistir.disconnected }
      : null,
    conexaoHost: conexaoHost ? { open: conexaoHost.open } : null,
    socket: peerHost && peerHost.socket ? peerHost.socket.readyState : null,
  }),
  estado: () => ({
    host: { codigo: codigoSala, transmitindo: Boolean(streamLocal), chamada: Boolean(chamadaAtual) },
    viewer: { conectado: Boolean(chamadaAssistir), peer: Boolean(peerAssistir) },
  }),
};