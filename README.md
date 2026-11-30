# Mesa 8

Jogo de sinuca em primeira pessoa, com dois modos:

- **Treino livre**: sozinho, termina quando você encaçapa as 15 bolas. Se a branca cair, ela volta à mesa assim que as outras bolas pararem.
- **Jogar com amigos**: partida online de Bola 8, cada um no seu aparelho, com as regras oficiais.

## Rodar localmente

Na pasta `app`, com Node.js instalado, execute `npm ci` e `npm start`. O terminal mostra o endereço para abrir o jogo e os endereços na rede local. `npm run build` gera os arquivos estáticos em `dist`.

O modo online precisa do servidor do `npm start`, que guarda as salas e faz o papel de juiz. A hospedagem estática da pasta `dist` sozinha só roda o treino livre.

| Variável | Para que serve | Padrão |
| --- | --- | --- |
| `MESA8_PORT` | Porta do servidor | `4173` |
| `MESA8_HOST` | Endereço de escuta. Use `127.0.0.1` para não aceitar conexões da rede local | `0.0.0.0` |

Amigos na mesma rede Wi-Fi entram pelo endereço "Na rede local" que o terminal mostra (o Windows pode pedir para liberar o Node no firewall). Para jogar com quem está em outra rede, o servidor precisa estar acessível pela internet, por exemplo com redirecionamento de porta no roteador ou um túnel.

## Jogar com amigos

1. Em **Jogar com amigos**, digite seu nome e toque em **Criar sala**. Você vira o anfitrião.
2. Toque em **Copiar link** e mande para os amigos. Quem abre o link só digita o nome e entra. Também dá para entrar com o código de 4 letras.
3. O anfitrião configura a partida:
   - quem **joga** e quem só **assiste** (até 8 jogadores; quem chega com a partida em andamento assiste);
   - **cantar a caçapa da 8** (ligado por padrão);
   - também pode remover alguém da sala.
4. **Sortear e começar**: com 2 jogadores, o sorteio decide quem abre. Com 3 ou mais, o sorteio forma duas equipes e decide qual abre. Dentro de cada equipe, os jogadores se revezam a cada vez da equipe.
5. Quem não está na vez assiste de onde quiser e vê o taco do jogador se mexendo. Se alguém cair, o lugar fica guardado: basta abrir o mesmo link de novo. Se for a vez de quem caiu, um colega de equipe conectado assume.

O servidor simula cada tacada com a mesma física do jogo e aplica as regras, então todos veem o mesmo resultado.

### Regras da Bola 8

Seguem as regras mundiais padronizadas (WPA), com a cantada de caçapa só para a 8:

- **Saída**: quem abre tem a bola na mão atrás da linha de saída (a faixa marcada na cabeceira). A saída é válida se alguma bola cair ou se pelo menos 4 bolas tocarem a tabela. Se não for válida, a mesa é rearrumada e o adversário abre.
- **8 na saída**: volta para a marca do pé da mesa e não é derrota. Se a branca também cair, é falta.
- **Branca na saída**: falta. O adversário recebe a bola na mão atrás da linha de saída.
- **Mesa aberta**: depois da saída, a mesa continua aberta. A primeira bola encaçapada de forma válida define o grupo (lisas 1–7 ou listradas 9–15). Com a mesa aberta, a 8 não pode ser a primeira bola atingida.
- **Faltas** (o adversário recebe a bola na mão em qualquer lugar da mesa):
  - a branca não toca em nenhuma bola;
  - a primeira bola atingida não é do seu grupo, ou não é a 8 quando é a vez dela;
  - nenhuma bola cai e nenhuma bola vai à tabela depois do contato;
  - a branca cai.
- **Vez**: você continua enquanto encaçapar bolas do seu grupo sem falta. Bolas do adversário que caem ficam fora.
- **A 8**: depois de encaçapar todas as bolas do seu grupo, você joga na 8. Com a cantada ligada, escolha a caçapa no painel **Caçapa da 8** antes de tacar (um anel dourado marca a caçapa na mesa).
- **Vitória**: encaçapar a 8 na caçapa cantada, sem falta.
- **Derrota**: encaçapar a 8 antes de terminar o grupo (inclusive na mesma tacada da última bola), em caçapa não cantada ou com falta. Falta sem encaçapar a 8 é só bola na mão para o adversário.

Com a bola na mão, clique ou toque na mesa para posicionar a branca e depois mire. Com o mouse capturado, a bolinha no centro da tela mostra onde a branca vai ficar.

Fica de fora uma regra mais rara das oficiais: com bola na mão atrás da linha de saída, as regras proíbem atingir primeiro uma bola que também esteja atrás da linha. O jogo não verifica isso.

## Controles

| Ação | Controle |
| --- | --- |
| Andar | WASD |
| Olhar | Mouse ou setas |
| Abaixar | C |
| Inclinar para os lados | Q e E |
| Entrar ou sair da mira | F (ou Espaço fora da mira) |
| Girar a mira | Arraste no cenário ou use ← e → (a velocidade aumenta enquanto a tecla fica pressionada) |
| Ajuste fino da mira | Roda do mouse (0,1° por clique, Shift para 0,02°) ou A e D |
| Aproximar ou afastar a câmera na mira | W e S |
| Força e tacada | Puxe a barra de força para baixo e solte. Também dá para segurar Espaço e soltar, ou arrastar com o botão direito do mouse para baixo e soltar |
| Cancelar a tacada enquanto puxa | Esc, ou volte a barra até o topo antes de soltar |
| Efeito (ponto de contato) | Clique ou arraste na bola branca do painel, ou Shift + arrastar/setas. Duplo clique centraliza |
| Elevar ou abaixar o taco | I e K |
| Pausar | Esc |

Na mira, aparece só um trecho curto de linha (cerca de 15 cm visíveis) saindo de trás da branca na direção da tacada. A bola fantasma e uma direção curta da bola atingida só aparecem quando o contato fica dentro desse alcance. O resto da tacada é no olho.

A linha da bola atingida é dourada. A marca branca na barra de força mostra a força da última tacada, para repetir uma jogada.

Você pode mirar de qualquer lugar da sala: o taco se alinha a partir do lado da mesa em que você está. Depois da tacada, a câmera recua para trás da branca para você acompanhar as bolas.

O taco nunca atravessa a tabela nem outra bola: quando a branca está perto da borda ou tem uma bola logo atrás, o taco sobe sozinho o mínimo necessário para passar por cima, como faria um jogador. O ângulo no painel mostra uma seta (↑) quando isso acontece. Taco levantado com efeito lateral faz a branca curvar.

Um toque acima do centro dá rotação para a frente. Um toque abaixo pode trazer a branca de volta depois da colisão. O contato lateral muda o rebote nas tabelas.

Em telas de toque, arraste o cenário para olhar e para mirar. Na mira, use `◀ Fino` e `Fino ▶` para o ajuste fino, `Elevar` e `Baixar` para o ângulo, toque na bola branca do painel para escolher o efeito e puxe a barra de força para baixo para tacar.
