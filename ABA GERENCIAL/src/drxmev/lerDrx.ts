// =============================================================================
// DRX (difração de raios X): lê o que sai do X'Pert HighScore e do difratômetro.
//
// Como funciona o DRX, em uma linha: o raio X bate na rocha e só "reflete" em ângulos (2θ) que dependem da distância
// entre os planos de átomos do cristal (lei de Bragg: λ = 2·d·sen θ). Cada mineral tem seu conjunto de distâncias d,
// guardado numa FICHA CRISTALOGRÁFICA. O HighScore compara os picos medidos com as fichas e diz quais minerais
// estão na amostra (e, na semiquantificação, quanto de cada um).
//
// Arquivos aceitos (pode mandar vários juntos, da mesma amostra):
//   .xrdml                     — medida bruta do difratômetro Panalytical (difratograma + condições)
//   .xy / .asc / .txt / .csv   — difratograma em duas colunas (2θ, contagens)
//   Peak List do HighScore     — csv/txt/xlsx com "Pos. [°2Th.]", "d-spacing [Å]", "Height [cts]"…
//   Pattern List do HighScore  — fases: "Ref. Code", "Compound Name", "Score", "SemiQuant [%]"…
//   Relatório do HighScore em Word (.docx) — "Anchor Scan Parameters", "Peak List" e "Pattern List" juntos
// =============================================================================
import { decodificarTexto, extensao, lerDocumento, normalizarRotulo, num, paresChaveValor, type Aviso, type Celula, type Documento } from "./documento";

export interface ParametrosDrx {
  amostra: string | null;
  data_medicao: string | null;
  anodo: string | null;
  kalpha1_angstrom: number | null;
  kalpha2_angstrom: number | null;
  tensao_kv: number | null;
  corrente_ma: number | null;
  inicio_2theta: number | null;
  fim_2theta: number | null;
  passo_2theta: number | null;
  tempo_passo_s: number | null;
  tipo_varredura: string | null;
  equipamento: string | null;
  software: string | null;
  extras: Record<string, string>;
}
export interface PicoDrx { pos_2theta: number; d_angstrom: number | null; altura_cts: number | null; fwhm_2theta: number | null; area: number | null; int_rel_pct: number | null; fase: string | null }
export interface FaseDrx {
  ref_code: string | null; banco: "ICDD" | "COD" | "ICSD" | null; nome_original: string; mineral: string; formula: string | null;
  score: number | null; fator_escala: number | null; deslocamento_2theta: number | null; semiquant_pct: number | null; visivel: boolean;
}
export interface ResultadoDrx {
  parametros: ParametrosDrx;
  difratograma: { x: number[]; y: number[] } | null;
  picos: PicoDrx[];
  fases: FaseDrx[];
  problemas: Aviso[];
  /** o que foi reconhecido em cada arquivo */
  arquivos: { nome: string; conteudo: string[] }[];
}

// ---------------------------------------------------------------------------
// Minerais: nome do HighScore (inglês) ou fórmula -> nome em português
// ---------------------------------------------------------------------------
const MINERAIS: [RegExp, string][] = [
  [/^calcite|^calcium carbonate$/i, "Calcita"], [/^dolomite/i, "Dolomita"], [/^aragonite/i, "Aragonita"],
  [/^quartz/i, "Quartzo"], [/^anhydrite/i, "Anidrita"], [/^gypsum/i, "Gipsita"], [/^halite|^sodium chloride$/i, "Halita"],
  [/^pyrite/i, "Pirita"], [/^siderite/i, "Siderita"], [/^ankerite/i, "Anquerita"], [/^magnesite/i, "Magnesita"],
  [/^kaolinite/i, "Caulinita"], [/^illite/i, "Ilita"], [/^muscovite/i, "Muscovita"], [/^albite/i, "Albita"],
  [/^microcline/i, "Microclínio"], [/^orthoclase/i, "Ortoclásio"], [/^hematite/i, "Hematita"], [/^goethite/i, "Goethita"],
  [/^bar(y|i)te/i, "Barita"], [/^celestine|^celestite/i, "Celestina"], [/^fluorite/i, "Fluorita"], [/^chlorite|^clinochlore/i, "Clorita"],
  [/^montmorillonite|^smectite/i, "Esmectita"], [/^magnesian calcite|^calcite,? magnesian/i, "Calcita magnesiana"],
];
// fórmula sem espaços, parênteses e índices 1 -> mineral (o HighScore escreve "Ca ( C O3 )", "Ca Mg ( C O3 )2")
const FORMULAS: Record<string, string> = {
  "CaCO3": "Calcita", "CaMg(CO3)2": "Dolomita", "SiO2": "Quartzo", "CaSO4": "Anidrita", "CaSO4(H2O)2": "Gipsita",
  "CaSO4·2H2O": "Gipsita", "NaCl": "Halita", "FeS2": "Pirita", "FeCO3": "Siderita", "MgCO3": "Magnesita",
  "BaSO4": "Barita", "SrSO4": "Celestina", "CaF2": "Fluorita", "Fe2O3": "Hematita",
};
export const formulaCompacta = (f: string | null) => (f ?? "").replace(/\s+/g, "").replace(/\(([A-Z][a-z]?\d*)\)(?!\d)/g, "$1").replace(/\((CO3|SO4|OH)\)(?![\d])/g, "$1");

