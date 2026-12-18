# DRX e MEV: o que entra no sistema e como

## 1. DRX em poucas palavras

O raio X bate na rocha e só "reflete" com força em alguns ângulos. Esses ângulos dependem da distância entre as camadas de átomos dentro do cristal, chamada **d**. A relação entre os dois é a **lei de Bragg**:

λ = 2 · d · sen θ

- **λ** é o comprimento de onda do raio X. Depende do metal do tubo: **o LC PETRO usa cobalto (Co Kα), λ = 1,789 Å**. Com cobre (Cu Kα), muito comum em outros laboratórios e nos livros, λ = 1,5406 Å.
- **θ** é o ângulo. O equipamento mede **2θ**, que é o eixo do difratograma.
- **d** é a distância entre as camadas de átomos, em Å.

Exemplo: o pico mais forte da calcita tem d ≈ 3,03 Å. Com tubo de cobalto ele aparece em 2θ ≈ 34,3°; com cobre, em 2θ ≈ 29,4°. Por isso os difratogramas do laboratório têm os picos "mais à direita" que os de artigos feitos com cobre. O sistema usa o λ que vem no `.xrdml` (ou o do ânodo informado) para conferir os picos.

Cada mineral tem o seu conjunto de distâncias d e de intensidades. Esse conjunto fica guardado numa **ficha cristalográfica**, como as do ICDD (PDF-2/PDF-4+, pago) e as do COD (aberto). O **HighScore** faz a parte difícil: compara os picos medidos com milhares de fichas (o "search-match") e diz quais minerais estão na amostra. Com a semiquantificação, ele diz também quanto de cada um.

## 2. O que o sistema faz e o que não faz

**O sistema não refaz a identificação das fases.** Ela continua no HighScore, que tem o banco de fichas licenciado e é a ferramenta validada pelo laboratório. O sistema **guarda o que o HighScore entregou** e deixa tudo consultável e comparável:

| Fica no banco | De onde vem |
|---|---|
| Condições da medida (ânodo, λ, faixa e passo de 2θ, tempo por passo, kV/mA, equipamento) | `.xrdml` ou "Anchor Scan Parameters" do relatório |
| Difratograma (2θ × contagens) | `.xrdml`, ou `.xy`/`.csv`/`.txt` de duas colunas |
| Lista de picos (2θ, d, altura, largura, fase) | Peak List do HighScore |
| Fases (mineral, % semiquantitativo, código da ficha, score, fator de escala) | Pattern List do HighScore |
| **Catálogo de fichas cristalográficas** | criado sozinho a cada importação; completável à mão |

O catálogo de fichas é o ponto central do que você descreveu. Cada fase importada fica ligada à sua ficha pelo código: o mesmo código que aparece no HighScore, como `00-005-0586`. Com isso dá para:

- ver em quais amostras cada ficha foi usada;
- filtrar o banco de amostras por mineral (por exemplo, dolomita acima de 10%);
- completar a ficha com o sistema cristalino, os parâmetros de cela e o RIR;
- se cadastrar os picos de referência da ficha, sobrepor esses picos ao difratograma no dashboard, como conferência visual.

**Licença.** Copiar os picos de fichas do **ICDD** para um banco compartilhado pode ir contra a licença do ICDD. Para os picos de referência, prefira fichas do **COD**, que é aberto. Guardar só o código, o nome e a fórmula da ficha não tem problema.

**Banco da ficha.** O sistema deduz o banco pelo começo do código. É o padrão do HighScore, mas confirme com o laboratório:

- `96-…` é COD;
- `98-…` é ICSD;
- `0x-…` é ICDD.

A tela deixa corrigir.

## 3. Arquivos de DRX aceitos

Dá para mandar vários arquivos juntos da mesma amostra:

- **`.xrdml`**: o arquivo do difratômetro Panalytical, com o difratograma e as condições;
- **Peak List e Pattern List** do HighScore, exportados em `.csv`/`.txt`/`.xlsx`;
- **relatório do HighScore em Word (`.docx`)**, com os parâmetros, os picos e as fases.

O leitor procura as tabelas pelos títulos das colunas ("Pos. [°2Th.]", "Ref. Code", "SemiQuant [%]"…), e não por posição. Por isso aguenta colunas a mais, a menos ou em outra ordem. Se o HighScore exportar o relatório em `.rtf` ou `.doc`, abra no Word e salve como `.docx`.

**Conferências automáticas:**

- **d × 2θ**: confere a distância d de cada pico pela lei de Bragg. Se o d não bater, o comprimento de onda ou as colunas estão trocados. Se o d faltar, o sistema calcula.
- **Soma das fases**: confere se as fases somam 100%.
- **Ficha**: avisa quando uma fase não tem código de ficha.
- **Amostra**: compara o código da amostra nos arquivos, como "XX901" no nome, com a ficha em que está sendo importado.

## 4. MEV e EDS em poucas palavras

