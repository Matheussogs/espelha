ESPELHA 1.4.0 — compartilhar tela P2P bidirecional (Windows)
============================================================

Como funciona (sem código, sem clique do outro lado)
----------------------------------------------------
O app já vem com a SALA FIXA padrão "CoachRafao".

1. Os dois abrem Espelha.exe — cada um entra sozinho na mesma sala.
2. Cada um clica em "Começar a transmitir" quando quiser.
3. Os dois podem compartilhar AO MESMO TEMPO: cada um vê a tela do outro
   em destaque e a sua própria numa miniatura no canto.

Não há código para digitar e ninguém precisa "ceder a sala".

Controles
---------
Quem assiste / recebe:
- scroll do mouse = zoom (até 8x, no ponto do cursor)
- arrastar = mover quando ampliado
- alto-falante = som | quadrado = tela cheia | pin = sempre no topo

Quem transmite:
- mãozinha 🎙 = liga/desliga o áudio do seu PC que está sendo enviado
- "Parar transmissão" só interrompe o SEU envio; você continua vendo o outro

Qualidade (vale para o seu envio, muda NA HORA, sem desconectar)
----------------------------------------------------------------
- Original (resolução nativa do monitor) — recomendado para ultrawide
- 2K 2560x1440 · Ultrawide 3440x1440 · Full HD · HD
- Taxa de bits: 12 a 80 Mbps
- Com os DOIS transmitindo, o consumo de banda dobra: se travar, reduza
  a taxa de bits nas duas pontas

Requisitos
----------
- Windows 10/11 64 bits, internet nos dois PCs.
- 2K60 pede ~25-35 Mbps de UPLOAD por lado. Medido em teste real: dois fluxos
  2560x1440 a 55 fps simultâneos, sem perda de pacotes.
- .exe sem assinatura digital: na primeira execução use
  "Mais informações > Executar assim mesmo".

Sala diferente
--------------
Edite o campo "Sala fixa" — os dois lados precisam usar o mesmo apelido.
O padrão vem do build (padrao.json).

Problemas comuns
----------------
- "Aguardando o host abrir o app": a outra ponta ainda não abriu o Espelha.
- Eco no áudio: desligue o 🎙 de um dos lados (o loopback captura o som que
  sai dos alto-falantes).
- Travando: reduza qualidade/bitrate; upload insuficiente é a causa comum.

Uso pessoal.