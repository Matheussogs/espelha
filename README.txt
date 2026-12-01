ESPELHA 3.1 — sala única + os dois transmitindo juntos (Windows)
================================================================

Como usar
---------
1. Abrir Espelha.exe nos dois PCs (mesmo arquivo).
2. Cada um entra sozinho na sala única, sem código.
3. Cada um clica em "Começar a transmitir" — os DOIS podem transmitir juntos:
   cada um vê a tela do outro em destaque e a sua numa miniatura no canto.

Áudio
-----
- Quem começa por último entra com o áudio DESLIGADO, para não dar eco
  (o loopback captura o som que sai dos alto-falantes).
- Botão 🎙 liga/desliga o áudio enviado, a qualquer momento.
- Se os dois ligarem o áudio e houver eco, desligue o 🎙 de um dos lados.

ATENÇÃO: HDR / 10 bits
----------------------
Se a tela do jogo não aparecer na lista de telas, o Windows está com HDR
ligado. O Chromium (base do app) só consegue capturar telas em 8 bits —
com HDR ativo a captura principal falha e o app avisa na tela.
Solução: Configurações do Windows > Sistema > Vídeo > desligar HDR.

Qualidade (muda ao vivo, sem desconectar)
-----------------------------------------
- Resolução: Original (nativa) / 2K / Ultrawide / Full HD / HD
- Taxa de bits: 12 a 80 Mbps
- Taxa de quadros: 30 / 60 / 90 / 120 / 144 fps
- Com os DOIS transmitindo, o consumo de banda dobra

Controles de quem assiste
-------------------------
- scroll = zoom (até 8x no ponto do cursor) · arrastar = mover
- alto-falante = som · quadrado = tela cheia · pin = sempre no topo

Requisitos
----------
- Windows 10/11 64 bits, internet nos dois PCs
- 2K60 pede ~25-35 Mbps de upload por lado
- .exe sem assinatura: use "Mais informações > Executar assim mesmo"

Problemas comuns
----------------
- "Aguardando o host compartilhar": o outro lado não clicou em transmitir
- Sem imagem: verifique o aviso de HDR acima
- Travando: reduza bitrate/fps — upload insuficiente é a causa comum

Atualização automática
---------------------
O app verifica o GitHub ao abrir (e a cada 6 horas). Se houver versão nova,
aparece o botão "Atualizar para vX" no topo: ele baixa o zip, fecha o app,
substitui os arquivos e abre de novo sozinho.

Repositório e releases: https://github.com/Matheussogs/espelha

Uso pessoal.