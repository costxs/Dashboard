// =============================================================================
// Importação de fichas cristalográficas: arquivos CIF (COD, ICSD, AMCSD, Materials Project…) e planilhas.
// O CIF traz célula, grupo espacial, fórmula e mineral; os picos de referência não vêm no CIF (seriam calculados
// pela estrutura): cole depois na edição da ficha, se precisar sobrepor ao difratograma.
// =============================================================================
import { lerDocumento, normalizarRotulo, num, type Celula } from "./documento";
import { mineralPt } from "./lerDrx";

export type BancoFicha = "ICDD" | "COD" | "ICSD" | "AMCSD" | "outro";
export interface FichaNova {
  ref_code: string; banco: BancoFicha | null; mineral: string; nome_original: string | null; formula: string | null
  sistema_cristalino: string | null; grupo_espacial: string | null
  a_angstrom: number | null; b_angstrom: number | null; c_angstrom: number | null
  alfa_graus: number | null; beta_graus: number | null; gama_graus: number | null
  rir: number | null; fonte: string | null; observacoes: string | null
  /** de onde veio (nome do arquivo e bloco/linha) */
  origem: string
}

/** "4.9896(2)" -> 4.9896; "?" e "." -> null */
const numCif = (v: string | undefined) => (v == null || v === "?" || v === "." ? null : num(v.replace(/\(\d+\)$/, "")));
const semAspas = (v: string | undefined) => (v == null ? null : v.replace(/^['"]|['"]$/g, "").trim() || null);

/** Sistema cristalino pelo número do grupo espacial (Tabelas Internacionais). */
export function sistemaPeloGrupo(n: number | null): string | null {
  if (n == null || n < 1 || n > 230) return null;
  return n <= 2 ? "triclínico" : n <= 15 ? "monoclínico" : n <= 74 ? "ortorrômbico" : n <= 142 ? "tetragonal"
    : n <= 167 ? "trigonal (romboédrico)" : n <= 194 ? "hexagonal" : "cúbico";
}
const SISTEMAS_EN: Record<string, string> = {
  triclinic: "triclínico", monoclinic: "monoclínico", orthorhombic: "ortorrômbico", tetragonal: "tetragonal",
  trigonal: "trigonal (romboédrico)", rhombohedral: "trigonal (romboédrico)", hexagonal: "hexagonal", cubic: "cúbico",
};

/** Lê os pares "_chave valor" de um bloco CIF (inclui valores entre aspas e em ;…; de várias linhas). Loops são ignorados. */
function paresCif(bloco: string): Map<string, string> {
  const m = new Map<string, string>();
  const linhas = bloco.split(/\r?\n/);
  for (let i = 0; i < linhas.length; i++) {
    const l = linhas[i].trim();
    if (l.startsWith("loop_")) { // pula o cabeçalho e as linhas do loop
      while (i + 1 < linhas.length && linhas[i + 1].trim().startsWith("_")) i++;
      while (i + 1 < linhas.length && linhas[i + 1].trim() && !linhas[i + 1].trim().startsWith("_") && !linhas[i + 1].trim().startsWith("loop_")) i++;
      continue;
    }
    const r = /^(_\S+)\s+(.+)$/.exec(l);
    if (r) { m.set(r[1].toLowerCase(), r[2].trim()); continue; }
    const s = /^(_\S+)\s*$/.exec(l);
    if (s && i + 1 < linhas.length) {
      const prox = linhas[i + 1];
      if (prox.startsWith(";")) { // texto de várias linhas
        const partes = [prox.slice(1)];
        i++;
        while (i + 1 < linhas.length && !linhas[i + 1].startsWith(";")) partes.push(linhas[++i]);
        i++;
        m.set(s[1].toLowerCase(), partes.join(" ").trim());
      } else { m.set(s[1].toLowerCase(), prox.trim()); i++; }
    }
  }
  return m;
}

/** Código da ficha no padrão do HighScore quando dá (COD 9000966 -> 96-900-0966; ICSD 12345 -> 98-001-2345). Confira na tela. */
function codigoDaFicha(m: Map<string, string>, arquivo: string): { ref: string; banco: BancoFicha | null } {
  const g = (k: string) => semAspas(m.get(k)) ?? undefined;
  const cod = g("_cod_database_code");
  if (cod && /^\d{7}$/.test(cod)) return { ref: `96-${cod.slice(0, 3)}-${cod.slice(3)}`, banco: "COD" };
  const icsd = g("_database_code_icsd");
  if (icsd && /^\d+$/.test(icsd)) { const p = icsd.padStart(7, "0"); return { ref: `98-${p.slice(0, 3)}-${p.slice(3)}`, banco: "ICSD" }; }
  const amcsd = g("_database_code_amcsd");
  if (amcsd) return { ref: `AMCSD-${amcsd}`, banco: "AMCSD" };
  const pdf = g("_pd_phase_name") ?? g("_database_code_pdf");
  if (pdf && /^\d{2}-\d{3}-\d{4}$/.test(pdf)) return { ref: pdf, banco: "ICDD" };
  const mp = g("_database_code_mp") ?? (/(mp-\d+)/i.exec(arquivo)?.[1] ?? undefined);
  if (mp) return { ref: mp, banco: "outro" };
  return { ref: arquivo.replace(/\.[^.]+$/, ""), banco: null };
}

export function lerCif(nome: string, texto: string): FichaNova[] {
  const blocos = texto.split(/^data_/m).slice(1);
  return blocos.map((b, i) => {
    const m = paresCif(b);
    const g = (k: string) => semAspas(m.get(k));
    const { ref, banco } = codigoDaFicha(m, blocos.length > 1 ? `${nome}#${i + 1}` : nome);
    const nomeOriginal = g("_chemical_name_mineral") ?? g("_chemical_name_common") ?? g("_chemical_name_systematic");
    const formula = g("_chemical_formula_sum") ?? g("_chemical_formula_structural");
    const grupo = g("_space_group_name_h-m_alt") ?? g("_symmetry_space_group_name_h-m");
    const nGrupo = numCif(m.get("_space_group_it_number") ?? m.get("_symmetry_int_tables_number"));
    const sistemaTxt = g("_space_group_crystal_system") ?? g("_symmetry_cell_setting");
    return {
      ref_code: ref, banco, mineral: mineralPt(nomeOriginal ?? "", formula), nome_original: nomeOriginal, formula,
      sistema_cristalino: (sistemaTxt && SISTEMAS_EN[sistemaTxt.toLowerCase()]) ?? sistemaPeloGrupo(nGrupo),
      grupo_espacial: grupo,
      a_angstrom: numCif(m.get("_cell_length_a")), b_angstrom: numCif(m.get("_cell_length_b")), c_angstrom: numCif(m.get("_cell_length_c")),
      alfa_graus: numCif(m.get("_cell_angle_alpha")), beta_graus: numCif(m.get("_cell_angle_beta")), gama_graus: numCif(m.get("_cell_angle_gamma")),
      rir: null,
      fonte: [banco ?? "CIF", g("_journal_name_full"), g("_journal_year")].filter(Boolean).join(" · ") || null,
      observacoes: g("_publ_section_title"),
      origem: blocos.length > 1 ? `${nome} (bloco ${i + 1})` : nome,
    };
  });
}

// ---------------- Planilha (CSV, Excel) ----------------
const COLUNAS: [keyof FichaNova, RegExp][] = [
  ["ref_code", /^(ref\.? ?code|codigo( da ficha)?|ficha|reference code|pdf)$/],
  ["banco", /^(banco|base|database)$/],
  ["mineral", /^(mineral|fase|nome)$/],
  ["nome_original", /^(nome original|compound name|nome no highscore)$/],
  ["formula", /^(formula|formula quimica|chemical formula)$/],
  ["sistema_cristalino", /^(sistema( cristalino)?|crystal system)$/],
  ["grupo_espacial", /^(grupo espacial|space group)$/],
  ["a_angstrom", /^a( \(a\)| \(å\)| \(angstrom\))?$/], ["b_angstrom", /^b( \(a\)| \(å\)| \(angstrom\))?$/], ["c_angstrom", /^c( \(a\)| \(å\)| \(angstrom\))?$/],
  ["alfa_graus", /^(alfa|alpha|α)( \(°\))?$/], ["beta_graus", /^(beta|β)( \(°\))?$/], ["gama_graus", /^(gama|gamma|γ)( \(°\))?$/],
  ["rir", /^(rir|i\/ic)$/], ["fonte", /^(fonte|source)$/], ["observacoes", /^(observacoes|obs|notes)$/],
];
const NUMERICOS = new Set<keyof FichaNova>(["a_angstrom", "b_angstrom", "c_angstrom", "alfa_graus", "beta_graus", "gama_graus", "rir"]);

export function bancoDoTexto(v: string | null, ref: string | null): BancoFicha | null {
  const t = (v ?? "").toUpperCase();
  for (const b of ["ICDD", "COD", "ICSD", "AMCSD"] as const) if (t.includes(b)) return b;
  if (ref && /^96-/.test(ref)) return "COD";
  if (ref && /^98-/.test(ref)) return "ICSD";
  if (ref && /^0\d-\d{3}-\d{4}$/.test(ref)) return "ICDD";
  return t ? "outro" : null;
}

export function lerTabelaFichas(nome: string, linhas: Celula[][]): FichaNova[] {
  const iCab = linhas.findIndex((l) => l.some((c) => /^(ref\.? ?code|codigo( da ficha)?|ficha|reference code)$/.test(normalizarRotulo(c))));
  if (iCab < 0) return [];
  const col = new Map<keyof FichaNova, number>();
  linhas[iCab].forEach((c, j) => { const r = normalizarRotulo(c); const k = COLUNAS.find(([, re]) => re.test(r))?.[0]; if (k && !col.has(k)) col.set(k, j); });
  const fichas: FichaNova[] = [];
  for (let i = iCab + 1; i < linhas.length; i++) {
    const l = linhas[i];
    const txt = (k: keyof FichaNova) => { const j = col.get(k); const v = j == null ? null : l[j]; return v == null || String(v).trim() === "" ? null : String(v).trim(); };
    const ref = txt("ref_code");
    if (!ref) continue;
    const f: FichaNova = {
      ref_code: ref, banco: bancoDoTexto(txt("banco"), ref), mineral: txt("mineral") ?? mineralPt(txt("nome_original") ?? "", txt("formula")),
      nome_original: txt("nome_original"), formula: txt("formula"), sistema_cristalino: txt("sistema_cristalino"), grupo_espacial: txt("grupo_espacial"),
      a_angstrom: null, b_angstrom: null, c_angstrom: null, alfa_graus: null, beta_graus: null, gama_graus: null, rir: null,
      fonte: txt("fonte") ?? nome, observacoes: txt("observacoes"), origem: `${nome} (linha ${i + 1})`,
    };
    for (const k of NUMERICOS) (f as unknown as Record<string, number | null>)[k] = num(txt(k));
    fichas.push(f);
  }
  return fichas;
}

/** Lê fichas de vários arquivos: .cif ou planilha (.csv, .txt, .xlsx). */
export async function lerArquivosFichas(arquivos: { nome: string; dados: Uint8Array }[]): Promise<{ fichas: FichaNova[]; problemas: string[] }> {
  const fichas: FichaNova[] = [], problemas: string[] = [];
  for (const a of arquivos) {
    try {
      if (/\.cif$/i.test(a.nome)) {
        const lidas = lerCif(a.nome, new TextDecoder("utf-8").decode(a.dados));
        if (!lidas.length) problemas.push(`${a.nome}: nenhum bloco data_ no CIF`);
        fichas.push(...lidas);
      } else {
        const doc = await lerDocumento(a.nome, a.dados);
        const lidas = doc.blocos.flatMap((b) => (b.tipo === "tabela" ? lerTabelaFichas(a.nome, b.linhas) : []));
        if (!lidas.length) problemas.push(`${a.nome}: não achei a coluna do código da ficha (ref. code / código)`);
        fichas.push(...lidas);
      }
    } catch (e) { problemas.push(`${a.nome}: ${e instanceof Error ? e.message : String(e)}`); }
  }
  // mesmo código repetido: fica o primeiro
  const vistos = new Set<string>();
  return { fichas: fichas.filter((f) => (vistos.has(f.ref_code) ? (problemas.push(`${f.origem}: código ${f.ref_code} repetido, ignorado`), false) : vistos.add(f.ref_code))), problemas };
}
