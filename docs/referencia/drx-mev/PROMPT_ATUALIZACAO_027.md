# Atualização do MEV: pontos de EDS na micrografia (passar o mouse mostra a composição)

**O problema.** O relatório do AZtec traz a micrografia com os pontos 1, 2, 3, 4 desenhados na foto, mas guarda a posição de cada ponto só como desenho, e não como dado. A tabela de cada ponto vem separada. Por isso o sistema não tinha como ligar a bolinha da foto à tabela.

Além disso, o primeiro ponto do relatório em Word recebia como nome o título do relatório, em vez de "Espectro 1". Isso foi corrigido no leitor, e o teste cobre esse caso.

**A solução.** Na importação, a pessoa clica uma vez em cima de cada número da foto. A tela vai pedindo "Espectro 1", "Espectro 2"… na ordem, e cada clique leva menos de um segundo. As posições ficam gravadas. Daí em diante, no gerencial e no dashboard, passar o mouse (ou tocar) numa bolinha mostra o cartão daquele ponto, com:
- os elementos em % atômico e % em massa ± sigma;
- a razão Mg/(Ca+Mg);
- a dica de mineral.

Passar o mouse numa linha da tabela de EDS também destaca a bolinha.

O sistema não tenta ler os números desenhados na foto. Isso foi testado na imagem real: as áreas claras da rocha se confundem com os números, e o resultado não é confiável. O clique é seguro e só precisa ser feito uma vez.

## O que vem no pacote

- `banco/20261216000027_mev_pontos_na_imagem.sql`: a migração **027**. Rode depois da 026; ela pode rodar de novo sem erro. Ela cria:
  - **`mev_pontos_imagem`:** uma linha por ponto, com a imagem, o rótulo do ponto (igual a `mev_eds.ponto`) e as posições x e y de 0 a 1. Para uma área, guarda também largura e altura. O acesso segue o da análise.
  - **View `v_mev_pontos`:** os pontos já com a composição em `jsonb`, do elemento com maior % atômico para o menor. É o que o dashboard precisa para desenhar tudo de uma vez.
- `drxmev/MicrografiaComPontos.tsx`: o componente React, sem dependência além do React. Funciona em modo leitura e em modo edição (clicar para marcar, arrastar para ajustar, × para tirar).
- `drxmev/eds.ts`: a química do EDS (% atômico, Mg/(Ca+Mg), dica de mineral) num arquivo separado. Assim o dashboard usa o componente sem carregar o leitor de Excel, Word e PDF.
- `drxmev/gravarDrxMev.ts`:
  - `gravarMev` grava os pontos de cada imagem (`imagem.pontos`);
  - `salvarPontos(sb, imagem_id, pontos)` marca ou remarca os pontos de uma imagem já gravada.

São 25 testes.

## Prompt para o Claude Code (gerencial)

```
MEV: pontos de EDS na micrografia (migração 027 já rodada). Leia docs/referencia/drx-mev/PROMPT_ATUALIZACAO_027.md.

0. Copie docs/referencia/drx-mev/drxmev/*.ts e *.tsx para src/drxmev/ (substitui; novos: eds.ts, MicrografiaComPontos.tsx).
   npx vitest run src/drxmev

1. IMPORTAR MEV (prévia, por grupo): para cada imagem marcada para gravar com tipo_imagem "micrografia" ou "mapa_eds",
   mostre o componente em modo edição:
     <MicrografiaComPontos src={urlDaPrevia} pontos={im.pontos ?? []} espectros={grupo.espectros}
        editavel onChange={(p) => atualizarImagem(i, { pontos: p })} ativo={pontoAtivo} onAtivo={setPontoAtivo} />
   - Em cima: "Clique na foto em cima de cada número" (o componente já mostra os chips Espectro 1…n e o que falta).
   - A tabela de EDS do grupo, ao lado, usa o mesmo pontoAtivo/setPontoAtivo (linha com o mouse em cima = bolinha
     destacada, e vice-versa).
   - Marcar é opcional: dá para gravar sem marcar todos (mostre "2 de 4 pontos marcados" em cinza, sem bloquear).
   - gravarMev já grava im.pontos junto de cada imagem.
2. ANÁLISE DE MEV JÁ GRAVADA (aba MEV / página DRX-MEV): botão "Marcar pontos na foto" em cada micrografia abre o
   componente em modo edição com os pontos de v_mev_pontos (ponto, x, y, largura, altura) e os espectros da análise
   (mev_eds agrupado por ponto). "Salvar posições" -> salvarPontos(supabase, imagem_id, pontos).

Verifique: npx tsc -b && npx oxlint src && npm run build.
```

## Prompt para o Claude Code (dashboard)

```
MEV no dashboard: pontos de EDS na micrografia (migração 027). Copie drxmev/eds.ts e drxmev/MicrografiaComPontos.tsx
(só esses dois: o dashboard não precisa do leitor de arquivos).

Na galeria do MEV, ao abrir uma micrografia ou mapa de EDS que tenha pontos (select * from v_mev_pontos where imagem_id = …):
  <MicrografiaComPontos src={urlAssinada} pontos={linhas} espectros={linhas.map(l => ({ rotulo: l.ponto,
     elementos: l.elementos.map(e => ({ ...e, linha: null })) }))} ativo={ativo} onAtivo={setAtivo} />
Ao lado, a tabela de EDS (% atômico por ponto) com o mesmo ativo/onAtivo. Imagem sem pontos marcados: mostra só a foto
(como hoje). Na miniatura da galeria, um selo "4 pontos" quando houver.
Verifique: npx tsc -b && npm run build.
```
