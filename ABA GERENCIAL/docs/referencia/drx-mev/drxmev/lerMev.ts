// =============================================================================
// MEV (microscópio eletrônico de varredura) + EDS: lê o relatório em Word (.docx) ou Excel (.xlsx).
//
// O que sai de um MEV-EDS: MICROGRAFIAS (fotos de alta ampliação da superfície da rocha) e a COMPOSIÇÃO QUÍMICA
// medida pelo EDS em pontos ou áreas da foto (quanto de cada elemento: % em massa e % atômico).
// O leitor aceita os formatos mais comuns dos softwares (AZtec/INCA da Oxford, Esprit da Bruker) e planilhas feitas
// à mão em português:
//   formato "longo": uma linha por elemento  -> Elemento | Wt% | Wt% Sigma | Atomic %   (ou Elemento | % Massa | % Atômico)
//   formato "largo": uma linha por espectro  -> Spectrum Label | C | O | Mg | Ca | Total
// As imagens do Word são extraídas com a legenda; aumento, tensão (kV), distância de trabalho (WD) e detector
// (SE/BSE) são lidos da legenda ou do texto, quando aparecem.
// =============================================================================
import { classeDaImagem } from "./cores";
import { massaParaAtomico, razaoMgCaMg, type ElementoEds, type PontoNaImagem } from "./eds";
export { MASSA_ATOMICA, massaParaAtomico, razaoMgCaMg, sugestaoMineral, type ElementoEds, type PontoNaImagem } from "./eds";
import { lerTiff } from "./imagens";
import { lerDocumento, normalizarRotulo, num, type Aviso, type Bloco, type Celula } from "./documento";

export interface EspectroEds {
  rotulo: string; tipo: "ponto" | "área" | "mapa" | "espectro"; elementos: ElementoEds[]; total_massa: number | null;
  /** grupo = uma micrografia com os seus pontos (num relatório com várias amostras, um grupo por amostra/região) */
  grupo: number;
}
export interface CondicoesMev { aumento: string | null; detector: string | null; tensao_kv: number | null; distancia_trabalho_mm: number | null; escala: string | null }
export interface ImagemMev extends CondicoesMev {
  nome: string; mime: string; dados: Uint8Array; legenda: string | null; exibivel: boolean;
  /** "micrografia" (cinza), "mapa_eds" (mapa colorido de elementos) ou "grafico_eds" (espectro, logotipo); sem verificação = micrografia */
  tipo_imagem: "micrografia" | "mapa_eds" | "grafico_eds";
  grupo: number;
  /** TIFF original (a imagem em `dados` é o PNG convertido, para mostrar no navegador) */
  original?: { nome: string; dados: Uint8Array; mime: string };
  /** condições lidas do próprio arquivo do microscópio (TIFF): tamanho do pixel, data, equipamento */
  pixel_nm?: number | null; data?: string | null; equipamento?: string | null;
  /** onde fica cada ponto de EDS nesta imagem (marcado na tela clicando na foto); x, y de 0 a 1 */
  pontos?: PontoNaImagem[];
}
export interface ResultadoMev {
  amostra: string | null;
  espectros: EspectroEds[];
  imagens: ImagemMev[];
  /** quantos grupos (micrografia + pontos) o relatório tem */
  grupos: number;
  condicoes: CondicoesMev & { equipamento: string | null; software: string | null; data?: string | null };
  problemas: Aviso[];
}

// ---------------------------------------------------------------------------
// Elementos
// ---------------------------------------------------------------------------
export const SIMBOLOS = new Set(("H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr " +
  "Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At " +
  "Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr").split(" "));
const NOMES: Record<string, string> = {
  carbon: "C", carbono: "C", oxygen: "O", oxigenio: "O", sodium: "Na", sodio: "Na", magnesium: "Mg", magnesio: "Mg",
  aluminium: "Al", aluminum: "Al", aluminio: "Al", silicon: "Si", silicio: "Si", phosphorus: "P", fosforo: "P", sulfur: "S",
  sulphur: "S", enxofre: "S", chlorine: "Cl", cloro: "Cl", potassium: "K", potassio: "K", calcium: "Ca", calcio: "Ca",
  titanium: "Ti", titanio: "Ti", manganese: "Mn", manganes: "Mn", iron: "Fe", ferro: "Fe", strontium: "Sr", estroncio: "Sr",
  barium: "Ba", bario: "Ba", gold: "Au", ouro: "Au", palladium: "Pd", paladio: "Pd", platinum: "Pt", platina: "Pt",
  fluorine: "F", fluor: "F", nitrogen: "N", nitrogenio: "N", copper: "Cu", cobre: "Cu", zinc: "Zn", zinco: "Zn",
};

