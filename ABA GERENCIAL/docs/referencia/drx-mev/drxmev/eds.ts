// =============================================================================
// Química do EDS sem dependências: % massa -> % atômico, razão Mg/(Ca+Mg) e dica de mineral.
// Separado do leitor de arquivos para o dashboard usar sem carregar Excel/Word/PDF.
// =============================================================================
/** posição de um ponto de EDS na imagem: x, y de 0 a 1 (área: largura e altura também) */
export interface PontoNaImagem { ponto: string; x: number; y: number; largura?: number | null; altura?: number | null }

export interface ElementoEds { elemento: string; linha: string | null; pct_massa: number | null; sigma_pct_massa: number | null; pct_atomico: number | null }

export const MASSA_ATOMICA: Record<string, number> = {
  H: 1.008, B: 10.81, C: 12.011, N: 14.007, O: 15.999, F: 18.998, Na: 22.990, Mg: 24.305, Al: 26.982, Si: 28.085, P: 30.974,
  S: 32.06, Cl: 35.45, K: 39.098, Ca: 40.078, Ti: 47.867, Cr: 51.996, Mn: 54.938, Fe: 55.845, Ni: 58.693, Cu: 63.546, Zn: 65.38,
  Sr: 87.62, Zr: 91.224, Pd: 106.42, Ba: 137.33, Pt: 195.08, Au: 196.97,
};

export function massaParaAtomico(elementos: ElementoEds[]): Map<string, number> {
  const mols = elementos.filter((e) => e.pct_massa != null && MASSA_ATOMICA[e.elemento]).map((e) => ({ el: e.elemento, n: e.pct_massa! / MASSA_ATOMICA[e.elemento] }));
  const soma = mols.reduce((s, x) => s + x.n, 0);
  return new Map(soma > 0 ? mols.map((x) => [x.el, (100 * x.n) / soma]) : []);
}

export function razaoMgCaMg(elementos: ElementoEds[]): number | null {
  const at = elementos.some((e) => e.pct_atomico != null) ? new Map(elementos.filter((e) => e.pct_atomico != null).map((e) => [e.elemento, e.pct_atomico!])) : massaParaAtomico(elementos);
  const ca = at.get("Ca") ?? 0, mg = at.get("Mg") ?? 0;
  return ca + mg > 0 ? mg / (ca + mg) : null;
}

export function sugestaoMineral(elementos: ElementoEds[]): string[] {
  const at = elementos.some((e) => e.pct_atomico != null) ? new Map(elementos.filter((e) => e.pct_atomico != null).map((e) => [e.elemento, e.pct_atomico!])) : massaParaAtomico(elementos);
  const g = (s: string) => at.get(s) ?? 0;
  const dicas: string[] = [];
  const r = razaoMgCaMg(elementos);
  if (r != null && g("Ca") + g("Mg") >= 2) {
    if (r < 0.05) dicas.push("carbonato de cálcio (calcita)");
    else if (r >= 0.35 && r <= 0.65) dicas.push("Ca ≈ Mg: dolomita");
    else if (r > 0.65) dicas.push("Mg bem maior que Ca (magnesita?)");
    else dicas.push("Mg intermediário: calcita magnesiana ou mistura calcita + dolomita");
  }
  if (g("Si") >= 2 && g("Al") >= 1) dicas.push("Si + Al: argilomineral ou feldspato");
  else if (g("Si") >= 2) dicas.push("Si: quartzo ou silicato");
  if (g("S") >= 1 && g("Fe") >= 1) dicas.push("Fe + S: pirita");
  else if (g("S") >= 1 && g("Ca") >= 1) dicas.push("Ca + S: sulfato (anidrita/gipsita)");
  if (g("P") >= 0.5 && g("Ca") >= 1) dicas.push("Ca + P: fosfato de cálcio (apatita, ex.: fragmento de osso ou concha fosfática)");
  if (g("Sr") >= 0.5) dicas.push("Sr: celestina ou Sr no carbonato");
  if (g("Ba") >= 0.5 && g("S") >= 0.5) dicas.push("Ba + S: barita");
  if (g("Cl") >= 1 && g("Na") >= 1) dicas.push("Na + Cl: halita (sal)");
  return dicas;
}
