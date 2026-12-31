# Uatts VMS

Aplicativo de Windows para ver e controlar câmeras IP na rede local. Funciona com câmeras ONVIF e tem suporte extra às câmeras iCSee/XMEye, usando o protocolo nativo delas (DVRIP).

Não usa nuvem nem conta: o app fala direto com as câmeras.

## O que faz

- Procura câmeras na rede e mostra várias ao mesmo tempo, em grade ou em tamanho livre.
- Move a câmera (PTZ). Se ela recusar o comando por ONVIF, usa o DVRIP.
- Reconecta sozinho quando o vídeo cai. Nas câmeras iCSee/XMEye, encontra a câmera pelo número de série mesmo que o IP mude.
- Guarda os últimos 5 minutos de cada câmera, para voltar no tempo ou salvar em MP4.
- Detecta movimento pelo alarme da câmera ou, sem ele, comparando a imagem.
- Salva uma foto quando encontra um rosto durante o movimento. A detecção roda no próprio PC.

## Requisitos

- Windows 10 ou 11 de 64 bits
- [Node.js](https://nodejs.org) 22.12 ou mais novo
- [go2rtc](https://github.com/AlexxIT/go2rtc/releases) (`go2rtc_win64.zip`), que recebe o vídeo das câmeras. Testado com a versão 1.9.15.
- [FFmpeg](https://www.gyan.dev/ffmpeg/builds/) (`ffmpeg-release-essentials.zip`), usado para salvar em MP4. Testado com a versão 9.0.2.

## Instalação

```powershell
git clone https://github.com/WatsonAndrade/uatts-vms.git
cd uatts-vms
npm ci
mkdir bin
```

Extraia os dois arquivos baixados e copie os executáveis para a pasta `bin`:

```
bin/
├── ffmpeg.exe
└── go2rtc.exe
```

Depois, abra o app:

```powershell
npm run dev
```

Para usar sem o servidor de desenvolvimento:

```powershell
npm run build
npm start
```

## Como conectar uma câmera

1. Clique em **☰ Câmeras** e em **Buscar câmeras na rede**.
2. Escolha a câmera na lista. Ela abre em um player novo.
3. Digite o usuário e a senha da câmera e clique em **Conectar**.

Se a busca não encontrar nada, use **+ Player** e informe o IP. A porta ONVIF costuma ser `8899` nas câmeras iCSee e `80` em outras marcas.

O menu **⋮** de cada player mostra se o movimento está vindo do alarme da câmera ou da comparação de imagem.

## Onde ficam os dados

| O quê | Onde |
|---|---|
| Câmeras e senhas | `%APPDATA%\UattsVMS\players.json`, com as senhas criptografadas pelo Windows |
| Fotos de rosto | `Imagens\Uatts VMS` |
| Histórico de 5 minutos | Temporário: some ao fechar o app |

As fotos de rosto não são apagadas automaticamente. Avise as pessoas que passam pelo local e confira o que a lei exige antes de usar.

## Limitações

- Ainda não há instalador: o app roda a partir do código.
- Em gravadores com vários canais, o alarme nativo não é usado, e o movimento é detectado pela imagem.
- Câmeras iCSee com firmware que exige comunicação criptografada também usam a detecção pela imagem.
- O app para de vigiar quando o computador entra em suspensão.

## Desenvolvimento

```powershell
npm test
npm run typecheck
```

- `electron/`: processo principal. Toda a comunicação com as câmeras fica aqui.
- `src/`: interface em React. Só fala com o processo principal por `src/services/api.ts`.
- `tests/`: testes do DVRIP, do PTZ e da reconexão, com câmeras simuladas.

## Créditos

- [dbuezas/icsee-ptz](https://github.com/dbuezas/icsee-ptz): referência para o protocolo DVRIP.
- [go2rtc](https://github.com/AlexxIT/go2rtc) e [FFmpeg](https://ffmpeg.org): transmissão e gravação do vídeo.
- [BlazeFace](https://github.com/tensorflow/tfjs-models/tree/master/blazeface) e [UpscalerJS](https://github.com/thekevinscott/UpscalerJS): detecção e melhoria das fotos de rosto.

## Licença

[MIT](LICENSE). Os modelos de IA em `public/models` têm licença própria, incluída em cada pasta: BlazeFace (Apache 2.0) e UpscalerJS (MIT).
