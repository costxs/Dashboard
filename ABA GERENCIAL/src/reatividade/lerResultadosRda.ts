// =============================================================================
// Leitor das planilhas de SÉRIES de dissolução dinâmica (RDA) que o laboratório já usa:
//
//  1. "Resultados DD - média e desvio": uma aba por série ("IL HAc 45", "SD HCl 65"…), com
//       - blocos "100 rpm" / "200 rpm" / "500 rpm": os códigos dos discos e a curva [H⁺] × tempo de cada um;
//       - bloco "Taxa de reação": "Amostra 1" / "Amostra 2" por rotação (na MESMA ordem dos discos do bloco);
//     e a aba "Coef. dif.": ν (literatura) e C₀ (mol/cm³) por sistema/temperatura, e o slope, Sc e D calculados.
//  2. "calculo dissertação" (aba "Calculo TR & De"): uma linha por disco (código, mineralogia, rotação,
//     porosidade, slope de [H⁺] × tempo, TR) e, na 1ª linha de cada grupo, a série ("IL HCl 45 °C"), slope, Sc e D.
//
// O leitor procura pelos TEXTOS (não por células fixas). Uso:
//     const r = lerResultadosRda(await lerArquivoBruto(arquivo))   ->  r.series (uma por série), r.problemas
// =============================================================================
import { reta } from "./calculoRda";

type Linhas = unknown[][];

export interface DiscoPlanilha {
  codigo: string;
  rotacao_rpm: number;
  /** posição do disco no bloco da rotação (1 = "Amostra 1") */
  replica: number;
  /** taxa de reação da planilha (mol/cm²·s); null = a planilha não tem */
  taxa: number | null;
  porosidade_pct: number | null;
  /** curva [H⁺] × tempo (pode vir vazia) */
  tempos_s: number[];
  h_mol_l: number[];
  /** inclinação de [H⁺] × tempo (mol/L·s, negativa) e R², da curva ou da planilha */
  inclinacao_h: number | null;
  r2_h: number | null;
}

export interface SeriePlanilha {
  aba: string;
  /** nome da série no sistema: "SD HAc 45" */
  nome: string;
  sigla: string | null;
  acido: "HAc" | "HCl" | null;
  temperatura_c: number | null;
  mineralogia: string | null;
  discos: DiscoPlanilha[];
  c0_mol_cm3: number | null;
  viscosidade_cm2_s: number | null;
  fonte_constantes: string | null;
  /** o que a planilha calculou (para conferir) */
  planilha: { slope: number | null; sc: number | null; d_cm2_s: number | null };
}

export interface ResultadosLidos {
  formato: "resultados" | "dissertacao" | "desconhecido";
  series: SeriePlanilha[];
  problemas: { severidade: "ERRO" | "AVISO"; mensagem: string }[];
}

