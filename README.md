# MVCriaPartitura

Editor de partituras feito para tablet (pensado para o Galaxy Tab S10 com S Pen), que funciona no navegador e pode ser **instalado como app** (PWA), inclusive sem internet.

A entrada de notas segue o jeito do MuseScore: modo **N**, letras **A–G**, durações **1–7**, ponto, pausa, ligadura, setas para altura, Ctrl+↑/↓ para oitava etc. Também dá para escrever só no toque ou com a caneta, direto na pauta ou pelo teclado de piano na tela.

## O que já faz

- **Qualquer instrumento ou orquestra**: 35 instrumentos (madeiras, metais, percussão, teclados, vozes, cordas) e modelos prontos: piano, voz e piano, violão, coral SATB, quarteto de cordas, quinteto de metais, banda e orquestra sinfônica.
- **Entrada de notas no estilo MuseScore**: ela sobrescreve a partir do cursor, divide notas na barra de compasso com ligadura, mantém a oitava mais próxima da nota anterior e respeita a armadura.
- **Toque / S Pen**: toque na pauta para inserir a nota na altura tocada. Com a caneta passando por cima, aparece uma prévia (nota "fantasma"). Toque duplo começa a escrever naquele ponto. Pinça com dois dedos dá zoom.
- **Teclado de piano na tela**, com nomes das notas em português.
- Acordes, acidentes (𝄫 ♭ ♮ ♯ 𝄪), ponto de aumento, ligaduras, articulações (staccato, acento, tenuto, marcato, fermata), dinâmicas, **letra** (com Espaço para ir à próxima nota) e **cifras**.
- **Vozes 1 a 4** na mesma pauta (Ctrl+Alt+1…4 ou os botões coloridos), com as cores do MuseScore e hastes em sentidos opostos.
- **Quiálteras**: tercina, duína, quartina, quintina e sextina (Ctrl+2…6).
- **Notas de enfeite** (acciaccatura e apojatura), **ornamentos** (trinado, mordentes, grupeto), tremolo, arpejo, arcadas, staccatissimo e dedilhado.
- **Linhas**: ligadura de expressão (S, Shift+→ estende), crescendo/diminuendo (< e >), 8va/8vb e pedal.
- **Estrutura**: barras de repetição (com número de vezes), casas 1ª/2ª/3ª, Segno, Coda, D.C., D.S., Fine, To Coda, barra dupla e final, quebra de linha e marcas de ensaio.
- **Mudanças no meio da peça**: tonalidade, clave, andamento (texto como "Allegro" e metrônomo ♩=).
- **Texto de expressão** (dolce, pizz.…) acima da pauta.
- **Paletas** como as do MuseScore: painel lateral com todos esses símbolos, é só selecionar e tocar.
- Copiar/colar notas e trechos de compassos, transpor, inserir/excluir compassos, desfazer/refazer.
- Propriedades: título, subtítulo, compositor, letrista, tonalidade, fórmula de compasso (as barras são refeitas sozinhas) e andamento.
- **Grade e partes separadas** (como no MuseScore): o seletor no topo alterna entre a *Grade* e a parte de cada instrumento (ex.: Violino I, Violino II, Viola, Violoncelo). As partes mostram o nome do instrumento e juntam compassos vazios em pausas de vários compassos. Editar uma parte altera a grade e vice-versa.
- **Instrumentos transpositores** (clarinete, trompete, trompa, saxofones…) aparecem com a armadura e as notas escritas certas.
- **Reprodução** com **sons reais dos instrumentos** (SoundFont FluidR3 GM, baixados uma vez e guardados para usar offline; sem eles, usa o sintetizador interno) e cursor acompanhando a música. Segue repetições, casas, D.C./D.S./Fine/Coda, mudanças de andamento, todas as vozes, quiálteras, enfeites, trinados, 8va, dinâmicas, acentos e crescendo/diminuendo.
- **Mixer** (botão 🎚): volume, mudo e solo por instrumento, volume geral, **metrônomo** e **contagem** de um compasso antes de começar.
- **Exportar áudio (WAV)** da partitura inteira, com o mixer aplicado.
- **Arquivos**:
  - salva sozinho no aparelho ("Minhas partituras");
  - **salva no Google Drive** e faz **backup de todas as partituras** (veja abaixo);
  - projeto `.mvcp`;
  - **abre arquivos do MuseScore** (`.mscz` / `.mscx`, versões 3 e 4), já separados por instrumento;
  - **importa e exporta MusicXML** (`.musicxml`, `.xml`, `.mxl`), compatível com o MuseScore, Sibelius, Finale e Dorico;
  - **importa MIDI** (cada trilha vira um instrumento; piano dividido em duas pautas) e **exporta MIDI**;
  - **imprime / salva em PDF** a grade e/ou as partes: cada uma começa numa página nova.