/** "Ca", "Ca K", "CaK", "Ca Kα", "Calcium" -> { elemento, linha } */
export function lerElemento(v: Celula): { elemento: string; linha: string | null } | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const m = /^([A-Z][a-z]?)\s*[-_]?\s*(K|L|M)?(?:[αβa]\d?|\s*series)?$/.exec(s);
  if (m && SIMBOLOS.has(m[1])) return { elemento: m[1], linha: m[2] ?? null };
  const nome = NOMES[normalizarRotulo(s).replace(/\s*\(.*\)$/, "")];
  return nome ? { elemento: nome, linha: null } : null;
}

// ---------------------------------------------------------------------------
// Tabelas de EDS
// ---------------------------------------------------------------------------
const PULAR = /^(total|totals|totais|soma|sum|mean|media|média|std\.?\s*dev|std\.?\s*deviation|desvio|desvio padrao|max\.?|min\.?|maximo|minimo)$/i;
const COL = {
  elemento: /^(el|elem|element|elemento|elementos|el\.)$/,
  massa: /wt\s*%|weight\s*%|^wt\.?\s*%|norm\.?\s*c\s*\[?wt|% ?(em )?massa|% ?peso|massa ?\(%\)|peso ?\(%\)|^conc/,
  sigma: /sigma|σ|error|erro|desvio/,
  atomico: /at(omic|omico|\.)?\s*%|atom\.?\s*c|% ?atomic|% ?at(omico)?\b|atomico ?\(%\)/,
  linha: /^(line|linha|series|serie|line type|tipo de linha)$/,
  ponto: /^(ponto|point|spectrum|espectro|spectrum label|area|área|regiao|região|local)$/,
};
const tipoDoRotulo = (r: string): EspectroEds["tipo"] =>
  /map|mapa/i.test(r) ? "mapa" : /área|area|regi/i.test(r) ? "área" : /ponto|point|pt\b/i.test(r) ? "ponto" : "espectro";

function rotuloDeContexto(blocos: Bloco[], i: number): string | null {
  for (let k = i - 1; k >= Math.max(0, i - 3); k--) {
    const b = blocos[k];
    if (b.tipo === "paragrafo") {
      if (/^\d{1,3}$/.test(b.texto.trim())) return `Espectro ${b.texto.trim()}`;   // AZtec: só o número do ponto
      const m = /((?:sum\s+)?spectrum|espectro|ponto|point|área|area|região|regiao|mapa|map|eds)\s*[:#-]?\s*([\w.-]*)/i.exec(b.texto);
      if (m && b.texto.length <= 80) return b.texto.replace(/[:\s]+$/, "");
    }
  }
  return null;
}
const unidadeDeContexto = (blocos: Bloco[], i: number): "massa" | "atomico" | null => {
  for (let k = i - 1; k >= Math.max(0, i - 4); k--) {
    const b = blocos[k];
    if (b.tipo !== "paragrafo") continue;
    const t = normalizarRotulo(b.texto);
    if (/atomic|atomico|at\.?\s*%/.test(t)) return "atomico";
    if (/weight|wt\s*%|massa|peso/.test(t)) return "massa";
  }
  return null;
};

function colunasLongas(cab: string[]) {
  const achar = (re: RegExp, alem: (c: string) => boolean = () => true) => cab.findIndex((c) => c && re.test(c) && alem(c));
  const massaNorm = cab.findIndex((c) => /norm\.?\s*c/.test(c) && /wt/.test(c));
  return {
    elemento: achar(COL.elemento),
    // "Concentração Aparente" e "Razão k" (AZtec) não são a % em massa final
    massa: massaNorm >= 0 ? massaNorm : achar(COL.massa, (c) => !COL.sigma.test(c) && !/unn|aparente|apparent|razao k|k ratio/.test(c)),
    sigma: achar(COL.sigma, (c) => /wt|massa|peso|sigma|σ|1 sigma|error/.test(c)),
    atomico: achar(COL.atomico, (c) => !COL.sigma.test(c)),
    linha: achar(COL.linha),
    ponto: achar(COL.ponto),
  };
}

function lerTabelaEds(linhas: Celula[][], contexto: { rotulo: string | null; unidade: "massa" | "atomico" | null }, padraoRotulo: () => string): EspectroEds[] {
  // 1) formato longo: cabeçalho com "Elemento" e % em massa ou % atômico
  for (let i = 0; i < Math.min(linhas.length, 30); i++) {
    const cab = linhas[i].map(normalizarRotulo);
    const c = colunasLongas(cab);
    if (c.elemento < 0 && c.ponto < 0) continue;
    if (c.massa < 0 && c.atomico < 0) continue;
    const colEl = c.elemento >= 0 ? c.elemento : -1;
    if (colEl < 0) continue;
    // AZtec põe o número do ponto numa linha da própria tabela, acima do cabeçalho: vale mais que o texto de fora
    // (o parágrafo antes da tabela pode ser o título do relatório)
    for (let k = i - 1; k >= 0; k--) {
      const cheias = linhas[k].filter((x) => x != null && String(x).trim()).map((x) => String(x).trim());
      if (cheias.length === 1 && cheias[0].length <= 40) { contexto = { ...contexto, rotulo: /^\d{1,3}$/.test(cheias[0]) ? `Espectro ${cheias[0]}` : cheias[0] }; break; }
    }
    const grupos = new Map<string, EspectroEds>();
    let ultimoPonto: string | null = null, rotuloPadrao: string | null = null;
    const padrao = () => (rotuloPadrao ??= padraoRotulo());   // um rótulo por tabela, não por linha
    for (let j = i + 1; j < linhas.length; j++) {
      const l = linhas[j];
      const pontoCel = c.ponto >= 0 && l[c.ponto] != null && String(l[c.ponto]).trim() ? String(l[c.ponto]).trim() : null;
      if (pontoCel) ultimoPonto = pontoCel;
      const bruto = String(l[colEl] ?? "").trim();
      if (PULAR.test(bruto)) {
        const r = ultimoPonto ?? contexto.rotulo ?? "";
        const g = grupos.get(r); if (g && c.massa >= 0) g.total_massa = num(l[c.massa]);
        continue;
      }
      const el = lerElemento(bruto);
      if (!el) { if (grupos.size && !l.some((x) => x != null && String(x).trim())) continue; if (grupos.size && !pontoCel) break; continue; }
      const rotulo = ultimoPonto ?? contexto.rotulo ?? padrao();
      if (!grupos.has(rotulo)) grupos.set(rotulo, { rotulo, tipo: tipoDoRotulo(rotulo), elementos: [], total_massa: null, grupo: 1 });
      grupos.get(rotulo)!.elementos.push({
        elemento: el.elemento, linha: el.linha ?? (c.linha >= 0 ? (/\b([KLMN])\b/.exec(String(l[c.linha] ?? ""))?.[1] ?? (String(l[c.linha] ?? "").trim() || null)) : null),
        pct_massa: c.massa >= 0 ? num(l[c.massa]) : null, sigma_pct_massa: c.sigma >= 0 ? num(l[c.sigma]) : null,
        pct_atomico: c.atomico >= 0 ? num(l[c.atomico]) : null,
      });
    }
    if (grupos.size) return [...grupos.values()];
  }
  // 2) formato largo: cabeçalho com vários símbolos de elemento
  for (let i = 0; i < Math.min(linhas.length, 30); i++) {
    const cab = linhas[i];
    const cols = cab.map((v, j) => ({ j, el: lerElemento(v) })).filter((x) => x.el);
    if (cols.length < 2) continue;
    const primeira = normalizarRotulo(cab[0]);
    const unidade = /atomic|atomico|at\s*%/.test(primeira) ? "atomico" : /weight|wt|massa|peso/.test(primeira) ? "massa" : contexto.unidade ?? "massa";
    const colTotal = cab.findIndex((v) => PULAR.test(String(v ?? "").trim()));
    const out: EspectroEds[] = [];
    for (let j = i + 1; j < linhas.length; j++) {
      const l = linhas[j];
      const rotulo = String(l[0] ?? "").trim();
      if (!rotulo) { if (out.length) break; continue; }
      if (PULAR.test(rotulo)) continue;
      const valores = cols.map((c) => ({ ...c, v: num(l[c.j]) }));
      if (valores.every((v) => v.v == null)) continue;
      out.push({
        rotulo, tipo: tipoDoRotulo(rotulo), grupo: 1, total_massa: unidade === "massa" && colTotal >= 0 ? num(l[colTotal]) : null,
        elementos: valores.filter((v) => v.v != null).map((v) => ({ elemento: v.el!.elemento, linha: v.el!.linha,
          pct_massa: unidade === "massa" ? v.v : null, sigma_pct_massa: null, pct_atomico: unidade === "atomico" ? v.v : null })),
      });
    }
    if (out.length) return out;
  }
  return [];
}

/** Os dois espectros podem ser o mesmo ponto? (nenhum valor do mesmo elemento discorda) */
function compativeis(a: EspectroEds, b: EspectroEds): boolean {
  const difere = (x: number | null, y: number | null) => x != null && y != null && Math.abs(x - y) > 0.05;
  return b.elementos.every((e) => { const o = a.elementos.find((x) => x.elemento === e.elemento); return !o || (!difere(o.pct_massa, e.pct_massa) && !difere(o.pct_atomico, e.pct_atomico)); });
}

/** Junta espectros com o mesmo rótulo e grupo (ex.: uma tabela em % massa e outra em % atômico). Mesmo rótulo com
 *  valores diferentes é outro ponto: fica separado, com "(2)" no nome. */
function juntar(espectros: EspectroEds[]): EspectroEds[] {
  const m = new Map<string, EspectroEds>();
  for (const e of espectros) {
    let k = `${e.grupo}|${normalizarRotulo(e.rotulo)}`, n = 1;
    while (m.has(k) && !compativeis(m.get(k)!, e)) { n++; k = `${e.grupo}|${normalizarRotulo(e.rotulo)} (${n})`; }
    const ja = m.get(k);
    if (!ja) { m.set(k, { ...e, rotulo: n > 1 ? `${e.rotulo} (${n})` : e.rotulo, elementos: e.elementos.map((x) => ({ ...x })) }); continue; }
    ja.total_massa ??= e.total_massa;
    for (const el of e.elementos) {
      const alvo = ja.elementos.find((x) => x.elemento === el.elemento);
      if (!alvo) ja.elementos.push({ ...el });
      else { alvo.pct_massa ??= el.pct_massa; alvo.pct_atomico ??= el.pct_atomico; alvo.sigma_pct_massa ??= el.sigma_pct_massa; alvo.linha ??= el.linha; }
    }
  }
  return [...m.values()];
}

/** % em massa -> % atômico (quando a tabela não traz o atômico). */

// ---------------------------------------------------------------------------
// Condições do MEV (legendas e texto)
// ---------------------------------------------------------------------------
/** "x 500", "500 X", "2.00 kx", "2,5kX" -> "500x", "2000x", "2500x" */
export function aumentoPadrao(v: string): string {
  const m = /([\d.,]+)\s*(k?)/i.exec(v.replace(/[x×]/gi, " "));
  const n = num(m?.[1]);
  if (n == null) return v.trim();
  return `${Math.round(n * (m![2] ? 1000 : 1))}x`;
}
export function lerCondicoes(texto: string): CondicoesMev {
  const t = texto.replace(/ /g, " ");
  const aum = /(?:mag(?:nification)?|aumento|ampliação|ampliacao)\s*[=:]?\s*([\d.,]+\s*(?:k\s*)?[x×])/i.exec(t)?.[1]
    ?? /(?:^|[\s(])([x×]\s*[\d.,]+\s*k?|[\d.,]+\s*k?\s*[x×])(?=[\s),.;]|$)/i.exec(t)?.[1] ?? null;
  const kv = /(?:eht|hv|acc\.?\s*v(?:olt)?|tens[ãa]o|voltage)?\s*[=:]?\s*([\d.,]+)\s*kV/i.exec(t)?.[1];
  const wd = /(?:wd|working distance|dist[âa]ncia de trabalho)\s*[=:]?\s*([\d.,]+)\s*mm/i.exec(t)?.[1];
  const det = /(?:detector|signal|sinal)\s*[=:]?\s*([A-Za-z0-9+-]{2,12})/i.exec(t)?.[1]
    ?? /\b(BSE|BSED|BSD|SE2?|ETD|CBS|InLens|LFD)\b/.exec(t)?.[1] ?? null;
  // barra de escala: µm/nm primeiro; mm só se não for a distância de trabalho
  const esc = /(\d+(?:[.,]\d+)?)\s*(µm|μm|um|nm)(?![a-z])/i.exec(t)
    ?? /(?<!wd\s*[=:]?\s*|distance\s*[=:]?\s*|trabalho\s*[=:]?\s*)(\d+(?:[.,]\d+)?)\s*(mm)\b(?![\s\S]{0,3}wd)/i.exec(t.replace(/(wd|working distance|dist[âa]ncia de trabalho)\s*[=:]?\s*[\d.,]+\s*mm/gi, ""));
  return {
    aumento: aum ? aumentoPadrao(aum) : null,
    detector: det, tensao_kv: num(kv), distancia_trabalho_mm: num(wd),
    escala: esc ? `${esc[1]} ${esc[2].replace(/u|μ/, "µ")}` : null,
  };
}

// ---------------------------------------------------------------------------
export async function lerMev(nome: string, dados: ArrayBuffer | Uint8Array): Promise<ResultadoMev> {
  const doc = await lerDocumento(nome, dados);
  const problemas: Aviso[] = [];
  const av = (severidade: Aviso["severidade"], campo: string, mensagem: string) => problemas.push({ severidade, campo, mensagem });
  let n = 0;
  const padraoRotulo = () => `Espectro ${++n}`;
  const brutos: EspectroEds[] = [];
  const imagens: ImagemMev[] = [];
  // grupo: começa um novo a cada micrografia que aparece DEPOIS de pontos de EDS (relatório com várias amostras/regiões)
  let grupo = 1, pontosNoGrupo = false;
  const tiffs = new Map<Bloco, ImagemMev>();
  for (const b of doc.blocos) {
    if (b.tipo !== "imagem") continue;
    if (/tiff?$/.test(b.mime)) {
      try { const im = imagemDeTiff(b.nome, b.dados, 1); tiffs.set(b, im); b.classe = im.tipo_imagem; continue; }
      catch { /* TIFF que não deu para ler: fica como está (não exibível) */ }
    }
    if (b.classe == null) b.classe = await classeDaImagem(b.dados, b.mime);
  }
  // sem dá para saber a cor (ex.: JPEG fora do navegador): imagem logo antes de uma tabela de EDS é o gráfico do espectro
  const antesDeTabelaEds = (i: number) => {
    let j = i + 1;
    while (doc.blocos[j]?.tipo === "paragrafo" && (doc.blocos[j] as { texto: string }).texto.trim().length <= 40) j++;
    const t = doc.blocos[j];
    return t?.tipo === "tabela" && lerTabelaEds(t.linhas, { rotulo: "x", unidade: null }, () => "x").length > 0;
  };
  doc.blocos.forEach((b, i) => {
    if (b.tipo === "imagem") {
      const tipo_imagem = b.classe ?? (antesDeTabelaEds(i) ? "grafico_eds" : "micrografia");
      if (tipo_imagem !== "grafico_eds" && pontosNoGrupo) { grupo++; pontosNoGrupo = false; }
      const t = tiffs.get(b);
      if (t) { imagens.push({ ...t, legenda: b.legenda, grupo, ...semNulos(lerCondicoes(b.legenda ?? "")) }); return; }
      imagens.push({
        nome: b.nome, mime: b.mime, dados: b.dados, legenda: b.legenda, exibivel: /^image\/(png|jpeg|gif|webp|bmp)$/.test(b.mime),
        tipo_imagem, grupo, ...lerCondicoes(b.legenda ?? ""),
      });
      return;
    }
    if (b.tipo !== "tabela") return;
    const lidos = lerTabelaEds(b.linhas, { rotulo: rotuloDeContexto(doc.blocos, i), unidade: unidadeDeContexto(doc.blocos, i) }, padraoRotulo);
    for (const e of lidos) e.grupo = grupo;
    if (lidos.length) pontosNoGrupo = true;
    brutos.push(...lidos);
  });
  const espectros = juntar(brutos);
  const grupos = Math.max(1, ...espectros.map((e) => e.grupo), ...imagens.map((im) => im.grupo));
  const geral = lerCondicoes(doc.texto);
  const condicoes = {
    ...geral,
    aumento: geral.aumento ?? imagens.find((i) => i.aumento)?.aumento ?? null,
    equipamento: /(?:microscope|microscópio|equipamento|instrument)\s*[:=]\s*([^\n]+)/i.exec(doc.texto)?.[1]?.trim() ?? null,
    software: /aztec/i.test(doc.texto) ? "Oxford AZtec" : /\binca\b/i.test(doc.texto) ? "Oxford INCA" : /esprit/i.test(doc.texto) ? "Bruker Esprit" : null,
  };

  // conferências
  if (!espectros.length) av("AVISO", "eds", "não achei tabela de EDS (Elemento × %): confira o arquivo ou cadastre à mão");
  for (const e of espectros) {
    const soma = e.elementos.reduce((s, x) => s + (x.pct_massa ?? 0), 0);
    if (e.elementos.some((x) => x.pct_massa != null) && Math.abs(soma - 100) > 3)
      av("AVISO", "pct_massa", `${e.rotulo}: % em massa soma ${soma.toFixed(1)}% (esperado ~100%; resultado não normalizado?)`);
    if (e.elementos.every((x) => x.pct_atomico == null) && e.elementos.some((x) => x.pct_massa != null)) {
      const at = massaParaAtomico(e.elementos);
      e.elementos.forEach((x) => { if (at.has(x.elemento)) x.pct_atomico = Number(at.get(x.elemento)!.toFixed(2)); });
      av("CORRIGIDO", "pct_atomico", `${e.rotulo}: % atômico calculado a partir do % em massa`);
    }
    e.total_massa ??= e.elementos.some((x) => x.pct_massa != null) ? Number(soma.toFixed(2)) : null;
  }
  const revest = new Set(espectros.flatMap((e) => e.elementos.map((x) => x.elemento)).filter((x) => ["Au", "Pd", "Pt"].includes(x)));
  if (revest.size) av("AVISO", "elemento", `${[...revest].join(", ")} aparecem no EDS: provavelmente do recobrimento (metalização) da amostra`);
  if (espectros.some((e) => e.elementos.some((x) => x.elemento === "C")))
    av("AVISO", "elemento", "o carbono (C) no EDS é pouco confiável (elemento leve; aumenta se a amostra foi recoberta com carbono)");
  for (const im of imagens) if (!im.exibivel) av("AVISO", "imagem", `${im.nome}: formato ${im.mime} não abre no navegador; salve como PNG ou JPEG`);
  if (!imagens.some((im) => im.tipo_imagem !== "grafico_eds") && (doc.formato === "docx" || doc.formato === "pdf")) av("AVISO", "imagem", "nenhuma micrografia no arquivo");
  if (grupos > 1) av("AVISO", "grupos", `o relatório tem ${grupos} grupos (cada micrografia com os seus pontos), talvez de amostras diferentes: escolha a amostra de cada grupo antes de gravar`);
  if (doc.formato === "pdf" && imagens.length) av("AVISO", "imagem", "imagens tiradas do PDF podem perder resolução; se tiver o .docx ou as fotos originais, prefira");

  const amostra = /(?:amostra|sample)\s*[:=]\s*([A-Za-z]{1,5}-?\d{2,5})/i.exec(doc.texto)?.[1]?.toUpperCase() ?? codigoDoNome(nome);
  return { amostra, espectros, imagens, grupos, condicoes, problemas };
}

/** Separa um relatório com vários grupos em um resultado por grupo, para gravar cada um na sua amostra. */
export function separarGrupos(r: ResultadoMev): ResultadoMev[] {
  return Array.from({ length: r.grupos }, (_, i) => i + 1).map((g) => ({
    ...r, grupos: 1,
    espectros: r.espectros.filter((e) => e.grupo === g),
    imagens: r.imagens.filter((im) => im.grupo === g),
    problemas: r.problemas.filter((p) => p.campo !== "grupos"),
  })).filter((x) => x.espectros.length || x.imagens.length);
}

// ---------------------------------------------------------------------------
// Interpretação (dicas, não conclusões)
// ---------------------------------------------------------------------------
/** Mg/(Ca+Mg) em mol, pelo % atômico (ou convertendo o % em massa). Null se não houver Ca nem Mg. */


/** Confere o EDS com o DRX da mesma amostra. EDS é de um ponto; DRX é da amostra toda: diferença pode ser real. */
export function conferirDrxEds(fases: { mineral: string; pct: number | null }[], espectros: EspectroEds[]): Aviso[] {
  const avisos: Aviso[] = [];
  const pct = (re: RegExp) => fases.filter((f) => re.test(f.mineral)).reduce((s, f) => s + (f.pct ?? 0), 0);
  const razoes = espectros.map((e) => razaoMgCaMg(e.elementos)).filter((x): x is number => x != null);
  if (!razoes.length || !fases.some((f) => f.pct != null)) return avisos;
  const media = razoes.reduce((s, x) => s + x, 0) / razoes.length;
  const dolo = pct(/^dolomita/i), calc = pct(/^calcita/i);
  if (dolo < 10 && media > 0.3)
    avisos.push({ severidade: "AVISO", campo: "dolomita", mensagem: `EDS com Mg/(Ca+Mg) médio de ${media.toFixed(2)} (típico de dolomita), mas o DRX dá ${dolo.toFixed(0)}% de dolomita: conferir` });
  if (dolo > 50 && media < 0.1)
    avisos.push({ severidade: "AVISO", campo: "dolomita", mensagem: `DRX com ${dolo.toFixed(0)}% de dolomita, mas o EDS quase não tem Mg (Mg/(Ca+Mg) = ${media.toFixed(2)}): conferir os pontos analisados` });
  if (calc > 80 && media > 0.35)
    avisos.push({ severidade: "AVISO", campo: "calcita", mensagem: `DRX com ${calc.toFixed(0)}% de calcita, mas o EDS parece dolomítico: conferir` });
  const si = Math.max(0, ...espectros.map((e) => e.elementos.find((x) => x.elemento === "Si")?.pct_atomico ?? 0));
  if (si > 5 && pct(/^quartzo|silic|caulin|ilita|muscov|albita|clor|esmect/i) === 0)
    avisos.push({ severidade: "AVISO", campo: "Si", mensagem: `EDS com até ${si.toFixed(1)}% atômico de Si, mas o DRX não tem quartzo nem silicato: conferir` });
  return avisos;
}


// ---------------------------------------------------------------------------
// Imagens soltas (TIFF do microscópio, PNG, JPEG) e vários arquivos de uma vez
// ---------------------------------------------------------------------------
/** Código de amostra no nome do arquivo, como está escrito (ex.: "1.1_AB-012_4kx_1.tif" -> "AB-012"). */
export function codigoDoNome(nome: string): string | null {
  return /(?:^|[^A-Za-z])([A-Za-z]{1,5}-?\d{2,5})(?=[^0-9]|$)/.exec(nome.replace(/\.[^.]+$/, ""))?.[1]?.toUpperCase() ?? null;
}
/** Para comparar códigos: "AB-012", "ab 012" e "AB012" são o mesmo. */
export const chaveAmostra = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, "");
const semNulos = <T extends object>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null)) as Partial<T>;
const EXT_IMAGEM = /\.(tiff?|png|jpe?g|bmp|gif|webp)$/i;
const MIME: Record<string, string> = { tif: "image/tiff", tiff: "image/tiff", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", bmp: "image/bmp", gif: "image/gif", webp: "image/webp" };

function imagemDeTiff(nome: string, dados: Uint8Array, grupo: number): ImagemMev {
  const t = lerTiff(dados);
  return {
    nome: nome.replace(/\.tiff?$/i, "") + ".png", mime: "image/png", dados: t.png, legenda: null, exibivel: true,
    tipo_imagem: t.classe, grupo,
    aumento: t.condicoes.aumento ?? null, detector: t.condicoes.detector ?? null, tensao_kv: t.condicoes.tensao_kv ?? null,
    distancia_trabalho_mm: t.condicoes.distancia_trabalho_mm ?? null, escala: t.condicoes.escala ?? null,
    pixel_nm: t.condicoes.pixel_nm ?? null, data: t.condicoes.data ?? null, equipamento: t.condicoes.equipamento ?? null,
    original: { nome, dados, mime: "image/tiff" },
  };
}

/** Uma imagem solta. TIFF vira PNG e traz as condições gravadas pelo microscópio. */
export async function lerImagemMev(nome: string, dados: ArrayBuffer | Uint8Array, grupo = 1): Promise<ImagemMev> {
  const u8 = dados instanceof Uint8Array ? dados : new Uint8Array(dados);
  const ext = nome.split(".").pop()!.toLowerCase();
  if (ext === "tif" || ext === "tiff") return imagemDeTiff(nome, u8, grupo);
  const mime = MIME[ext] ?? "application/octet-stream";
  const classe = await classeDaImagem(u8, mime);
  return {
    nome, mime, dados: u8, legenda: null, exibivel: /^image\/(png|jpeg|gif|webp|bmp)$/.test(mime),
    tipo_imagem: classe ?? "micrografia", grupo, ...lerCondicoes(nome.replace(/[_]+/g, " ")),
  };
}

/** Vários arquivos de uma vez: relatório(s) de EDS (Word, Excel, PDF) + imagens soltas (TIFF, PNG, JPEG). */
export async function lerMevArquivos(arquivos: { nome: string; dados: ArrayBuffer | Uint8Array }[]): Promise<ResultadoMev> {
  const relatorios = arquivos.filter((a) => !EXT_IMAGEM.test(a.nome));
  const soltas = arquivos.filter((a) => EXT_IMAGEM.test(a.nome));
  let r: ResultadoMev = { amostra: null, espectros: [], imagens: [], grupos: 1, problemas: [],
    condicoes: { aumento: null, detector: null, tensao_kv: null, distancia_trabalho_mm: null, escala: null, equipamento: null, software: null } };
  for (const a of relatorios) {
    const x = await lerMev(a.nome, a.dados);
    const desloc = r.espectros.length || r.imagens.length ? r.grupos : 0;   // o 2º relatório continua a numeração dos grupos
    r = {
      amostra: r.amostra ?? x.amostra,
      espectros: [...r.espectros, ...x.espectros.map((e) => ({ ...e, grupo: e.grupo + desloc }))],
      imagens: [...r.imagens, ...x.imagens.map((im) => ({ ...im, grupo: im.grupo + desloc }))],
      grupos: desloc + x.grupos,
      condicoes: { ...x.condicoes, ...semNulos(r.condicoes) } as ResultadoMev["condicoes"],
      problemas: [...r.problemas, ...x.problemas.map((p) => ({ ...p, mensagem: relatorios.length > 1 ? `${a.nome}: ${p.mensagem}` : p.mensagem }))],
    };
  }
  for (const a of soltas) {
    try {
      const im = await lerImagemMev(a.nome, a.dados, 1);   // imagens soltas entram no 1º grupo; a tela deixa mudar
      r.imagens.push(im);
      r.amostra ??= codigoDoNome(a.nome);
      const cond = r.condicoes as unknown as Record<string, unknown>;
      for (const k of ["aumento", "detector", "tensao_kv", "distancia_trabalho_mm"] as const) if (cond[k] == null && im[k] != null) cond[k] = im[k];
      r.condicoes.equipamento ??= im.equipamento ?? null;
      r.condicoes.data ??= im.data ?? null;
    } catch (e) {
      r.problemas.push({ severidade: "ERRO", campo: "imagem", mensagem: `${a.nome}: não consegui abrir a imagem (${(e as Error).message})` });
    }
  }
  if (!relatorios.length) r.problemas.push({ severidade: "AVISO", campo: "eds", mensagem: "só imagens, sem tabela de EDS: grave só as micrografias ou junte o relatório" });
  return r;
}
