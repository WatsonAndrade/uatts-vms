# Próximos passos

Plano depois da versão 0.1.1, na ordem em que será feito. Bugs passam na frente de tudo.

## Bugs e pendências

- [ ] Confirmar numa câmera real se o **Seguir pessoa** volta à posição salva. A correção saiu na 0.1.1 e só foi testada com câmera simulada.
- [ ] Tratar o alerta moderado do `npm audit` no `semver`, usado pelo `electron-updater`. O risco parece baixo, porque o app só lê a versão publicada neste repositório.

## 1. Desempenho

Medição de 31/12/2026, com 2 câmeras ao vivo e **Seguir pessoa** ligado, na versão de desenvolvimento, durante 15 segundos:

| Processo | CPU (% de um núcleo) | RAM |
|---|---|---|
| Tela (renderer) | 55,7% | 493 MB |
| Placa de vídeo (GPU) | 26,2% | 469 MB |
| Principal (main) | 1,7% | 212 MB |
| go2rtc | 2,3% | 38 MB |
| Áudio e rede | 1,4% | 152 MB |
| **Total** | **87,3%** | **1.364 MB** |

O computador tem 16 núcleos lógicos, então o total equivale a cerca de 5% do processador. A soma da RAM conta mais de uma vez a memória que os processos compartilham.

Custo de cada função, medido em separado com uma câmera simulada de 2304×1296 a 20 quadros por segundo:

| Por câmera, em % de um núcleo | Antes | Depois |
|---|---|---|
| Só vídeo e gravação do histórico | 41,9% | 11,8% |
| Com **Seguir pessoa** procurando | 60,3% | 18,9% |

- [x] Descobrir o que mais pesa. Era a gravação do histórico, que recomprimia o vídeo, e depois a busca de pessoa, que rodava a cada segundo mesmo com a cena parada.
- [x] Guardar o vídeo original no histórico, sem recomprimir. O botão **Salvar** também passou a copiar o vídeo.
- [x] Procurar pessoa só quando a cena mudar, com uma conferência a cada 10 segundos.
- [x] Tirar do instalador os idiomas que o app não usa. O app instalado foi de 519 MB para 472 MB.
- [x] Medir de novo com câmeras reais. Com 2 câmeras, o total caiu de 87,3% para 23% a 33% de um núcleo, e a RAM de 1.364 MB para 1.195 MB.

O histórico continua na memória, e não em disco. Gravar o dia todo escreveria cerca de 27 GB por câmera (a 2,5 Mbps) no SSD, e as imagens ficariam no computador depois de fechar o app.

## 2. Visual

- [x] Tirar os controles do player de cima da data da câmera. Cada câmera ganhou uma barra própria, fora do vídeo.
- [x] Remover o menu em inglês do topo da janela (`File`, `Edit`, `View`, `Window`).
- [x] Aproveitar melhor a janela. A grade se ajusta ao número de câmeras, e cada uma fica do tamanho do próprio vídeo.
- [x] Trocar "2 player(es)" por "Câmeras 2".
- [x] Fechar a janela sem parar as câmeras, com ícone ao lado do relógio.
- [x] Ligar e desligar as fotos automáticas.

## 3. Landing page

Fica depois do visual, para mostrar as telas novas.

- [ ] Página única com o que o app faz, câmeras compatíveis e botão de download da última versão.
- [ ] Publicar no GitHub Pages, que é gratuito.
- [ ] Usar só imagens de demonstração, nunca de câmeras reais.
- [ ] Avisar que o instalador não tem assinatura digital e que o Windows pode mostrar um alerta.