### De onde dá para importar

| Origem | Como |
|---|---|
| MuseScore | Abra o `.mscz` direto |
| Sibelius, Finale, Dorico | No programa: Arquivo → Exportar → MusicXML, depois abra o arquivo aqui (os formatos próprios deles são fechados) |
| MIDI | Abra o `.mid` direto (o ritmo é arredondado para semicolcheias) |
| PDF / foto | Ainda não. Precisa de reconhecimento óptico (OMR), que está no roteiro |

## Como usar no Tab S10

1. Abra o endereço do app no Chrome do tablet.
2. Toque em **Instalar app**, ou no menu ⋮ do Chrome → **Adicionar à tela inicial / Instalar app**.
3. Ele abre em tela cheia como um app normal e funciona sem internet.

Com um teclado Bluetooth (como o Book Cover Keyboard) todos os atalhos do MuseScore funcionam. Veja **Arquivo → Atalhos e ajuda**.

## Anacruse e numeração

- **Anacruse:** escolha no assistente de nova partitura (colcheia, 1, 2 ou 3 tempos…) ou depois: selecione o compasso e toque em **Anac.** (paleta Fórmulas de compasso). Ela cria um compasso curto **antes** do selecionado, sem mexer no resto. Com o compasso da anacruse selecionado, Anac. muda o tamanho e "Sem anac." remove.
- A anacruse **não conta** na numeração: o compasso seguinte é o 1, como no MuseScore. O número aparece no começo de cada linha, acima da clave.

## Ligaduras e linhas

- **Escrevendo (modo Notas), como no MuseScore:** escreva a primeira nota, toque no botão de **ligadura de expressão** (o arco sobre duas notas, ao lado do ⌒) ou aperte **S**; as próximas notas entram na ligadura; toque de novo (ou S) para terminar.
- O **⌒** é a ligadura de **prolongamento** (+), que une duas notas iguais.
- Com notas já escritas: selecione as notas (toque na primeira, ligue **Faixa** e toque na última, ou Shift + toque) e toque no botão de ligadura (ou S): ela vale exatamente para essas notas.
- Logo depois de criar, **toque numa nota** para mudar onde a ligadura termina (ou começa). Shift + → / ← também estende.
- Para mudar o tamanho de uma ligadura que já existe: selecione o novo trecho de notas e toque em ⌒ de novo — ela é ajustada (não cria outra).
- **Ajuste manual (como no MuseScore):** toque na ligadura (ou no crescendo/diminuendo) para selecionar. Aparecem bolinhas nas pontas: arraste até a nota onde deve começar/terminar. Na ligadura, arraste o quadradinho do meio para curvar mais ou menos, e **X** vira para o outro lado. **Del** apaga.
- A ligadura desvia das notas e das hastes; o crescendo/diminuendo vai do começo da 1ª nota até o fim da última (não passa do compasso).
- Vale igual para 8va, pedal e glissando (selecionar notas e tocar de novo ajusta).

## Apagar no tablet

- Botão **🗑** no topo (ao lado de desfazer/refazer): apaga o que está selecionado — nota (vira pausa), trecho de notas/compassos, ligadura ou crescendo. No modo Notas, apaga a última nota. É o mesmo que a tecla Del.
- Para tirar uma articulação ou dinâmica, selecione a nota e toque de novo no mesmo símbolo da paleta.

## Barras de colcheia

- **Automático, como no MuseScore:** em 4/4 e 2/2 as colcheias se juntam de 4 em 4 (meio compasso) e por tempo quando há semicolcheias; em 2/4 e 3/4 o compasso todo; em 6/8, 9/8, 12/8 por tempo pontuado. Tercinas ficam com a barra delas.
- **Juntar:** selecione as notas (primeira nota, Faixa, última) e toque em **Juntar** (paleta Barras de colcheia): ficam numa barra só.
- Também: ♫| começa barra nova, ♫♫ junta com a anterior, |♫ termina, ♪ ♪ sem barra, **Auto** volta ao automático (numa faixa, limpa todas).

