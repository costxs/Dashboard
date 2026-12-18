# DRX e MEV: importação, catálogo de fichas cristalográficas e visualização

A ciência, o que o sistema faz e o que não faz, e o que falta confirmar estão em `ANALISE.md`.

> **Já construiu com este arquivo?** As mudanças seguintes estão em `PROMPT_ATUALIZACAO_026.md` (Excel do AZtec, TIFF, análises sem amostra do banco) e `PROMPT_ATUALIZACAO_027.md` (pontos de EDS na micrografia), nessa ordem.

**Onde colocar:** descompacte em `docs/referencia/drx-mev/` (no gerencial e no dashboard) e rode a migração **025** no Supabase, depois da 024. Instale no gerencial as bibliotecas que leem Word e PDF: `npm install fflate pdfjs-dist@4`.

## Arquivos

- `banco/20261213000025_drx_mev.sql`: a migração **025** (pode rodar de novo). Ela cria:
  - **`fichas_cristalograficas`**: catálogo compartilhado (código, banco, mineral, fórmula, sistema cristalino, cela, RIR, picos de referência);
  - **`analise_drx`**: condições da medida (ânodo, λ, 2θ inicial e final, passo, tempo, kV/mA, equipamento, software, momento antes/depois);
  - **`drx_fases`**: código e ficha, fórmula, score, fator de escala e deslocamento;
  - **`drx_picos`**: tabela nova com a lista de picos;
  - **`analise_mev`**: equipamento, software, kV, WD;
  - **`mev_eds`**: erro (sigma), linha (K/L/M) e tipo do ponto;
  - **`mev_imagens`**: tabela nova com as micrografias (o arquivo fica no Storage);
  - **`v_mev_eds`**: view nova do EDS com o código da amostra;
  - **`v_amostras`**: mesmas colunas de antes, mais no fim `drx_fases` ("Calcita 85% · Dolomita 12%"), `drx_calcita_pct`, `drx_dolomita_pct` e `n_micrografias`.
- `drxmev/`, com o código:
  - `documento.ts`: lê Word, Excel, PDF e texto e devolve parágrafos, tabelas e imagens, na ordem;
  - `pdf.ts`: a parte do PDF (pdf.js): monta as tabelas pela posição dos textos e tira as imagens como PNG;
  - `cores.ts`: diz se uma imagem é micrografia (cinza) ou gráfico do espectro (colorida);
  - `lerDrx.ts`: `.xrdml`, Peak List, Pattern List e relatório do HighScore; lei de Bragg e conferências;
  - `lerMev.ts`: relatório de MEV-EDS em Word, Excel ou PDF (inclusive o do AZtec, com várias amostras num arquivo); dicas de mineral; conferência DRX × EDS;
  - `gravarDrxMev.ts`: grava tudo, e desfaz o que já tinha gravado se algum passo falhar.
- `drxmev/`, com os testes e os dados fictícios:
  - `drxmev.test.ts`: 20 testes; a parte de banco roda só com `PGPORTA_DRXMEV`;
  - `ficticios/`: arquivos fictícios no formato do HighScore e dos relatórios de MEV (inclusive um no estilo do AZtec, em PDF e Word, com duas amostras), mais o `esperado.json`;
  - o gerador `gerar_ficticios.py`.
- `teste/`, para os testes de banco:
  - `sbPg.ts`: atualizado, agora simula também o `storage.upload`/`remove`;
  - `supabase_stub.sql` e `pg.sh`.

## Prompt para o Claude Code (gerencial)

