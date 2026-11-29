# Mesa 8

Jogo de sinuca em primeira pessoa. O modo treino livre termina quando você encaçapa as 15 bolas. Se a branca cair, ela volta à mesa assim que as outras bolas pararem.

## Rodar localmente

Na pasta `app`, com Node.js instalado, execute `npm ci` e `npm start`. O terminal mostra o endereço para abrir o jogo. `npm run build` gera os arquivos estáticos em `dist`.

## Controles

| Ação | Controle |
| --- | --- |
| Andar | WASD |
| Olhar | Mouse ou setas |
| Abaixar | C |
| Inclinar para os lados | Q e E |
| Preparar ou cancelar a tacada | F |
| Corrigir a direção durante a mira | Arraste no cenário ou use as setas |
| Elevar ou abaixar o taco durante a mira | I e K |
| Mover a ponta sobre a branca durante a mira | Segure Shift e arraste, ou use Shift e setas |
| Ajustar a força | Barra de força, botões − e +, ou teclas [ e ] |
| Dar a tacada | Clique esquerdo no cenário ou Espaço |
| Pausar | Esc |

A força escolhida vale para as próximas tacadas até você mudar o ajuste. Um toque acima do centro dá rotação para a frente. Um toque abaixo pode trazer a branca de volta depois da colisão. O contato lateral muda o rebote nas tabelas.

Em telas de toque, arraste o cenário para olhar. Durante a mira, use `Elevar` e `Baixar` para mudar o ângulo. Toque em `Ajustar ponta` e arraste para escolher o ponto de impacto.
