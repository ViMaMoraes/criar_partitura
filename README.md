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
- **Reprodução** com sintetizador interno e cursor acompanhando a música. Segue repetições, casas, D.C./D.S./Fine/Coda, mudanças de andamento, todas as vozes, quiálteras, enfeites, trinados e 8va.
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

## Salvar no Google Drive e backup

- **Arquivo → Salvar no Drive**: no tablet abre o menu de compartilhar do Android; escolha **Drive** e a pasta. Funciona offline: o app do Drive envia quando a internet voltar. No Android o arquivo vai com o nome `Título.mvcp.txt` (o Chrome do Android só compartilha alguns tipos de arquivo); o app abre esse arquivo normalmente.
- **Abrir do Drive**: **Arquivo → Abrir** (o Drive aparece no seletor de arquivos), ou no app do Drive: arquivo → **Enviar uma cópia** → **MVCriaPartitura** (com o app instalado).
- **Backup de todas as partituras**: um único arquivo com tudo o que está no aparelho. Abrir esse arquivo restaura todas as partituras.
- No computador (Chrome/Edge), o primeiro "Salvar" pergunta onde gravar e os próximos (Ctrl+S) gravam no mesmo arquivo.
- No Android cada salvamento cria um arquivo novo no Drive (o Android não deixa um site gravar por cima de um arquivo do Drive).

## Rodar no computador

Não precisa instalar nada: só servir a pasta.

```bash
cd public
python3 -m http.server 8000
# abra http://localhost:8000
```

## Publicar (Cloudflare)

O site fica todo na pasta `public/` e o arquivo `wrangler.jsonc` diz ao Cloudflare para publicar só ela.

No Cloudflare: **Workers & Pages → Create → Import a repository → criar_partitura**, com:

- **Build command:** (vazio)
- **Deploy command:** `npx wrangler deploy`

Cada envio ao GitHub publica a nova versão automaticamente. O endereço fica em `https://criar-partitura.<sua-conta>.workers.dev`.

## Estrutura

| Arquivo | O que faz |
|---|---|
| `public/index.html`, `public/css/app.css` | Interface (barra de notas, menus, diálogos, piano) |
| `public/js/app.js` | Editor: modos, atalhos, toque/caneta, comandos |
| `public/js/model.js` | Modelo da partitura e operações de edição |
| `public/js/render.js` | Desenho da partitura (VexFlow) e mapa de toque |
| `public/js/audio.js` | Sintetizador e reprodução |
| `public/js/io.js` | MusicXML, exportação MIDI, projeto |
| `public/js/import-extra.js` | Importação de MuseScore (.mscz/.mscx) e MIDI |
| `public/js/instruments.js` | Catálogo de instrumentos e modelos |
| `public/sw.js`, `public/manifest.webmanifest`, `public/icons/` | App instalável e modo offline |

## Próximos passos (roteiro)

- Mudança de fórmula de compasso no meio da peça (a tonalidade, a clave e o andamento já mudam)
- Glissando, fermatas em barras, respirações e cesuras
- Seleção de trechos de notas (hoje a seleção em faixa é por compassos inteiros)
- Tablatura para violão/guitarra e percussão de altura indefinida (bateria)
- Som mais realista (SoundFont)
- Reconhecimento de escrita à mão com a S Pen
- Importar PDF / foto de partitura (OMR)

## Licenças

- Código do MVCriaPartitura: escolha do autor. Ele **não usa código do MuseScore**, então não fica preso à GPL do MuseScore.
- [VexFlow](https://github.com/0xfe/vexflow) 4.2.5 (desenho das partituras): licença MIT, veja `public/vendor/VEXFLOW-LICENSE`.