```
Implemente DRX e MEV no gerencial (migração 025 já rodada). Leia docs/referencia/drx-mev/ANALISE.md.

0. npm install fflate pdfjs-dist@4. No main.tsx, uma vez:
     import { configurarPdf } from "./drxmev/pdf";
     configurarPdf(new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString());
   Copie docs/referencia/drx-mev/drxmev/*.ts para src/drxmev/ (com ficticios/ e o gerador) e
   teste/sbPg.ts para src/teste/sbPg.ts (substitui; ganhou storage). Não reescreva a lógica.
   npx vitest run src/drxmev   (a parte de banco é pulada sem PGPORTA_DRXMEV)

1. AMOSTRA › ficha › aba DRX — "Importar DRX":
   - Área de soltar arquivos (vários de uma vez): .xrdml, .csv, .txt, .xy, .asc, .xlsx, .docx.
     const r = await lerDrx(await Promise.all(files.map(async f => ({ nome: f.name, dados: await f.arrayBuffer() }))))
   - Mostre r.arquivos ("XX901.xrdml: difratograma (3893 pontos), condições da medida") e r.problemas no visual
     ERRO/AVISO/CORRIGIDO de sempre. Se r.parametros.amostra existir e for diferente do código da ficha, .aviso-erro
     "Os arquivos parecem ser da amostra X" (deixa gravar mesmo assim, com confirmação).
   - Prévia:
       • cartão "Condições": ânodo, λ (Kα1), kV/mA, 2θ de–até, passo, tempo por passo, equipamento, software, data;
       • gráfico do difratograma (Recharts LineChart, x = 2θ (°), y = contagens, linha #c8102e 1px, sem pontos;
         acima de 3000 pontos, reduza para exibição pegando mín./máx. por faixa) com marcas verticais curtas nos picos
         (r.picos), cor por fase (pico.fase -> fase com o mesmo nome_original);
       • tabela de fases: mineral, código da ficha, banco (select ICDD | COD | ICSD | AMCSD | outro, editável — muda
         r.fases[i].banco), score, fator de escala, % semiquant, e a soma no rodapé;
       • tabela de picos recolhível (2θ, d, altura, largura, % rel., fase).
   - Campos: momento (antes | depois), data do ensaio (padrão: data da medida), responsável, método (padrão
     semiquantitativo se houver %; senão qualitativo), banco de referência (texto, ex.: "ICDD PDF-4+ 2024").
   - Gravar (btn-primary): gravarDrx(supabase, { amostra_id, resultado: r, momento, data_ensaio, responsavel, metodo,
     banco_referencia, originais: files.map(f => ({ nome: f.name, dados: f, mime: f.type })) }).
     Sucesso: "DRX gravado: 3 fases, 13 picos, difratograma com 3893 pontos (2 fichas novas no catálogo)".
   - Lista das análises de DRX da amostra (data, momento, fases resumidas, botão Excluir com confirmação —
     ao excluir, apague também as curvas e os arquivos da análise no Storage).

2. AMOSTRA › ficha › aba MEV — "Importar relatório (Word, Excel ou PDF)":
   - const r = await lerMev(file.name, await file.arrayBuffer())   (aceita .docx, .xlsx, .pdf)
   - GRUPOS: se r.grupos > 1, o relatório tem várias micrografias, cada uma com os seus pontos (o AZtec junta
     amostras diferentes num arquivo só; o nome da amostra fica dentro da imagem e não dá para ler). Mostre um
     cartão por grupo (separarGrupos(r)) com a micrografia em miniatura e um seletor de amostra (busca por código);
     o grupo da amostra aberta vem pré-selecionado no grupo 1. "Não gravar este grupo" também é opção.
   - Prévia (por grupo):
       • galeria das imagens (URL.createObjectURL(new Blob([im.dados], { type: im.mime }))), cada uma com
         checkbox "gravar", legenda, aumento, detector, kV, WD e escala editáveis. im.tipo_imagem = "micrografia"
         vem marcada; "grafico_eds" (o gráfico colorido do espectro) vem desmarcada, com o selo "gráfico do
         espectro". Imagens com exibivel = false aparecem desmarcadas com o aviso "salve como PNG/JPEG";
       • uma tabela por espectro (rótulo editável; tipo ponto | área | mapa | espectro): elemento, linha, % massa,
         ± sigma, % atômico, total; abaixo, as dicas sugestaoMineral(e.elementos) como selos azuis e a razão
         Mg/(Ca+Mg) (razaoMgCaMg);
       • conferência com o DRX: busque as fases do DRX "antes" mais recente da amostra (analise_drx + drx_fases) e
         mostre conferirDrxEds(fases, r.espectros) como AVISO (laranja, texto "conferir").
   - Campos: momento, data, responsável, descrição; condições gerais (r.condicoes) editáveis.
   - Gravar: para cada grupo com amostra escolhida, gravarMev(supabase, { amostra_id, resultado: grupo, momento,
     data_ensaio, responsavel, descricao, imagens: índices marcados (dentro de grupo.imagens), original: { nome:
     file.name, dados: file, mime: file.type } }). Sucesso: "MEV gravado em 2 amostras: AB1 (4 pontos, 1 micrografia),
     AB2 (3 pontos, 1 micrografia)".
   - Lista das análises de MEV da amostra com miniaturas (createSignedUrl do Storage).
   - Entrada manual (alternativa): tabela de EDS digitável (colar do Excel) + envio de imagens avulsas.

3. IMPORTAR PLANILHA › "DRX / MEV em lote": soltar muitos arquivos; agrupe por codigoNoNome(nome) (ou pelo código
   lido); case com amostras pelo código; uma linha por amostra com o que foi reconhecido e os problemas; "Gravar
   selecionadas" chama gravarDrx/gravarMev por amostra, com barra de progresso. Amostra não encontrada: listar e pular.

4. CATÁLOGOS › "Fichas cristalográficas": tabela de fichas_cristalograficas (código, banco, mineral, fórmula, sistema
   cristalino, nº de análises que usam — count em drx_fases por id_ficha). Editar: sistema cristalino, grupo espacial,
   a/b/c/α/β/γ, RIR, fonte, observações e "picos de referência" (colar tabela d | 2θ | I rel. | hkl -> jsonb). Ao editar
   picos de ficha do banco ICDD, mostre .aviso-info "Confira a licença do ICDD antes de copiar picos de referência".

Verifique: npx tsc -b && npx oxlint src && npm run build; importe os fictícios de drxmev/ficticios e confira com
esperado.json.
```

