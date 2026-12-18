// =============================================================================
// PDF -> blocos (parágrafos, tabelas, imagens), com o pdf.js (pacote pdfjs-dist).
//
// Pensado para os relatórios que os softwares de EDS exportam (ex.: AZtec, da Oxford): cada página tem o gráfico do
// espectro, a tabela Elemento | Line Type | Weight % | Weight % Sigma | Atomic % e, entre os grupos, a micrografia
// com os pontos marcados. O PDF não tem "tabela" de verdade, só textos soltos com posição; aqui:
//   • textos na mesma altura viram uma LINHA; pedaços colados ("29","-","Apr") viram uma célula só;
//   • linhas seguidas com 2 ou mais células viram uma TABELA, com as colunas alinhadas pela linha mais cheia
//     (o cabeçalho), então "Total | 100.00 | 100.00" cai nas colunas certas mesmo com células vazias;
//   • cabeçalho e rodapé que se repetem em todas as páginas (título, data, logotipo) são descartados;
//   • as imagens saem como PNG, na ordem da página, marcadas como "cinza" (micrografia) ou "colorida" (gráfico).
//
// No NAVEGADOR o pdf.js precisa saber onde está o "worker" dele; chame configurarPdf() uma vez (ver PROMPT.md).
// No Node (testes) funciona sem isso.
// =============================================================================
import { legendasPorVizinhanca, textoDe, type Bloco, type Celula, type Documento } from "./documento";
import { classificarImagem, codificarPng, type ClasseImagem } from "./pixels";

type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
let pdfjsCache: Promise<PdfJs> | null = null;
let workerSrc: string | null = null;

/** No navegador: configurarPdf(new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString()) */
export function configurarPdf(urlDoWorker: string) { workerSrc = urlDoWorker; }

async function pdfjs(): Promise<PdfJs> {
  pdfjsCache ??= import("pdfjs-dist/legacy/build/pdf.mjs").then((m) => {
    if (workerSrc) m.GlobalWorkerOptions.workerSrc = workerSrc;
    return m;
  });
  return pdfjsCache;
}

interface Pedaco { s: string; x: number; y: number; w: number }
interface Linha { y: number; celulas: { s: string; x0: number; x1: number }[] }
interface ImagemPdf { y: number; nome: string; largura: number; altura: number; png: Uint8Array; classe: ClasseImagem; assinatura: string }

export async function lerPdf(nome: string, dados: Uint8Array): Promise<Documento> {
  const m = await pdfjs();
  const pdf = await m.getDocument({ data: dados.slice(), verbosity: 0, isEvalSupported: false }).promise;
  const paginas: { linhas: Linha[]; imagens: ImagemPdf[]; altura: number }[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const pg = await pdf.getPage(n);
    const tc = await pg.getTextContent();
    const pedacos: Pedaco[] = [];
    for (const it of tc.items) {
      if (!("str" in it) || !it.str.trim()) continue;
      pedacos.push({ s: it.str, x: it.transform[4], y: it.transform[5], w: it.width });
    }
    paginas.push({ linhas: montarLinhas(pedacos), imagens: await imagensDaPagina(m, pg, n), altura: pg.view[3] - pg.view[1] });
  }

  // cabeçalho/rodapé (faixa de 12% no alto e embaixo da página) e logotipo repetidos em mais da metade das páginas;
  // o cabeçalho das tabelas também se repete, mas fica no meio da página e é mantido
  const naMargem = (l: Linha, altura: number) => l.y > altura * 0.88 || l.y < altura * 0.12;
  const metade = paginas.length / 2;
  const contaTexto = new Map<string, number>(), contaImg = new Map<string, number>();
  for (const p of paginas) {
    for (const t of new Set(p.linhas.map(textoDaLinha))) contaTexto.set(t, (contaTexto.get(t) ?? 0) + 1);
    for (const a of new Set(p.imagens.map((i) => i.assinatura))) contaImg.set(a, (contaImg.get(a) ?? 0) + 1);
  }
  const repetido = (c: Map<string, number>, k: string) => paginas.length >= 2 && (c.get(k) ?? 0) > metade;

  const blocos: Bloco[] = [];
  let nImg = 0;
  paginas.forEach((p, i) => {
    // texto e imagens na ordem de cima para baixo (no PDF, y cresce para cima)
    const itens: ({ y: number; linha: Linha } | { y: number; img: ImagemPdf })[] = [
      ...p.linhas.filter((l) => !(naMargem(l, p.altura) && repetido(contaTexto, textoDaLinha(l)))).map((linha) => ({ y: linha.y, linha })),
      ...p.imagens.filter((im) => !repetido(contaImg, im.assinatura)).map((img) => ({ y: img.y, img })),
    ].sort((a, b) => b.y - a.y);
    let grupo: Linha[] = [];
    const fecharGrupo = () => {
      if (grupo.length >= 2) blocos.push({ tipo: "tabela", linhas: alinharColunas(grupo) });
      else for (const l of grupo) blocos.push({ tipo: "paragrafo", texto: textoDaLinha(l) });
      grupo = [];
    };
    for (const it of itens) {
      if ("img" in it) {
        fecharGrupo();
        const im = it.img;
        blocos.push({ tipo: "imagem", nome: `pagina${i + 1}_imagem${++nImg}.png`, mime: "image/png", dados: im.png, legenda: null,
          pagina: i + 1, classe: im.classe, largura: im.largura, altura: im.altura });
        continue;
      }
      const l = it.linha;
      const anterior = grupo.at(-1);
      if (l.celulas.length >= 2 && (!anterior || anterior.y - l.y < 30)) { grupo.push(l); continue; }
      fecharGrupo();
      if (l.celulas.length >= 2) grupo.push(l); else blocos.push({ tipo: "paragrafo", texto: textoDaLinha(l) });
    }
    fecharGrupo();
  });
  legendasPorVizinhanca(blocos);
  await pdf.destroy();
  return { nomeArquivo: nome, formato: "pdf", blocos, texto: textoDe(blocos) };
}