O **MEV** fotografa a superfície da rocha com grande ampliação; essas fotos são as **micrografias**. O **EDS** mede a composição química num ponto ou numa área da foto: quanto de cada elemento (Ca, Mg, O, Si…), em % em massa e em % atômico.

O sistema lê o relatório em **Word**, **Excel** ou **PDF**:

- **Relatório do AZtec (Oxford), o do laboratório.** Testado com um relatório real (abr/2026). A estrutura é: uma micrografia com os pontos numerados, depois uma página por ponto com o gráfico do espectro e a tabela `Element | Line Type | Weight % | Weight % Sigma | Atomic %`, com o número do ponto numa linha acima. **Um mesmo relatório pode ter várias amostras**: cada micrografia abre um "grupo" com os seus pontos, e na tela escolhe-se a amostra de cada grupo. O nome da amostra fica escrito **dentro da imagem**, então o sistema não consegue lê-lo sozinho.
- **Imagens.** Micrografias (em tons de cinza) e gráficos do espectro (coloridos) são separados automaticamente; só as micrografias vêm marcadas para gravar. O logotipo, que se repete em toda página, é descartado. Do PDF, as imagens saem com a resolução do PDF; o `.docx` é melhor.

- **Micrografias.** As imagens são extraídas com a legenda. Quando aparecem no texto, o sistema lê também o aumento (500x, 2 kx), a tensão (kV), a distância de trabalho (WD), o detector (SE/BSE) e a barra de escala (µm).
- **Formato "longo"** de EDS: uma linha por elemento. Exemplos: `Element | Wt% | Wt% Sigma | Atomic %` (AZtec/INCA) ou `Ponto | Elemento | % Massa | % Atômico` (planilha feita à mão).
- **Formato "largo"**: uma linha por espectro (`Spectrum Label | C | O | Mg | Ca | Total`). Se o mesmo espectro aparecer nos dois formatos, os valores são juntados.
- **% atômico faltando**: o sistema calcula a partir do % em massa e avisa.

**Conferências e dicas:**

- **Soma em massa**: avisa quando a soma fica longe de 100%, o que pode indicar resultado não normalizado.
- **Recobrimento**: avisa quando aparecem Au, Pd ou Pt, que costumam vir da metalização da amostra.
- **Carbono**: o C do EDS é pouco confiável. É um elemento leve e aumenta quando a amostra é recoberta com carbono.
- **Dica de mineral**: a razão **Mg/(Ca+Mg)** de cada ponto ajuda a separar calcita (perto de 0) de dolomita (perto de 0,5). Outras dicas: Si + Al indica argilomineral, Fe + S indica pirita, Ca + S indica sulfato.
- **DRX × EDS**: o sistema compara o EDS com o DRX da mesma amostra. Exemplo: o DRX dá 5% de dolomita, mas o EDS mostra pontos com Ca ≈ Mg. Isso é só um **aviso para conferir**, e não um erro: o EDS mede um ponto, o DRX mede a amostra toda, então a diferença pode ser real.

## 4b. Arquivos reais do microscópio (dez/2026)

- **Excel do AZtec:** sai em português, com as colunas `Elemento | Tipo de Linha | Concentração Aparente | Razão k | Wt% | Sigma Wt% | Rótulo Padrão…`. O valor certo é o **Wt%**; a "Concentração Aparente" é um número intermediário do software e não serve. O Excel não traz o % atômico, então o sistema calcula.
- **TIFF do TESCAN VEGA3:** o próprio arquivo guarda o aumento, a tensão, a distância de trabalho, o detector e o tamanho do pixel. O sistema lê esses dados sozinho e converte a foto para PNG, porque o navegador não mostra TIFF; o TIFF original fica guardado.
- **Mapa de EDS:** é a foto colorida com cada elemento numa cor e os espectros marcados. Ela é guardada como um tipo próprio de imagem.
- **Amostras fora do banco:** DRX e MEV podem ser gravados só com o nome da amostra e o projeto, sem estar no banco de amostras. Se a amostra for cadastrada depois, dá para vincular.

## 5. O que preciso de vocês para fechar

1. **Um conjunto real de DRX** de uma amostra: o `.xrdml` e o que vocês exportam do HighScore (Peak List, Pattern List ou o relatório em Word). Os gráficos prontos do Origin (imagem) não servem para importar: neles o difratograma e as porcentagens viraram desenho.
2. ~~Um relatório real de MEV~~: recebido (AZtec, em PDF) e o leitor ajustado a ele. Falta o mesmo relatório em `.docx`, para confirmar a versão em Word, e o código de amostra de cada grupo.
3. **Licença das fichas**: confirmar qual banco o laboratório usa no HighScore (ICDD PDF-2, PDF-4+ ou COD) e se os picos de referência podem ser copiados para o catálogo.
4. **Antes e depois**: DRX e MEV são feitos antes **e** depois da acidificação? O sistema já guarda o "momento" (antes/depois) nos dois e compara no dashboard.
