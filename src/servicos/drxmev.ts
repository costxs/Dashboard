// Consultas (somente leitura) de DRX e MEV/EDS de uma amostra, ou de uma análise pelo id (migrações 032, 033 e 034).
import { BUCKET_ARQUIVOS, supabase, verificar } from "../lib/supabase";
import type { PontoNaImagem } from "../components/mev/eds";

export interface FaseDrxV {
  mineral: string; pct: number | null; ref_code: string | null; id_ficha: number | null; nome_original: string | null
  formula: string | null; score: number | null
}
export interface PicoDrxV { pos_2theta: number; d_angstrom: number | null; altura_cts: number | null; int_rel_pct: number | null; fase: string | null }
export interface PicoReferenciaV { d?: number | null; dois_theta?: number | null; i_rel?: number | null; hkl?: string | null }
export interface FichaV { id: number; ref_code: string; banco: string | null; mineral: string; formula: string | null; picos_referencia: PicoReferenciaV[] | null }
export interface AnaliseDrxV {
  id: number; data_ensaio: string | null; momento: "antes" | "depois" | null; metodo: string | null; banco_referencia: string | null
  anodo: string | null; kalpha1_angstrom: number | null; tensao_kv: number | null; corrente_ma: number | null
  inicio_2theta: number | null; fim_2theta: number | null; passo_2theta: number | null; tempo_passo_s: number | null
  equipamento: string | null; software: string | null; arquivo_origem: string | null; responsavel: string | null; observacoes: string | null
  fases: FaseDrxV[]
}
export interface DetalheDrxV { picos: PicoDrxV[]; curva: { x: number[]; y: number[] } | null; fichas: FichaV[] }

/** Qual(is) análise(s) buscar: todas de uma amostra do banco, ou uma só pelo id (análise sem vínculo). */
export type FiltroAnalise = { amostraId: string } | { analiseId: number };
const coluna = (f: FiltroAnalise): [string, string | number] => ("amostraId" in f ? ["amostra_id", f.amostraId] : ["id", f.analiseId]);

export const listarDrxDaAmostra = (amostraId: string) => listarDrx({ amostraId });
export async function listarDrx(filtro: FiltroAnalise): Promise<AnaliseDrxV[]> {
  const analises = verificar(await supabase.from("analise_drx").select("*").eq(...coluna(filtro))
    .order("data_ensaio", { ascending: false, nullsFirst: false }).order("id", { ascending: false })) as Omit<AnaliseDrxV, "fases">[];
  if (!analises.length) return [];
  const fases = verificar(await supabase.from("drx_fases").select("analise_id, mineral, pct, ref_code, id_ficha, nome_original, formula, score")
    .in("analise_id", analises.map((a) => a.id))) as (FaseDrxV & { analise_id: number })[];
  return analises.map((a) => ({
    ...a,
    fases: fases.filter((f) => f.analise_id === a.id).map((f) => ({ ...f, pct: f.pct == null ? null : Number(f.pct) }))
      .sort((x, y) => (y.pct ?? -1) - (x.pct ?? -1)),
  }));
}

export async function detalheDrx(a: AnaliseDrxV): Promise<DetalheDrxV> {
  const idsFichas = [...new Set(a.fases.map((f) => f.id_ficha).filter((i): i is number => i != null))];
  const [picos, curvas, fichas] = await Promise.all([
    supabase.from("drx_picos").select("pos_2theta, d_angstrom, altura_cts, int_rel_pct, fase").eq("analise_id", a.id).order("ordem"),
    supabase.from("curvas").select("id").eq("analise_tabela", "analise_drx").eq("analise_id", a.id).order("id").limit(1),
    idsFichas.length
      ? supabase.from("fichas_cristalograficas").select("id, ref_code, banco, mineral, formula, picos_referencia").in("id", idsFichas)
      : Promise.resolve({ data: [], error: null }),
  ]);
  const ids = verificar(curvas) as { id: number }[];
  let curva: DetalheDrxV["curva"] = null;
  if (ids.length) {
    // o difratograma tem milhares de pontos: lê em páginas de 1000
    const x: number[] = [], y: number[] = [];
    for (let de = 0; ; de += 1000) {
      const pts = verificar(await supabase.from("curva_pontos").select("x, y").eq("curva_id", ids[0].id).order("ordem").range(de, de + 999)) as { x: number; y: number }[];
      pts.forEach((p) => { x.push(Number(p.x)); y.push(Number(p.y)); });
      if (pts.length < 1000) break;
    }
    curva = x.length ? { x, y } : null;
  }
  return {
    picos: (verificar(picos) as PicoDrxV[]).map((p) => ({ ...p, pos_2theta: Number(p.pos_2theta) })),
    curva,
    fichas: verificar(fichas) as FichaV[],
  };
}