## Prompt para o Claude Code (dashboard)

```
DRX e MEV no dashboard (migração 025, só leitura). Leia docs/referencia/drx-mev/ANALISE.md.

1. Ficha da amostra › DRX:
   - seletor da análise (data · momento); cartões: ânodo/λ, faixa de 2θ, passo, método, banco de referência;
   - difratograma: curva "Difratograma" (curvas + curva_pontos da análise), linha #c8102e, x = 2θ (°), y = contagens;
     reduza para ~2000 pontos na exibição (mín./máx. por faixa); zoom por arraste no eixo x;
   - marcas dos picos (drx_picos) coloridas por fase, com legenda das fases;
   - "Sobrepor fichas": para cada fase cuja ficha tem picos_referencia, um toggle que desenha barras verticais na
     posição 2θ de cada pico de referência, com altura proporcional a i_rel (escalada ao maior pico medido);
   - composição: barras horizontais com o % de cada fase (ordem decrescente) e a tabela (mineral, ficha, banco, score,
     %); se houver análise "antes" e "depois", barras agrupadas antes × depois (cores #2a78d6 e #eb6834).
2. Banco de amostras: coluna "Mineralogia (DRX)" = v_amostras.drx_fases; filtro "Dolomita ≥ x%" e "Calcita ≥ x%"
   (drx_dolomita_pct / drx_calcita_pct).
3. Ficha da amostra › MEV:
   - galeria das micrografias (mev_imagens + arquivos; createSignedUrl), miniaturas em grade; ao clicar, abre ampliada
     com legenda, aumento, detector, kV, WD e escala;
   - EDS (v_mev_eds): seletor do ponto; barras de % atômico por elemento (uma cor só, #1f4e9c) e tabela com % massa ±
     sigma e % atômico; selo com a dica de mineral (use sugestaoMineral e razaoMgCaMg de drxmev/lerMev.ts);
   - aviso laranja de conferência DRX × EDS (conferirDrxEds) quando houver DRX da amostra.
Sem dois eixos Y. Números com vírgula. Verifique: npx tsc -b && npm run build.
```