## Pausas

- **Botão 𝄽 (modo pausa):** liga a entrada de pausas; cada toque na pauta coloca uma pausa da duração escolhida. Toque de novo para voltar às notas. A tecla **0** coloca uma pausa no cursor.
- **Paleta Pausas:** semibreve até fusa. No modo Notas entra no cursor; com uma nota selecionada, troca a nota pela pausa.
- As pausas que você escreve ficam como estão (não são juntadas numa pausa de compasso), como no MuseScore.

## Impressão e visualização de página

- **📄 Visualização de página:** mostra a grade ou a parte exatamente como vai sair na folha A4; o botão **⚙** ao lado abre os ajustes: o **tamanho da pauta**, os **compassos por linha** e o **espaço entre linhas** (e quantas páginas ficou).
- **Largura do compasso:** segure a barra do fim do compasso e arraste para os lados (com o dedo ou o mouse). Mais estreito = mais compassos na linha. Com vários compassos selecionados, vale para todos. Atalhos `{` e `}` (como no MuseScore); para voltar ao normal: Estilo → Restaurar larguras dos compassos.
- **Pausas de vários compassos:** nas partes, compassos seguidos só com pausa viram um bloco com o número (ex.: 12). Dá para ligar/desligar em Estilo (também na grade).
- A grade e as partes têm **estilos separados** (como no MuseScore): ajuste a parte sem mexer na grade.
- O espaço entre as linhas depende do que há nelas (dinâmicas, letra, notas agudas/graves) e a página é preenchida por igual.
- A impressão/PDF sai **limpa**: sem título do site, endereço, data e números de página do navegador; o número da página fica no canto de cima, a partir da 2ª.

## Onde ficam as partituras

- **No aparelho:** no banco de dados do navegador (IndexedDB), com centenas de MB de espaço. O app pede ao navegador armazenamento "persistente" para ele não apagar os dados sozinho. Partituras de versões antigas (localStorage) são migradas na primeira abertura, e a cópia antiga continua guardada.
- **Sincronização com o Google Drive (opcional):** botão **☁ Drive** na tela inicial (ou **Arquivo → Sincronizar com o Google Drive**). Cada partitura vira um arquivo `.mvcp` na pasta **MVCriaPartitura** do seu Drive e é enviada sozinha alguns segundos depois de cada mudança.
  - Sem internet, fica guardado no aparelho e vai quando a conexão voltar.
  - Num aparelho novo, conectar o Drive traz todas as partituras de volta.
  - Se a mesma partitura mudar em dois lugares, o app guarda as duas versões ("… (versão do Drive)").
  - Excluir uma partitura no app manda o arquivo para a **lixeira do Drive** (recuperável por 30 dias).
  - **Salvar (Ctrl+S)** grava no aparelho e atualiza o **mesmo** arquivo no Drive (não cria outro). Para uma cópia separada: Arquivo → Salvar uma cópia em arquivo.
  - Se o Drive tiver arquivos repetidos da mesma partitura (versões antigas do app), fica só um e os outros vão para a lixeira.
  - O app só acessa os arquivos que ele mesmo cria (permissão `drive.file`).
  - Precisa de um **ID do cliente OAuth** do Google Cloud (grátis); o app mostra o passo a passo e o endereço a cadastrar.
  - No tablet/celular e no app instalado, o login vai para a página do Google e volta (a janelinha não funciona no app instalado do Android). Para isso, o ID do cliente precisa ter o endereço do site em **URIs de redirecionamento autorizados** (ex.: `https://partitura.mmoraes.com.br/`).
  - O ID pode ser colado em cada aparelho, ou ficar fixo no site com a variável de build `VITE_GOOGLE_CLIENT_ID` no Cloudflare (veja abaixo).
  - Sem servidor, o Google libera o acesso por 1 hora de cada vez; depois aparece "Continuar sincronizando" (um toque).
- **Arquivo → Salvar arquivo / enviar**: manda uma cópia pelo menu de compartilhar do Android (Drive, e-mail…). No computador, grava no mesmo arquivo.
- **Arquivo → Backup de todas as partituras**: um único arquivo com tudo; abrir esse arquivo restaura todas.