export interface EdsV { ponto: string; tipo_ponto: string | null; elemento: string; linha: string | null; pct_massa: number | null; sigma_pct_massa: number | null; pct_atomico: number | null }
export interface ImagemMevV {
  id: number; ordem: number; legenda: string | null;
  /** micrografia | mapa_eds | grafico_eds (033); url_original: TIFF do microscópio, quando houver */
  tipo: "micrografia" | "mapa_eds" | "grafico_eds" | null; url_original: string | null; aumento: string | null; detector: string | null; tensao_kv: number | null
  distancia_trabalho_mm: number | null; escala: string | null; url: string | null
  /** posição de cada ponto de EDS na foto (migração 034); vazio se ninguém marcou */
  pontos: PontoNaImagem[]
}
export interface AnaliseMevV {
  id: number; data_ensaio: string | null; momento: "antes" | "depois" | null; aumento: string | null; detector: string | null
  tensao_kv: number | null; distancia_trabalho_mm: number | null; equipamento: string | null; software: string | null
  descricao: string | null; responsavel: string | null; observacoes: string | null; arquivo_origem: string | null
  eds: EdsV[]; imagens: ImagemMevV[]
}

export const listarMevDaAmostra = (amostraId: string) => listarMev({ amostraId });
export async function listarMev(filtro: FiltroAnalise): Promise<AnaliseMevV[]> {
  const analises = verificar(await supabase.from("analise_mev").select("*").eq(...coluna(filtro))
    .order("data_ensaio", { ascending: false, nullsFirst: false }).order("id", { ascending: false })) as Omit<AnaliseMevV, "eds" | "imagens">[];
  if (!analises.length) return [];
  const ids = analises.map((a) => a.id);
  const [eds, imgs] = await Promise.all([
    supabase.from("mev_eds").select("analise_id, ponto, tipo_ponto, elemento, linha, pct_massa, sigma_pct_massa, pct_atomico").in("analise_id", ids).order("id"),
    supabase.from("mev_imagens").select("id, analise_id, ordem, legenda, aumento, detector, tensao_kv, distancia_trabalho_mm, escala, tipo, arquivo:arquivos!arquivo_id(caminho), original:arquivos!arquivo_original_id(caminho)")
      .in("analise_id", ids).order("ordem"),
  ]);
  const linhasEds = verificar(eds) as (EdsV & { analise_id: number })[];
  type Emb = { caminho: string } | { caminho: string }[] | null;
  const imagens = verificar(imgs) as unknown as (Omit<ImagemMevV, "url" | "url_original" | "pontos"> & { analise_id: number; arquivo: Emb; original: Emb })[];
  // pontos marcados na foto; se a tabela ainda não existir (banco sem a 034), segue sem pontos
  const pts = imagens.length
    ? await supabase.from("mev_pontos_imagem").select("imagem_id, ponto, x, y, largura, altura").in("imagem_id", imagens.map((i) => i.id))
    : { data: [], error: null };
  const pontos = (pts.error ? [] : pts.data ?? []) as (PontoNaImagem & { imagem_id: number })[];
  const cam = (e: Emb) => (Array.isArray(e) ? e[0]?.caminho : e?.caminho) ?? null;
  const caminhos = imagens.flatMap((i) => [cam(i.arquivo), cam(i.original)]).filter((c): c is string => !!c);
  const urls = new Map<string, string>();
  if (caminhos.length) {
    const { data } = await supabase.storage.from(BUCKET_ARQUIVOS).createSignedUrls(caminhos, 3600);
    for (const d of data ?? []) if (d.path && d.signedUrl) urls.set(d.path, d.signedUrl);
  }
  const url = (e: Emb) => { const c = cam(e); return c ? urls.get(c) ?? null : null; };
  const n = (v: unknown) => (v == null ? null : Number(v));
  return analises.map((a) => ({
    ...a,
    eds: linhasEds.filter((e) => e.analise_id === a.id)
      .map((e) => ({ ...e, pct_massa: n(e.pct_massa), sigma_pct_massa: n(e.sigma_pct_massa), pct_atomico: n(e.pct_atomico) })),
    imagens: imagens.filter((i) => i.analise_id === a.id)
      .map(({ arquivo, original, analise_id: _b, ...i }) => ({ ...i, tipo: i.tipo ?? null, url: url(arquivo), url_original: url(original),
        pontos: pontos.filter((q) => q.imagem_id === i.id).map(({ imagem_id: _i, ...q }) => ({ ...q, x: Number(q.x), y: Number(q.y),
          largura: q.largura == null ? null : Number(q.largura), altura: q.altura == null ? null : Number(q.altura) })) })),
  }));
}

// ---------------------------------------------------------------------------
// Lista geral (view v_analises_drx_mev, migração 033): DRX e MEV, vinculadas ou não a uma amostra do banco
// ---------------------------------------------------------------------------
export interface AnaliseDrxMevV {
  ensaio: "drx" | "mev"; id: number; amostra_id: string | null; amostra: string | null; vinculada: boolean; projeto_id: string | null
  data_ensaio: string | null; momento: "antes" | "depois" | null; resumo: string | null; criado_em: string
}
export async function listarAnalisesDrxMev(projetoId?: string | null): Promise<AnaliseDrxMevV[]> {
  let q = supabase.from("v_analises_drx_mev").select("*");
  if (projetoId) q = q.eq("projeto_id", projetoId);
  return verificar(await q.order("data_ensaio", { ascending: false, nullsFirst: false }).order("criado_em", { ascending: false }).limit(2000)) as AnaliseDrxMevV[];
}