export function mineralPt(nome: string, formula: string | null): string {
  const n = nome.trim();
  for (const [re, pt] of MINERAIS) if (re.test(n)) return n.match(/magnesian/i) && pt === "Calcita" ? "Calcita magnesiana" : pt;
  const f = formulaCompacta(formula);
  if (FORMULAS[f]) return FORMULAS[f];
  return n || f || "(sem nome)";
}

/** Banco da ficha pelo prefixo do código no HighScore (inferido — confira na tela). */
export function bancoDaFicha(ref: string | null): FaseDrx["banco"] {
  if (!ref) return null;
  if (/^96-\d{3}-\d{4}$/.test(ref)) return "COD";
  if (/^98-\d{3}-\d{4}$/.test(ref)) return "ICSD";
  if (/^0\d-\d{3}-\d{4}$/.test(ref)) return "ICDD";
  return null;
}

/** Kα1 (Å) dos tubos de raio X mais comuns. O LC PETRO usa tubo de COBALTO (Co): o pico principal da calcita fica
 *  perto de 34,3° (com cobre, perto de 29,4°). */
export const LAMBDA_KALPHA1: Record<string, number> = { Cu: 1.540598, Co: 1.788965, Fe: 1.936042, Cr: 2.289760, Mo: 0.709319, Ag: 0.559421 };
export function lambdaDoAnodo(anodo: string | null): number | null {
  if (!anodo) return null;
  const t = anodo.trim().toLowerCase();
  const nomes: Record<string, string> = { copper: "Cu", cobre: "Cu", cobalt: "Co", cobalto: "Co", iron: "Fe", ferro: "Fe", chromium: "Cr", cromo: "Cr", molybdenum: "Mo", molibdenio: "Mo", silver: "Ag", prata: "Ag" };
  const k = nomes[t.normalize("NFD").replace(/[\u0300-\u036f]/g, "")] ?? Object.keys(LAMBDA_KALPHA1).find((x) => t === x.toLowerCase() || t.startsWith(x.toLowerCase() + " "));
  return k ? LAMBDA_KALPHA1[k] : null;
}

/** Lei de Bragg: d = λ / (2·sen θ), com 2θ em graus. */
export const braggD = (doisTheta: number, lambda: number) => lambda / (2 * Math.sin((doisTheta * Math.PI) / 360));
export const braggDoisTheta = (d: number, lambda: number) => (360 / Math.PI) * Math.asin(lambda / (2 * d));

// ---------------------------------------------------------------------------
// Detecção de tabelas
// ---------------------------------------------------------------------------
type Colunas<K extends string> = Partial<Record<K, number>>;
function acharCabecalho<K extends string>(linhas: Celula[][], regras: Record<K, RegExp>, exige: (c: Colunas<K>) => boolean, nao: Partial<Record<K, RegExp>> = {}) {
  for (let i = 0; i < linhas.length; i++) {
    const cab = linhas[i].map(normalizarRotulo);
    const col: Colunas<K> = {};
    (Object.keys(regras) as K[]).forEach((k) => {
      const j = cab.findIndex((c, jj) => c && regras[k].test(c) && !(nao[k]?.test(c)) && !Object.values(col).includes(jj));
      if (j >= 0) col[k] = j;
    });
    if (exige(col)) return { linha: i, col };
  }
  return null;
}

