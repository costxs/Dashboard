// Interpretação do EDS: cópia fiel de razaoMgCaMg, sugestaoMineral e conferirDrxEds de drxmev/lerMev.ts (gerencial),
// sem as dependências de leitura de arquivo. Mudou lá, mude aqui.
export interface ElementoEdsV { elemento: string; pct_massa: number | null; pct_atomico: number | null }

const MASSA_ATOMICA: Record<string, number> = {
  H: 1.008, B: 10.81, C: 12.011, N: 14.007, O: 15.999, F: 18.998, Na: 22.990, Mg: 24.305, Al: 26.982, Si: 28.085, P: 30.974,
  S: 32.06, Cl: 35.45, K: 39.098, Ca: 40.078, Ti: 47.867, Cr: 51.996, Mn: 54.938, Fe: 55.845, Ni: 58.693, Cu: 63.546, Zn: 65.38,
  Sr: 87.62, Zr: 91.224, Pd: 106.42, Ba: 137.33, Pt: 195.08, Au: 196.97,
};

function massaParaAtomico(elementos: ElementoEdsV[]): Map<string, number> {
  const mols = elementos.filter((e) => e.pct_massa != null && MASSA_ATOMICA[e.elemento]).map((e) => ({ el: e.elemento, n: e.pct_massa! / MASSA_ATOMICA[e.elemento] }));
  const soma = mols.reduce((s, x) => s + x.n, 0);
  return new Map(soma > 0 ? mols.map((x) => [x.el, (100 * x.n) / soma]) : []);
}
const atomico = (elementos: ElementoEdsV[]) => elementos.some((e) => e.pct_atomico != null)
  ? new Map(elementos.filter((e) => e.pct_atomico != null).map((e) => [e.elemento, e.pct_atomico!])) : massaParaAtomico(elementos);

/** Mg/(Ca+Mg) em mol. Null se não houver Ca nem Mg. */
export function razaoMgCaMg(elementos: ElementoEdsV[]): number | null {
  const at = atomico(elementos);
  const ca = at.get("Ca") ?? 0, mg = at.get("Mg") ?? 0;
  return ca + mg > 0 ? mg / (ca + mg) : null;
}

export function sugestaoMineral(elementos: ElementoEdsV[]): string[] {
  const at = atomico(elementos);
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

/** Confere o EDS com o DRX da mesma amostra. EDS é de um ponto; DRX é da amostra toda: diferença pode ser real. */
export function conferirDrxEds(fases: { mineral: string; pct: number | null }[], espectros: { elementos: ElementoEdsV[] }[]): string[] {
  const avisos: string[] = [];
  const pct = (re: RegExp) => fases.filter((f) => re.test(f.mineral)).reduce((s, f) => s + (f.pct ?? 0), 0);
  const razoes = espectros.map((e) => razaoMgCaMg(e.elementos)).filter((x): x is number => x != null);
  if (!razoes.length || !fases.some((f) => f.pct != null)) return avisos;
  const media = razoes.reduce((s, x) => s + x, 0) / razoes.length;
  const dolo = pct(/^dolomita/i), calc = pct(/^calcita/i);
  const n = (v: number, c: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: c, maximumFractionDigits: c });
  if (dolo < 10 && media > 0.3)
    avisos.push(`EDS com Mg/(Ca+Mg) médio de ${n(media, 2)} (típico de dolomita), mas o DRX dá ${n(dolo, 0)}% de dolomita: conferir`);
  if (dolo > 50 && media < 0.1)
    avisos.push(`DRX com ${n(dolo, 0)}% de dolomita, mas o EDS quase não tem Mg (Mg/(Ca+Mg) = ${n(media, 2)}): conferir os pontos analisados`);
  if (calc > 80 && media > 0.35)
    avisos.push(`DRX com ${n(calc, 0)}% de calcita, mas o EDS parece dolomítico: conferir`);
  const si = Math.max(0, ...espectros.map((e) => e.elementos.find((x) => x.elemento === "Si")?.pct_atomico ?? 0));
  if (si > 5 && pct(/^quartzo|silic|caulin|ilita|muscov|albita|clor|esmect/i) === 0)
    avisos.push(`EDS com até ${n(si, 1)}% atômico de Si, mas o DRX não tem quartzo nem silicato: conferir`);
  return avisos;
}