const textoDaLinha = (l: Linha) => l.celulas.map((c) => c.s).join(" ").trim();

/** Agrupa os pedaços de texto por altura (tolerância de 3 pt) e junta pedaços colados numa célula só. */
function montarLinhas(pedacos: Pedaco[]): Linha[] {
  const ord = [...pedacos].sort((a, b) => b.y - a.y || a.x - b.x);
  const linhas: { y: number; p: Pedaco[] }[] = [];
  for (const p of ord) {
    const l = linhas.find((x) => Math.abs(x.y - p.y) <= 3);
    if (l) l.p.push(p); else linhas.push({ y: p.y, p: [p] });
  }
  return linhas.map(({ y, p }) => {
    p.sort((a, b) => a.x - b.x);
    const celulas: Linha["celulas"] = [];
    for (const q of p) {
      const ult = celulas.at(-1);
      const folga = ult ? q.x - ult.x1 : Infinity;
      if (ult && folga < 2.5) { ult.s += (folga > 1 ? " " : "") + q.s; ult.x1 = q.x + q.w; }
      else celulas.push({ s: q.s, x0: q.x, x1: q.x + q.w });
    }
    return { y, celulas };
  });
}

/** Põe cada célula na coluna de centro mais próximo, usando como modelo a linha com mais células. */
function alinharColunas(linhas: Linha[]): Celula[][] {
  const modelo = linhas.reduce((a, b) => (b.celulas.length > a.celulas.length ? b : a));
  const centros = modelo.celulas.map((c) => (c.x0 + c.x1) / 2);
  return linhas.map((l) => {
    const linha: Celula[] = centros.map(() => null);
    for (const c of l.celulas) {
      const meio = (c.x0 + c.x1) / 2;
      let k = 0;
      centros.forEach((x, j) => { if (Math.abs(x - meio) < Math.abs(centros[k] - meio)) k = j; });
      linha[k] = linha[k] == null ? c.s : `${linha[k]} ${c.s}`;
    }
    return linha;
  });
}

// ---------------------------------------------------------------------------
// Imagens: posição pela matriz de transformação, pixels pelo pdf.js, PNG gerado aqui
// ---------------------------------------------------------------------------
type Matriz = [number, number, number, number, number, number];
const mult = (m: Matriz, n: Matriz): Matriz => [
  n[0] * m[0] + n[1] * m[2], n[0] * m[1] + n[1] * m[3], n[2] * m[0] + n[3] * m[2], n[2] * m[1] + n[3] * m[3],
  n[4] * m[0] + n[5] * m[2] + m[4], n[4] * m[1] + n[5] * m[3] + m[5],
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function imagensDaPagina(m: PdfJs, pg: any, n: number): Promise<ImagemPdf[]> {
  const ops = await pg.getOperatorList();
  const saida: ImagemPdf[] = [];
  let ctm: Matriz = [1, 0, 0, 1, 0, 0];
  const pilha: Matriz[] = [];
  for (let i = 0; i < ops.fnArray.length; i++) {
    const f = ops.fnArray[i], a = ops.argsArray[i];
    if (f === m.OPS.save) pilha.push(ctm);
    else if (f === m.OPS.restore) ctm = pilha.pop() ?? ctm;
    else if (f === m.OPS.transform) ctm = mult(ctm, a as Matriz);
    else if (f === m.OPS.paintImageXObject) {
      const nome: string = a[0];
      const fonte = nome.startsWith("g_") ? pg.commonObjs : pg.objs;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const obj: any = await new Promise((ok) => fonte.get(nome, ok));
      if (!obj?.data || !obj.width || !obj.height) continue;          // imagem que o pdf.js não decodificou: ignora
      if (obj.width * obj.height < 64 * 64) continue;                  // ícones e enfeites
      const canais = obj.kind === 3 ? 4 : obj.kind === 2 ? 3 : 1;
      const topo = ctm[3] >= 0 ? ctm[5] + ctm[3] : ctm[5];
      saida.push({
        y: topo, nome: `p${n}_${nome}`, largura: obj.width, altura: obj.height,
        png: codificarPng(obj.width, obj.height, obj.data, obj.kind),
        classe: classificarImagem(obj.data, canais, obj.width, obj.height),
        assinatura: `${obj.width}x${obj.height}:${amostraBytes(obj.data)}`,
      });
    }
  }
  return saida;
}

function amostraBytes(d: Uint8Array | Uint8ClampedArray): string {
  let h = 0;
  const passo = Math.max(1, Math.floor(d.length / 4096));
  for (let i = 0; i < d.length; i += passo) h = (h * 31 + d[i]) >>> 0;
  return h.toString(36);
}