const REGRAS_PICO = {
  pos: /^pos\b|2\s*th|2\s*θ|2theta|2-theta|angulo/,
  d: /d-?\s*spacing|^d\s*[\[(]|^d$|distancia\s*interplanar/,
  altura: /height|altura|^counts?$|intensidade\s*\(cts|\bcts\b/,
  fwhm: /fwhm|largura/,
  area: /^area|^área/,
  rel: /rel\.?\s*int|int\.?\s*rel|i\s*\/\s*i0|i rel|intensidade relativa/,
  fase: /matched|fase|phase/,
} as const;
const REGRAS_FASE = {
  visivel: /^visible$|^visivel$/,
  ref: /ref\.?\s*code|^codigo|reference code|ref\.?\s*cod/,
  score: /^score$/,
  nome: /compound name|nome do composto|mineral name|^compound$|^mineral$|^fase$|^nome$/,
  desloc: /displacement|deslocamento/,
  escala: /scale factor|fator de escala/,
  formula: /chemical formula|formula/,
  semiquant: /semi\s*-?\s*quant|^quant|^wt\s*%|^%\s*massa|^teor/,
} as const;

function lerPicos(linhas: Celula[][]): PicoDrx[] | null {
  const h = acharCabecalho(linhas, REGRAS_PICO, (c) => c.pos != null && (c.d != null || c.altura != null), { altura: /rel/ });
  if (!h) return null;
  const { col } = h; const picos: PicoDrx[] = [];
  for (let i = h.linha + 1; i < linhas.length; i++) {
    const l = linhas[i]; const pos = num(l[col.pos!]);
    if (pos == null) { if (picos.length) break; continue; }
    const v = (k: keyof typeof REGRAS_PICO) => (col[k] != null ? num(l[col[k]!]) : null);
    picos.push({ pos_2theta: pos, d_angstrom: v("d"), altura_cts: v("altura"), fwhm_2theta: v("fwhm"), area: v("area"), int_rel_pct: v("rel"),
      fase: col.fase != null && l[col.fase] != null && String(l[col.fase]).trim() ? String(l[col.fase]).trim() : null });
  }
  return picos.length ? picos : null;
}

function lerFases(linhas: Celula[][]): FaseDrx[] | null {
  const h = acharCabecalho(linhas, REGRAS_FASE, (c) => c.nome != null && (c.ref != null || c.semiquant != null || c.score != null));
  if (!h) return null;
  const { col } = h; const fases: FaseDrx[] = [];
  for (let i = h.linha + 1; i < linhas.length; i++) {
    const l = linhas[i];
    const nome = col.nome != null ? String(l[col.nome] ?? "").trim() : "";
    if (!nome) { if (fases.length) break; continue; }
    const v = (k: keyof typeof REGRAS_FASE) => (col[k] != null ? num(l[col[k]!]) : null);
    const ref = col.ref != null && l[col.ref] != null ? String(l[col.ref]).trim() || null : null;
    const formula = col.formula != null && l[col.formula] != null ? String(l[col.formula]).trim() || null : null;
    const vis = col.visivel != null ? String(l[col.visivel] ?? "").trim() : "*";
    fases.push({ ref_code: ref, banco: bancoDaFicha(ref), nome_original: nome, mineral: mineralPt(nome, formula), formula,
      score: v("score"), fator_escala: v("escala"), deslocamento_2theta: v("desloc"), semiquant_pct: v("semiquant"),
      visivel: !/^(false|nao|não|no|0|-)$/i.test(vis) });
  }
  return fases.length ? fases : null;
}

/** Difratograma: duas colunas numéricas, ≥ 50 linhas, 2θ crescente entre 1° e 160°. */
function lerCurva(linhas: Celula[][]): { x: number[]; y: number[] } | null {
  const x: number[] = [], y: number[] = [];
  let melhor: { x: number[]; y: number[] } | null = null;
  const fecha = () => { if (x.length >= 50 && (!melhor || x.length > melhor.x.length)) melhor = { x: [...x], y: [...y] }; x.length = 0; y.length = 0; };
  for (const l of linhas) {
    const nums = l.map(num).filter((v): v is number => v != null);
    const cheias = l.filter((c) => c != null && String(c).trim() !== "").length;
    if (nums.length >= 2 && cheias === nums.length && nums[0] > 1 && nums[0] < 160 && (!x.length || nums[0] > x[x.length - 1])) { x.push(nums[0]); y.push(nums[1]); }
    else fecha();
  }
  fecha();
  return melhor;
}

/** passo de 2θ praticamente constante (difratograma) — lista de picos tem espaçamento irregular */
export function passoRegular(x: number[]): boolean {
  if (x.length < 50) return false;
  const passos = x.slice(1).map((v, i) => v - x[i]);
  const media = passos.reduce((s, v) => s + v, 0) / passos.length;
  return media > 0 && passos.every((p) => Math.abs(p - media) <= 0.02 * media + 1e-9);
}

// ---------------------------------------------------------------------------
// .xrdml (XML do Panalytical)
// ---------------------------------------------------------------------------
function tagTexto(xml: string, tag: string): string | null {
  const m = new RegExp(`<${tag}\\b[^>]*>([^<]*)</${tag}>`).exec(xml);
  return m ? m[1].trim() : null;
}
export function lerXrdml(xml: string): { parametros: Partial<ParametrosDrx>; difratograma: { x: number[]; y: number[] } | null } {
  const p: Partial<ParametrosDrx> = { extras: {} };
  p.amostra = tagTexto(/<sample\b[\s\S]*?<\/sample>/.exec(xml)?.[0] ?? "", "id") || tagTexto(/<sample\b[\s\S]*?<\/sample>/.exec(xml)?.[0] ?? "", "name");
  const ini = tagTexto(xml, "startTimeStamp");
  p.data_medicao = ini ? ini.slice(0, 10) : null;
  const wl = /<usedWavelength\b[\s\S]*?<\/usedWavelength>/.exec(xml)?.[0] ?? "";
  p.kalpha1_angstrom = num(tagTexto(wl, "kAlpha1")); p.kalpha2_angstrom = num(tagTexto(wl, "kAlpha2"));
  const tubo = /<xRayTube\b[\s\S]*?<\/xRayTube>/.exec(xml)?.[0] ?? "";
  p.tensao_kv = num(tagTexto(tubo, "tension")); p.corrente_ma = num(tagTexto(tubo, "current")); p.anodo = tagTexto(tubo, "anodeMaterial");
  p.equipamento = /<xrdMeasurement\b[^>]*>/.test(xml) ? (/<instrumentID>([^<]*)</.exec(xml)?.[1] ?? null) : null;
  const scan = /<scan\b[^>]*>/.exec(xml)?.[0] ?? "";
  p.tipo_varredura = /\bmode="([^"]+)"/.exec(scan)?.[1] ?? null;
  const dp = /<dataPoints\b[\s\S]*?<\/dataPoints>/.exec(xml)?.[0];
  if (!dp) return { parametros: p, difratograma: null };
  const pos = /<positions\b[^>]*axis="2Theta"[^>]*>[\s\S]*?<\/positions>/.exec(dp)?.[0] ?? "";
  const ints = (tagTexto(dp, "intensities") ?? tagTexto(dp, "counts") ?? "").split(/\s+/).map(Number).filter(Number.isFinite);
  const lista = tagTexto(pos, "listPositions");
  let x: number[];
  if (lista) x = lista.split(/\s+/).map(Number);
  else {
    const a = num(tagTexto(pos, "startPosition")), b = num(tagTexto(pos, "endPosition"));
    if (a == null || b == null || ints.length < 2) return { parametros: p, difratograma: null };
    x = ints.map((_, i) => a + ((b - a) * i) / (ints.length - 1));
  }
  p.inicio_2theta = x[0]; p.fim_2theta = x[x.length - 1];
  p.passo_2theta = x.length > 1 ? Number(((x[x.length - 1] - x[0]) / (x.length - 1)).toFixed(6)) : null;
  p.tempo_passo_s = num(tagTexto(dp, "commonCountingTime"));
  return { parametros: p, difratograma: { x, y: ints.slice(0, x.length) } };
}

// ---------------------------------------------------------------------------
// Parâmetros soltos (relatório do HighScore, cabeçalho de csv)
// ---------------------------------------------------------------------------
const CHAVES: [RegExp, (p: ParametrosDrx, v: string) => void][] = [
  [/^sample identification$|^sample id$|^amostra$|^identificacao da amostra$/, (p, v) => { p.amostra ??= v; }],
  [/^dataset name$/, (p, v) => { p.extras["Dataset Name"] = v; }],
  [/^measurement date|^data da medida|^data da medicao/, (p, v) => { p.data_medicao ??= dataIso(v); }],
  [/^anode material$|^anodo$|^material do anodo/, (p, v) => { p.anodo ??= v; }],
  [/^k-?alpha1|^kα1|^k-?alfa1/, (p, v) => { p.kalpha1_angstrom ??= num(v.split(/\s/)[0]); }],
  [/^k-?alpha2|^kα2|^k-?alfa2/, (p, v) => { p.kalpha2_angstrom ??= num(v.split(/\s/)[0]); }],
  [/^generator settings|^gerador/, (p, v) => {
    p.corrente_ma ??= num(/([\d.,]+)\s*mA/i.exec(v)?.[1]); p.tensao_kv ??= num(/([\d.,]+)\s*kV/i.exec(v)?.[1]); }],
  [/^start position|^posicao inicial|^2θ inicial|^inicio/, (p, v) => { p.inicio_2theta ??= num(v); }],
  [/^end position|^posicao final|^2θ final|^fim/, (p, v) => { p.fim_2theta ??= num(v); }],
  [/^step size|^passo/, (p, v) => { p.passo_2theta ??= num(v); }],
  [/^scan step time|^tempo por passo/, (p, v) => { p.tempo_passo_s ??= num(v); }],
  [/^scan type|^tipo de varredura/, (p, v) => { p.tipo_varredura ??= v; }],
  [/^diffractometer type|^difratometro|^equipamento/, (p, v) => { p.equipamento ??= v; }],
  [/^raw data origin/, (p, v) => { p.extras["Raw Data Origin"] = v; }],
];
function dataIso(v: string): string | null {
  let m = /(\d{4})-(\d{2})-(\d{2})/.exec(v); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /(\d{1,2})[/.](\d{1,2})[/.](\d{4})/.exec(v); if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}
function aplicarPares(doc: Documento, p: ParametrosDrx): number {
  let n = 0;
  for (const { chave, valor } of paresChaveValor(doc)) {
    const k = normalizarRotulo(chave);
    const regra = CHAVES.find(([re]) => re.test(k));
    if (regra) { regra[1](p, valor); n++; }
  }
  return n;
}

// ---------------------------------------------------------------------------
export function parametrosVazios(): ParametrosDrx {
  return { amostra: null, data_medicao: null, anodo: null, kalpha1_angstrom: null, kalpha2_angstrom: null, tensao_kv: null, corrente_ma: null,
    inicio_2theta: null, fim_2theta: null, passo_2theta: null, tempo_passo_s: null, tipo_varredura: null, equipamento: null, software: null, extras: {} };
}
/** Código de amostra no nome do arquivo: "XX901_DRX.xrdml" -> "XX901". */
export const codigoNoNome = (nome: string) => /(?:^|[^A-Za-z])([A-Za-z]{1,5}-?\d{2,5})(?=[^0-9]|$)/.exec(nome.replace(/\.[^.]+$/, ""))?.[1]?.toUpperCase().replace("-", "") ?? null;

export async function lerDrx(arquivos: { nome: string; dados: ArrayBuffer | Uint8Array }[]): Promise<ResultadoDrx> {
  const p = parametrosVazios();
  const problemas: Aviso[] = [];
  const av = (severidade: Aviso["severidade"], campo: string, mensagem: string) => problemas.push({ severidade, campo, mensagem });
  let difratograma: ResultadoDrx["difratograma"] = null;
  let picos: PicoDrx[] = [], fases: FaseDrx[] = [];
  const relatorio: ResultadoDrx["arquivos"] = [];
  const amostras = new Set<string>();

  for (const a of arquivos) {
    const conteudo: string[] = [];
    const u8 = a.dados instanceof Uint8Array ? a.dados : new Uint8Array(a.dados);
    try {
      if (extensao(a.nome) === "xrdml") {
        const r = lerXrdml(decodificarTexto(u8));
        for (const [k, v] of Object.entries(r.parametros)) if (k !== "extras" && v != null) (p as unknown as Record<string, unknown>)[k] ??= v;
        if (r.difratograma) { difratograma = r.difratograma; conteudo.push(`difratograma (${r.difratograma.x.length} pontos)`); }
        conteudo.push("condições da medida");
        if (r.parametros.amostra) amostras.add(r.parametros.amostra.toUpperCase());
        p.software ??= "X'Pert Data Collector";
      } else {
        const doc = await lerDocumento(a.nome, u8);
        const antes = p.amostra;
        if (aplicarPares(doc, p)) conteudo.push("condições da medida");
        if (p.amostra && p.amostra !== antes) amostras.add(p.amostra.toUpperCase());
        for (const b of doc.blocos) {
          if (b.tipo !== "tabela") continue;
          // duas colunas com passo de 2θ constante é difratograma, mesmo com cabeçalho "2Theta | Counts"
          const curva = lerCurva(b.linhas);
          if (curva && passoRegular(curva.x)) {
            if (!difratograma || curva.x.length > difratograma.x.length) { difratograma = curva; conteudo.push(`difratograma (${curva.x.length} pontos)`); }
            continue;
          }
          const f = lerFases(b.linhas);
          if (f && !fases.length) { fases = f; conteudo.push(`fases (${f.length})`); continue; }
          const pk = lerPicos(b.linhas);
          if (pk && !picos.length) { picos = pk; conteudo.push(`picos (${pk.length})`); continue; }
          const c = lerCurva(b.linhas);
          if (c && (!difratograma || c.x.length > difratograma.x.length)) { difratograma = c; conteudo.push(`difratograma (${c.x.length} pontos)`); }
        }
        if (/highscore|anchor scan parameters|pattern list|peak list/i.test(doc.texto)) p.software ??= "X'Pert HighScore";
      }
    } catch (e) {
      av("ERRO", "arquivo", `${a.nome}: ${(e as Error).message}`);
    }
    const doNome = codigoNoNome(a.nome);
    if (doNome) amostras.add(doNome);
    if (!conteudo.length && !problemas.some((x) => x.mensagem.startsWith(a.nome))) av("AVISO", "arquivo", `${a.nome}: não reconheci difratograma, picos nem fases neste arquivo`);
    relatorio.push({ nome: a.nome, conteudo });
  }

  if (fases.length && (!p.software || /data collector/i.test(p.software))) p.software = "X'Pert HighScore";
  p.amostra ??= [...amostras][0] ?? null;
  if (amostras.size > 1) av("AVISO", "amostra", `os arquivos parecem ser de amostras diferentes (${[...amostras].join(", ")}): confira`);

  // conferências
  const lambda = p.kalpha1_angstrom ?? lambdaDoAnodo(p.anodo);
  if (picos.length && lambda) {
    let corrigidos = 0, fora = 0;
    for (const pk of picos) {
      const dCalc = braggD(pk.pos_2theta, lambda);
      if (pk.d_angstrom == null) { pk.d_angstrom = Number(dCalc.toFixed(5)); corrigidos++; }
      else if (Math.abs(pk.d_angstrom - dCalc) / dCalc > 0.005) fora++;
    }
    if (corrigidos) av("CORRIGIDO", "d_angstrom", `${corrigidos} pico(s) sem d: calculado pela lei de Bragg com λ = ${lambda} Å`);
    if (fora) av("AVISO", "d_angstrom", `${fora} pico(s) com d diferente do calculado por 2θ (λ = ${lambda} Å): confira o comprimento de onda ou as colunas`);
  } else if (picos.some((pk) => pk.d_angstrom == null)) av("AVISO", "d_angstrom", "sem comprimento de onda: d não calculado");
  if (!fases.length) av("AVISO", "fases", "nenhuma fase identificada: exporte o Pattern List do HighScore (ou o relatório em Word)");
  const comPct = fases.filter((f) => f.semiquant_pct != null);
  if (comPct.length) {
    const soma = comPct.reduce((s, f) => s + (f.semiquant_pct ?? 0), 0);
    if (Math.abs(soma - 100) > 1) av("AVISO", "semiquant_pct", `a soma das fases é ${soma.toFixed(1)}% (esperado 100%)`);
  }
  fases.filter((f) => !f.ref_code).forEach((f) => av("AVISO", "ref_code", `${f.mineral}: sem código da ficha cristalográfica`));
  fases.filter((f) => f.ref_code && !f.banco).forEach((f) => av("AVISO", "banco", `${f.ref_code}: não reconheci o banco da ficha pelo código; informe (ICDD, COD…)`));
  const nomes = new Map<string, number>();
  for (const f of fases) nomes.set(f.mineral, (nomes.get(f.mineral) ?? 0) + 1);
  for (const f of fases) if ((nomes.get(f.mineral) ?? 0) > 1 && f.ref_code) f.mineral = `${f.mineral} (${f.ref_code})`;
  if (!difratograma) av("AVISO", "difratograma", "sem difratograma: mande o .xrdml (ou o .xy/.csv exportado) para o gráfico");
  if (difratograma && p.inicio_2theta == null) { p.inicio_2theta = difratograma.x[0]; p.fim_2theta = difratograma.x[difratograma.x.length - 1]; }

  return { parametros: p, difratograma, picos, fases, problemas, arquivos: relatorio };
}