## Rodar no computador (desenvolvimento)

O projeto usa **Vite + Svelte 5 + TypeScript**. Precisa do Node.js 20 ou mais novo.

```bash
npm install
npm run dev      # abre em http://localhost:5173 e recarrega ao salvar
npm run build    # gera a versão final em dist/
npm run check    # verifica os tipos (TypeScript + Svelte)
```

## Atualizações do app

Quando sai uma versão nova, o app instalado mostra **"Nova versão do app disponível → Atualizar agora"** (ele confere ao abrir, ao voltar para o app e a cada 30 minutos). Também dá para conferir em **Arquivo → Procurar atualização do app**, que mostra a data da versão instalada. Atualizar troca só o app: as partituras e os sons baixados continuam no aparelho.

## Publicar (Cloudflare)

O `wrangler.jsonc` já diz ao Cloudflare para rodar o build (`npm run build`) e publicar a pasta `dist/`.

No Cloudflare: **Workers & Pages → Create → Import a repository → criar_partitura**, com:

- **Build command:** (vazio, o wrangler já roda o build)
- **Deploy command:** `npx wrangler deploy`

Cada envio ao GitHub publica a nova versão automaticamente.

**ID do Google fixo no site (opcional):** em **Settings → Build → Variables and secrets** do Worker, adicione `VITE_GOOGLE_CLIENT_ID` com o ID do cliente (termina com `.apps.googleusercontent.com`) e publique de novo. Assim, em qualquer aparelho, basta tocar em **Conectar com o Google**. O ID não é segredo: ele só identifica o app, e cada pessoa entra com a própria conta.

## Estrutura

| Arquivo | O que faz |
|---|---|
| `src/App.svelte` | Alterna entre a tela inicial e o editor |
| `src/home/Home.svelte` | Tela inicial: suas partituras com miniaturas, nova, abrir arquivo |
| `src/home/NewScoreWizard.svelte` | Assistente "Nova partitura" (instrumentos + informações); também edita os instrumentos |
| `src/editor.js`, `src/editor.html`, `src/app.css` | Editor: barra de notas, paletas, menus, piano, atalhos |
| `src/lib/types.ts` | Tipos da partitura (TypeScript) |
| `src/lib/model.ts` | Modelo da partitura e operações de edição (TypeScript) |
| `src/lib/instruments.ts` | Catálogo de instrumentos e modelos (TypeScript) |
| `src/lib/db.ts`, `src/lib/storage.ts`, `src/lib/thumbs.ts` | Armazenamento no aparelho (IndexedDB) e miniaturas (TypeScript) |
| `src/lib/drive.ts`, `src/home/DriveDialog.svelte` | Sincronização com o Google Drive (TypeScript) |
| `src/lib/render.js` | Desenho da partitura (VexFlow) e mapa de toque |
| `src/lib/audio.js` | Sintetizador e reprodução |
| `src/lib/io.js`, `src/lib/import-extra.js` | MusicXML, MuseScore, MIDI, projeto |
| `src/sw-template.js`, `vite.config.ts` | Modo offline (o service worker é gerado no build) |
| `public/` | Ícones, manifesto do app instalável e licenças |

O editor, o desenho, o som e a importação ainda estão em JavaScript e vão sendo convertidos para TypeScript/Svelte por partes.

## Próximos passos (roteiro)

- Arrastar elementos com o dedo, notação entre pautas (cross-staff), ossia
- Exportar MP3 (hoje o áudio sai em WAV)
- Reconhecimento de escrita à mão com a S Pen
- Importar PDF / foto de partitura (OMR)

## Licenças

- Código do MVCriaPartitura: escolha do autor. Ele **não usa código do MuseScore**, então não fica preso à GPL do MuseScore.
- [VexFlow](https://github.com/0xfe/vexflow) 4.2.5 (desenho das partituras): licença MIT, veja `public/licenses/VEXFLOW-LICENSE.txt`.
- Sons dos instrumentos: **FluidR3 GM** (Frank Wen), licença [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), na versão de [midi-js-soundfonts](https://github.com/gleitz/midi-js-soundfonts) (Benjamin Gleitzman). Os arquivos são baixados pelo app na primeira vez que se toca cada instrumento.
