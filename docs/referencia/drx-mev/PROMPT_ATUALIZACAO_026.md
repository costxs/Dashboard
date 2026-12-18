# Atualização do DRX/MEV: Excel do AZtec, TIFF do microscópio e análises sem amostra do banco

Esta atualização vem por cima do que já está construído no gerencial e no dashboard. Ela resolve três coisas vistas com arquivos reais:

1. **O Excel do AZtec não carregava os pontos ("0 espectros").** Havia três motivos:
   - o AZtec grava na planilha um tamanho de tabela menor que o real (a aba diz que acaba na linha 22, mas os dados vão até a 26);
   - as colunas vêm em português ("Elemento | Tipo de Linha | Concentração Aparente | Razão k | Wt% | Sigma Wt% …"), e a "Concentração Aparente" era confundida com a % em massa;
   - o logotipo do rodapé entrava como se fosse foto.

   Corrigido, e coberto por teste com um Excel fictício que reproduz essas três situações.
2. **Fotos em TIFF** (o formato que sai do microscópio TESCAN). Agora o sistema:
   - converte o TIFF para PNG, para aparecer no navegador, e guarda o TIFF original junto;
   - lê do próprio arquivo o aumento, a tensão (kV), a distância de trabalho (WD), o detector, o tamanho do pixel, a data e o equipamento.

   As imagens passam a ter três tipos:
   - **micrografia**: em tons de cinza;
   - **mapa de EDS**: o mapa colorido dos elementos;
   - **gráfico do espectro**.
3. **Amostra fora do banco.** O DRX e o MEV não precisam mais estar ligados a uma amostra do banco de amostras. Sem vínculo, a análise fica com o nome da amostra, como veio no arquivo, e com o projeto. Se depois a amostra entrar no banco, dá para vincular.

## O que vem no pacote

- `banco/20261216000026_drx_mev_sem_vinculo.sql`: a migração **026**. Rode depois da 025; ela pode rodar de novo sem erro. Ela muda o seguinte:
  - **`analise_drx` e `analise_mev`:** o `amostra_id` passa a ser opcional e entram as colunas `projeto_id` e `amostra_rotulo`. A regra é: ou tem amostra do banco, ou tem nome + projeto.
  - **`curvas` e `arquivos`:** ganham `projeto_id`.
  - **Acesso:** com amostra, vale o acesso da amostra; sem amostra, vale o do projeto. Isso cobre também as tabelas-filhas e o Storage, que ganhou a pasta `projetos/<projeto_id>/...`.
  - **`mev_imagens`:** ganha `tipo` (`micrografia`, `mapa_eds` ou `grafico_eds`) e `arquivo_original_id`, que aponta para o TIFF original.
  - **`vincular_analise_amostra(p_tabela, p_id, p_amostra)`:** liga uma análise sem vínculo a uma amostra do **mesmo projeto**, levando junto as curvas e os arquivos.
  - **View `v_analises_drx_mev`:** todas as análises de DRX e MEV, vinculadas ou não, com o nome da amostra e um resumo.
  - **View `v_mev_eds`:** passa a mostrar também as análises sem vínculo, com as colunas novas no fim.
- `drxmev/`, com o código, os testes e os fictícios. Os arquivos novos são estes:
  - `imagens.ts`: lê o TIFF e as condições gravadas pelo microscópio;
  - `pixels.ts`: classifica as imagens e gera o PNG;
  - `utif.d.ts`.

  Os outros arquivos foram atualizados. São 24 testes, e a parte de banco roda só com `PGPORTA_DRXMEV`.

## Prompt para o Claude Code (gerencial)

