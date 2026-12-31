# Uatts VMS

Aplicativo de Windows para ver e controlar câmeras IP na rede local. Funciona com câmeras ONVIF e tem suporte extra às câmeras iCSee/XMEye, usando o protocolo nativo delas (DVRIP).

Não usa nuvem nem conta: o app fala direto com as câmeras. A única conexão com a internet é com o GitHub, para procurar e baixar atualizações.

## O que faz

- Procura câmeras na rede e mostra várias ao mesmo tempo, em grade ou em tamanho livre.
- Conecta por ONVIF ou, se ele estiver desligado na câmera, pelo DVRIP.
- Permite dar um apelido a cada câmera. O nome verdadeiro, o IP e o número de série continuam no menu **⋮**.
- Move a câmera (PTZ). Se ela recusar o comando por ONVIF, usa o DVRIP.
- Salva até 8 posições por câmera, como "Portão" ou "Garagem", e volta a elas com um clique.
- Segue a pessoa: o app a encontra pelo corpo, mesmo de costas, move a câmera para enquadrá-la e depois volta a uma posição salva. Ligue em **⋮** e **Seguir pessoa**.
- Muda ajustes gravados nas câmeras iCSee/XMEye: bitrate, exposição, nitidez, WDR, modo noturno e sensibilidade da detecção. Cada modelo mostra só o que oferece.
- Reconecta sozinho quando o vídeo cai. Nas câmeras iCSee/XMEye, encontra a câmera pelo número de série mesmo que o IP mude.
- Guarda os últimos 5 minutos de cada câmera, para voltar no tempo ou salvar em MP4.
- Detecta movimento pelo alarme da câmera ou, sem ele, comparando a imagem.
- Salva a imagem inteira da câmera quando ela avisa que há uma pessoa ou quando o app encontra um rosto, e outra se a pessoa chegar mais perto. A detecção roda no próprio PC. Em **Eventos** ficam o botão **Abrir pasta das fotos** e a chave **Fotos automáticas**, que liga e desliga isso.
- Continua gravando com a janela fechada: o app fica ao lado do relógio. Para sair, clique com o botão direito no ícone e em **Sair**.

## Instalação

Precisa de Windows 10 ou 11 de 64 bits.

1. Baixe o `Uatts-VMS-…-instalador.exe` da [versão mais recente](https://github.com/WatsonAndrade/uatts-vms/releases/latest).
2. Abra o arquivo. O instalador não tem assinatura digital, então o Windows pode mostrar "O Windows protegeu o computador". Para continuar, clique em **Mais informações** e em **Executar assim mesmo**.

Se quiser conferir o arquivo antes, compare o hash dele com o `SHA256SUMS.txt` da mesma página:

```powershell
Get-FileHash .\Uatts-VMS-*-instalador.exe
```

O app procura versões novas ao abrir e a cada 6 horas. Quando há uma, aparece o botão **Atualizar** no topo: ele baixa, instala e reabre o app. As câmeras salvas continuam.

## Como conectar uma câmera

1. Clique em **Câmeras** e em **Buscar câmeras na rede**.
2. Escolha a câmera na lista. Ela aparece na tela.
3. Digite o usuário e a senha da câmera e clique em **Conectar**.

Se a busca não encontrar nada, use **Adicionar**, informe o IP e escolha o tipo da câmera na lista. Para uma porta fora da lista, use **Outra porta…**.

O menu **⋮** de cada câmera mostra se o movimento está vindo do alarme da câmera ou da comparação de imagem.

## Onde ficam os dados

| O quê | Onde |
|---|---|
| Câmeras e senhas | `%APPDATA%\UattsVMS\players.json`, com as senhas criptografadas pelo Windows |
| Fotos | `Imagens\Uatts VMS` |
| Histórico de 5 minutos | Temporário: some ao fechar o app |

As fotos não são apagadas automaticamente. Avise as pessoas que passam pelo local e confira o que a lei exige antes de usar.

## Limitações

- O instalador não tem assinatura digital.
- Em gravadores com vários canais, o alarme nativo não é usado, e o movimento é detectado pela imagem.
- Câmeras iCSee com firmware que exige comunicação criptografada também usam a detecção pela imagem.
- Em alguns modelos, ligar **Seguir quem passa** desliga a detecção de pessoa. O app avisa quando isso acontece.
- Se a seta da esquerda vira a câmera para a direita, marque **Inverter esquerda e direita** em **⋮**. O **Seguir pessoa** descobre isso sozinho.
- **Seguir pessoa** centraliza, mas não aproxima. Desligue **Seguir quem passa** na câmera para as duas funções não disputarem o movimento.
- Câmera com mais de 5 Mbps guarda menos de 5 minutos de histórico, para não encher a memória.
- O app para de vigiar quando o computador entra em suspensão.

## Desenvolvimento

Precisa do [Node.js](https://nodejs.org) 22.12 ou mais novo.

```powershell
git clone https://github.com/WatsonAndrade/uatts-vms.git
cd uatts-vms
npm ci
npm run tools
npm run dev
```

O `npm run tools` baixa o [go2rtc](https://github.com/AlexxIT/go2rtc) e o [FFmpeg](https://ffmpeg.org) para a pasta `bin`. Para conferir uma mudança, use `npm test` e `npm run typecheck`. Para gerar o instalador, `npm run dist`.

Para publicar uma versão, com tudo commitado:

```powershell
npm version patch
git push --follow-tags
```

O GitHub Actions testa, gera o instalador, confere se ele instala e atualiza, e publica a release.

- `electron/`: processo principal. Toda a comunicação com as câmeras fica aqui.
- `src/`: interface em React. Só fala com o processo principal por `src/services/api.ts`.
- `tests/`: testes com câmeras simuladas.

## Créditos

- [dbuezas/icsee-ptz](https://github.com/dbuezas/icsee-ptz): referência para o protocolo DVRIP.
- [go2rtc](https://github.com/AlexxIT/go2rtc) e [FFmpeg](https://ffmpeg.org): transmissão e gravação do vídeo.
- [YuNet](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet), do OpenCV Zoo: detecção de rosto.
- [YOLOX](https://github.com/Megvii-BaseDetection/YOLOX), da Megvii: detecção de pessoa.

## Licença

[MIT](LICENSE). Os modelos em `public/models` têm licença própria, incluída em cada pasta: YuNet (MIT) e YOLOX (Apache 2.0). O instalador inclui o go2rtc (MIT) e o FFmpeg (GPL 3), que rodam como programas separados; os detalhes estão em [licencas-de-terceiros.txt](build/licencas-de-terceiros.txt).