const txt = (v: unknown) => (v == null ? "" : String(v).replace(/\s+/g, " ").trim());
const norm = (v: unknown) => txt(v).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
function num(v: unknown): number | null {
  if (v == null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = txt(v).replace(/\s/g, "");
  if (!/^-?[\d.,]+(e-?\d+)?$/i.test(s)) return null;
  const n = Number(/,\d+$/.test(s) && !/\.\d{3},/.test(s) ? s.replace(/\./g, "").replace(",", ".") : s.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}
const cel = (L: Linhas, l: number, c: number) => (l >= 0 && c >= 0 ? L[l]?.[c] : undefined);
const RPM = /^(\d+)\s*rpm$/;
const CODIGO = /^[A-Z]{2,}[-_]?\d+[A-Z]?$/;

/** "SD HAc 45", "IL Hac 45 °C", "SD HCl 65°C", "Hac 10 wt% 45 °C" -> partes */
export function partesDaSerie(texto: string): { sigla: string | null; acido: "HAc" | "HCl" | null; temperatura_c: number | null } {
  const t = norm(texto);
  const acido = /\bhac\b|acetic/.test(t) ? "HAc" : /\bhcl\b|cloridric/.test(t) ? "HCl" : null;
  const temp = /(\d+(?:[.,]\d+)?)\s*(?:°|º|o)?\s*c\b/.exec(t) ?? /(\d+)\s*$/.exec(t);
  const sigla = /^([a-z]{2,4})\s+(?:hac|hcl)/.exec(t)?.[1]?.toUpperCase() ?? null;
  return { sigla, acido, temperatura_c: temp ? Number(temp[1].replace(",", ".")) : null };
}
const nomeSerie = (p: ReturnType<typeof partesDaSerie>, alternativo: string) =>
  p.sigla && p.acido && p.temperatura_c != null ? `${p.sigla} ${p.acido} ${p.temperatura_c}` : alternativo.trim();

function acharTodas(L: Linhas, teste: (v: unknown) => boolean) {
  const out: { l: number; c: number }[] = [];
  for (let l = 0; l < L.length; l++) for (let c = 0; c < (L[l]?.length ?? 0); c++) if (teste(L[l][c])) out.push({ l, c });
  return out;
}

// ---------------------------------------------------------------------------
// 1. "Resultados DD - média e desvio"
// ---------------------------------------------------------------------------
/** bloco "Taxa de reação": {rpm: {réplica: valor}} */
function blocoPorRotacao(L: Linhas, titulo: RegExp): Map<number, Map<number, number>> {
  const out = new Map<number, Map<number, number>>();
  const p = acharTodas(L, (v) => titulo.test(norm(v)))[0];
  if (!p) return out;
  for (let h = p.l; h <= p.l + 2; h++) {
    const cols = new Map<number, number>();
    // só as colunas de rotação SEGUIDAS (ao lado vem o bloco "Perda de massa", também por rotação)
    for (let c = p.c; c <= p.c + 6; c++) {
      const m = RPM.exec(norm(cel(L, h, c)));
      if (m) cols.set(c, Number(m[1]));
      else if (cols.size) break;
    }
    if (!cols.size) continue;
    const primeira = Math.min(...cols.keys());
    for (let l = h + 1; l <= h + 8; l++) {
      // rótulo "Amostra 1" / "Amotra 2" à esquerda dos valores
      let rep: number | null = null;
      for (let c = 0; c < primeira; c++) {
        const t = norm(cel(L, l, c));
        if (/^amo?s?t?r?a/.test(t)) { rep = Number(/\d+/.exec(t)?.[0] ?? NaN); break; }
      }
      if (rep == null || !Number.isFinite(rep)) continue;
      for (const [c, rpm] of cols) {
        const v = num(cel(L, l, c));
        if (v != null) { if (!out.has(rpm)) out.set(rpm, new Map()); out.get(rpm)!.set(rep, v); }
      }
    }
    break;
  }
  return out;
}

function lerAbaResultados(aba: string, L: Linhas): SeriePlanilha | null {
  const taxas = blocoPorRotacao(L, /^taxa de reacao$/);
  const discos: DiscoPlanilha[] = [];
  for (const p of acharTodas(L, (v) => RPM.test(norm(v)))) {
    const rpm = Number(RPM.exec(norm(cel(L, p.l, p.c)))![1]);
    const cods: { c: number; codigo: string }[] = [];
    for (let c = p.c + 1; c <= p.c + 6; c++) { const t = txt(cel(L, p.l + 1, c)).toUpperCase(); if (CODIGO.test(t)) cods.push({ c, codigo: t }); }
    if (!cods.length) continue;
    // linha "Tempo" logo abaixo dos códigos; tempos na coluna do rótulo da rotação
    const l0 = norm(cel(L, p.l + 2, p.c)) === "tempo" ? p.l + 3 : p.l + 2;
    cods.forEach(({ c, codigo }, i) => {
      const ts: number[] = [], hs: number[] = [];
      for (let l = l0; l < L.length; l++) {
        const t = num(cel(L, l, p.c));
        if (t == null) break;
        const h = num(cel(L, l, c));
        if (h != null) { ts.push(t); hs.push(h); }
      }
      const r = reta(ts, hs);
      discos.push({ codigo, rotacao_rpm: rpm, replica: i + 1, taxa: taxas.get(rpm)?.get(i + 1) ?? null, porosidade_pct: null,
        tempos_s: ts, h_mol_l: hs, inclinacao_h: r?.inclinacao ?? null, r2_h: r?.r2 ?? null });
    });
  }
  if (!discos.length) return null;
  const partes = partesDaSerie(aba);
  return { aba, nome: nomeSerie(partes, aba), ...partes, mineralogia: partes.sigla, discos, c0_mol_cm3: null, viscosidade_cm2_s: null,
    fonte_constantes: null, planilha: { slope: null, sc: null, d_cm2_s: null } };
}

/** aba "Coef. dif.": constantes por coluna e os resultados por série */
function lerCoefDif(L: Linhas) {
  const constantes: { partes: ReturnType<typeof partesDaSerie>; rotulo: string; nu: number | null; c0: number | null }[] = [];
  const pNu = acharTodas(L, (v) => /viscosidade cinematica/.test(norm(v)))[0];
  const pC0 = acharTodas(L, (v) => /concentracao inicial/.test(norm(v)))[0];
  if (pNu) {
    for (let c = pNu.c + 1; c < (L[pNu.l]?.length ?? 0); c++) {
      let rotulo = "";
      for (let l = pNu.l - 1; l >= Math.max(0, pNu.l - 3) && !rotulo; l--) rotulo = txt(cel(L, l, c));
      const nu = num(cel(L, pNu.l, c));
      if (!rotulo || nu == null) continue;
      constantes.push({ partes: partesDaSerie(rotulo), rotulo, nu, c0: pC0 ? num(cel(L, pC0.l, c)) : null });
    }
  }
  // resultados: linha de cabeçalho com "Slope", "Sc" e "D"
  const resultados: { partes: ReturnType<typeof partesDaSerie>; slope: number | null; sc: number | null; d: number | null }[] = [];
  const cab = acharTodas(L, (v) => /^slope/.test(norm(v)))[0];
  if (cab) {
    const col = (re: RegExp) => { for (let c = 0; c < (L[cab.l]?.length ?? 0); c++) if (re.test(norm(cel(L, cab.l, c)))) return c; return -1; };
    const cSc = col(/^sc$/), cD = col(/^d$/), cT = col(/^temperatura/), cMin = col(/^mineralog/), cAc = col(/^acido/);
    for (let l = cab.l + 1; l < L.length; l++) {
      const sc = num(cel(L, l, cSc));
      if (sc == null) continue;
      const rotulo = [txt(cel(L, l, cMin)), txt(cel(L, l, cAc)), txt(cel(L, l, cT))].join(" ");
      resultados.push({ partes: partesDaSerie(rotulo), slope: num(cel(L, l, cab.c)), sc, d: num(cel(L, l, cD)) });
    }
  }
  return { constantes, resultados };
}

// ---------------------------------------------------------------------------
// 2. "calculo dissertação" (aba "Calculo TR & De")
// ---------------------------------------------------------------------------
function lerDissertacao(aba: string, L: Linhas): SeriePlanilha[] {
  const cab = acharTodas(L, (v) => /^codigo da amostra/.test(norm(v)))[0];
  if (!cab) return [];
  const col = (re: RegExp) => { for (let c = 0; c < (L[cab.l]?.length ?? 0); c++) if (re.test(norm(cel(L, cab.l, c)))) return c; return -1; };
  const cMin = col(/^mineralog/), cRpm = col(/^rotacao \(rpm\)/), cPor = col(/^porosidade/), cSlopeH = col(/^slope \((hcl|hac|h)/),
    cTr = col(/^tr\b/), cSlope = col(/^slope \(tr/), cSc = col(/^sc$/), cD = col(/^de\b/);
  const valorAoLado = (re: RegExp) => { const p = acharTodas(L, (v) => re.test(norm(v)))[0]; return p ? num(cel(L, p.l, p.c + 1)) : null; };
  const nu = valorAoLado(/^viscosidade cinematica/), c0 = valorAoLado(/^concentracao inicial/);
  const series: SeriePlanilha[] = [];
  let atual: SeriePlanilha | null = null;
  for (let l = cab.l + 1; l < L.length; l++) {
    const codigo = txt(cel(L, l, cab.c)).toUpperCase();
    if (!CODIGO.test(codigo)) continue;
    // rótulo da série ("IL HCl 45 °C") na 1ª linha do grupo, à direita do D
    let rotulo = "";
    for (let c = Math.max(cD, cab.c) + 1; c < (L[l]?.length ?? 0) && !rotulo; c++) rotulo = /\d\s*°?\s*c/i.test(txt(cel(L, l, c))) ? txt(cel(L, l, c)) : "";
    const mineral = txt(cel(L, l, cMin)) || null;
    if (rotulo || !atual || (mineral && atual.mineralogia && mineral !== atual.mineralogia)) {
      // grupo sem rótulo (ex.: COQ): mesma planilha, então mesmo ácido e temperatura do grupo anterior
      const anterior: SeriePlanilha | null = atual;
      const partes: ReturnType<typeof partesDaSerie> = rotulo ? partesDaSerie(rotulo)
        : { sigla: mineral?.toUpperCase() ?? null, acido: anterior?.acido ?? null, temperatura_c: anterior?.temperatura_c ?? null };
      const nova: SeriePlanilha = { aba, nome: nomeSerie(partes, rotulo || `${txt(cel(L, l, cMin))} (${aba})`), ...partes, mineralogia: mineral,
        discos: [], c0_mol_cm3: c0, viscosidade_cm2_s: nu, fonte_constantes: `planilha "${aba}"`,
        planilha: { slope: num(cel(L, l, cSlope)), sc: num(cel(L, l, cSc)), d_cm2_s: num(cel(L, l, cD)) } };
      series.push(nova);
      atual = nova;
    }
    const grupo: SeriePlanilha = atual;
    const rpm = num(cel(L, l, cRpm));
    if (rpm == null) continue;
    const por = num(cel(L, l, cPor));
    const sh = num(cel(L, l, cSlopeH));
    grupo.discos.push({
      codigo, rotacao_rpm: rpm, replica: grupo.discos.filter((d) => d.rotacao_rpm === rpm).length + 1, taxa: num(cel(L, l, cTr)),
      porosidade_pct: por == null ? null : por <= 1 ? por * 100 : por, tempos_s: [], h_mol_l: [],
      inclinacao_h: sh == null ? null : -Math.abs(sh), r2_h: null,
    });
  }
  return series;
}

// ---------------------------------------------------------------------------
export function lerResultadosRda(bruta: Record<string, unknown[][]>): ResultadosLidos {
  const problemas: ResultadosLidos["problemas"] = [];
  const abas = Object.keys(bruta);
  const dissert = abas.flatMap((a) => lerDissertacao(a, bruta[a]));
  if (dissert.length) return { formato: "dissertacao", series: dissert, problemas };

  const coef = abas.find((a) => /coef/.test(norm(a)));
  const { constantes, resultados } = coef ? lerCoefDif(bruta[coef]) : { constantes: [], resultados: [] };
  if (!coef) problemas.push({ severidade: "AVISO", mensagem: 'Sem a aba "Coef. dif.": C₀ e ν precisam ser informados em cada série.' });
  const series: SeriePlanilha[] = [];
  for (const a of abas) {
    if (a === coef) continue;
    const s = lerAbaResultados(a, bruta[a]);
    if (!s) continue;
    const igual = (p: ReturnType<typeof partesDaSerie>) => p.acido === s.acido && p.temperatura_c === s.temperatura_c;
    const k = constantes.find((x) => igual(x.partes));
    if (k) { s.c0_mol_cm3 = k.c0; s.viscosidade_cm2_s = k.nu; s.fonte_constantes = `aba "${coef}" (${k.rotulo})`; }
    else if (coef) problemas.push({ severidade: "AVISO", mensagem: `"${a}": sem C₀/ν para ${s.acido ?? "?"} ${s.temperatura_c ?? "?"} °C na aba "${coef}".` });
    const res = resultados.find((x) => igual(x.partes) && (!x.partes.sigla || x.partes.sigla === s.sigla));
    if (res) s.planilha = { slope: res.slope, sc: res.sc, d_cm2_s: res.d };
    for (const d of s.discos) if (d.taxa == null) problemas.push({ severidade: "AVISO", mensagem: `"${a}": ${d.codigo} (${d.rotacao_rpm} rpm) sem taxa na planilha.` });
    series.push(s);
  }
  return { formato: series.length ? "resultados" : "desconhecido", series, problemas };
}