```
Atualize DRX/MEV com o pacote docs/referencia/drx-mev/ (leia PROMPT_ATUALIZACAO_026.md e ANALISE.md).
Migração 026 já rodada no Supabase.

0. npm install utif@3   (fflate e pdfjs-dist@4 já estão). Copie docs/referencia/drx-mev/drxmev/*.ts (todos, inclusive
   os novos imagens.ts, pixels.ts, utif.d.ts), ficticios/ e o gerador para src/drxmev/, substituindo. Não reescreva a
   lógica. npx vitest run src/drxmev

1. AMOSTRA SEM RESTRIÇÃO (DRX e MEV, na página "DRX / MEV" e na ficha da amostra):
   - O campo "Amostra" vira uma busca com sugestões do banco (compare com chaveAmostra() de lerMev.ts: "AB-012",
     "ab 012" e "AB012" são o mesmo). Pré-preencha com r.amostra (ou r.parametros.amostra no DRX).
   - Se escolher uma amostra do banco: gravar com { amostra_id }.
   - Se NÃO achar ou a pessoa preferir: opção "Amostra fora do banco — gravar só com o nome" (selo cinza "sem vínculo"):
     gravar com { projeto_id: projeto atual (o do seletor "Alternar projeto"), amostra_rotulo: texto do campo }.
     Nada obriga a ligar ao banco.
   - Vale para gravarDrx e gravarMev (mesmos parâmetros). Dentro da ficha de uma amostra, o padrão continua sendo ela.
   - Na lista de análises da página DRX / MEV, use a view v_analises_drx_mev (ensaio, amostra, vinculada, data,
     momento, resumo). Análises sem vínculo têm o botão "Vincular a amostra…": busca amostras do MESMO projeto e chama
     vincularAmostra(supabase, ensaio, id, amostra_id). Erro "outro projeto" -> mostre a mensagem como .aviso-erro.

2. MEV — IMPORTAR VÁRIOS ARQUIVOS DE UMA VEZ:
   - A área de soltar aceita .xlsx .docx .pdf .tif .tiff .png .jpg juntos (ex.: o Excel do EDS + a micrografia TIFF +
     o mapa de EDS TIFF). Use: const r = await lerMevArquivos(files.map(async…{ nome: f.name, dados: await f.arrayBuffer() }))
   - Cada imagem mostra um selo com im.tipo_imagem: "micrografia" (azul), "mapa de EDS" (roxo), "gráfico do espectro"
     (cinza). Micrografias e mapas vêm marcados para gravar; gráficos vêm desmarcados.
   - TIFF: a prévia usa im.dados (PNG já convertido). Se im.original existir, mostre "TIFF original será guardado".
     Campos aumento/detector/kV/WD/escala já vêm preenchidos pelo TIFF (im.aumento etc.); continuam editáveis.
     A data do ensaio vem de r.condicoes.data quando houver.
   - Gravar: gravarMev(supabase, { amostra_id | projeto_id + amostra_rotulo, resultado: r (ou o grupo), imagens: índices
     marcados, originais: os arquivos que NÃO são imagem (Excel/Word/PDF) como { nome, dados: file, mime } }).
     As imagens TIFF originais já vão junto de cada imagem (não repita nos originais).

3. DRX: mesma regra de amostra do item 1 (gravarDrx com { projeto_id, amostra_rotulo } quando fora do banco).

Verifique: npx tsc -b && npx oxlint src && npm run build. Teste com drxmev/ficticios/XX905_* (Excel + 2 TIFF):
1 ponto de EDS (C, O, Ca, linha K), 3 imagens (gráfico, micrografia 2000x BSE 15 kV, mapa de EDS).
```

## Prompt para o Claude Code (dashboard)

```
DRX/MEV no dashboard após a migração 026 (só leitura):
1. Página DRX / MEV: lista de v_analises_drx_mev com filtro "todas | vinculadas | sem vínculo"; análises sem vínculo
   aparecem com o nome da amostra e o selo cinza "fora do banco". Abrir uma análise mostra a mesma visualização da aba
   DRX ou MEV da ficha da amostra (difratograma/fases ou galeria/EDS), buscando pelo id da análise.
2. Galeria do MEV: selo por mev_imagens.tipo (micrografia | mapa de EDS | gráfico do espectro); ao abrir a imagem,
   se arquivo_original_id existir, link "baixar TIFF original" (createSignedUrl do arquivo original).
3. v_mev_eds agora traz também análises sem vínculo (coluna vinculada); onde a tela parte da amostra, filtre por
   amostra_id como antes.
Verifique: npx tsc -b && npm run build.
```
