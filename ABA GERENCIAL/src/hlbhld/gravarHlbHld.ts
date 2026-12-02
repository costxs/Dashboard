// =============================================================================
// Gravação do HLB/HLD no banco (migração 031): catálogo de tensoativos, formulações HLB e cenários HLD.
// As contas vêm de calculoHlbHld.ts; aqui a gente calcula e grava as entradas junto com os resultados,
// para o dashboard só ler.
// =============================================================================
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  eacnOtimo, hlbMistura, hld, salinidadeOtima, temperaturaOtima, varreduraHld,
  type ParametrosHld, type TipoTensoativo, type VariavelVarredura,
} from "./calculoHlbHld";

type Erro = { code?: string; message: string };
const pt = (e: Erro, onde: string) =>
  new Error(e.code === "42501" ? `${onde}: sem permissão (é preciso ser editor)`
    : e.code === "23505" ? `${onde}: já existe um registro com esse nome`
    : e.code === "23503" ? `${onde}: referência inexistente (${e.message})` : `${onde}: ${e.message}`);

export interface Tensoativo {
  id?: number; nome?: string; abreviacao?: string | null; tipo?: TipoTensoativo;
  hlb?: number | null; hlb_metodo?: "griffin" | "davies" | "mistura" | "catalogo" | null;
  grupos_davies?: unknown; cc?: number | null; k_eacn?: number | null; massa_molar_g_mol?: number | null;
  fonte?: string | null; observacoes?: string | null;
}

/** Cadastra ou atualiza um tensoativo no catálogo (editor). */
export async function salvarTensoativo(sb: SupabaseClient, t: Tensoativo): Promise<number> {
  const { id, ...linha } = t;         // id não vai no corpo (coluna gerada)
  if (id == null && (!linha.nome || !linha.tipo)) throw new Error("Tensoativo novo precisa de nome e tipo");
  const q = id != null
    ? sb.from("tensoativos").update(linha).eq("id", id).select("id").single()
    : sb.from("tensoativos").insert(linha).select("id").single();
  const { data, error } = await q;
  if (error) throw pt(error, "tensoativo");
  return Number((data as { id: number }).id);
}

export interface ItemFormulacao { id_tensoativo?: number | null; nome?: string | null; hlb: number; fracao: number }
export interface FormulacaoHlb {
  projeto_id: string; nome: string; oleo?: string | null; hlb_requerido?: number | null;
  itens: ItemFormulacao[]; observacoes?: string | null;
}

/** Calcula o HLBr do blend (média pesada) e grava a formulação. */
export async function salvarFormulacaoHlb(sb: SupabaseClient, f: FormulacaoHlb): Promise<{ id: number; hlbr: number | null }> {
  if (!f.itens.length) throw new Error("A formulação precisa de pelo menos um tensoativo");
  const hlbr = hlbMistura(f.itens.map((i) => ({ hlb: i.hlb, fracao: i.fracao })));
  const linha = { projeto_id: f.projeto_id, nome: f.nome, oleo: f.oleo ?? null, hlb_requerido: f.hlb_requerido ?? null,
    itens: f.itens, hlbr_calculado: hlbr, observacoes: f.observacoes ?? null };
  const { data, error } = await sb.from("hlb_formulacoes").upsert(linha, { onConflict: "projeto_id,nome" }).select("id").single();
  if (error) throw pt(error, "formulação HLB");
  return { id: Number((data as { id: number }).id), hlbr };
}

export interface CenarioHld {
  projeto_id: string; nome: string; id_tensoativo?: number | null; oleo?: string | null;
  parametros: ParametrosHld;
  varredura?: { variavel: VariavelVarredura; de: number; ate: number; passos?: number } | null;
  observacoes?: string | null;
}

/** Calcula o HLD, os ótimos e a varredura (se pedida) e grava o cenário. */
export async function salvarCenarioHld(sb: SupabaseClient, c: CenarioHld) {
  const p = c.parametros;
  const r = hld(p);
  const scan = c.varredura ? varreduraHld(p, c.varredura.variavel, c.varredura.de, c.varredura.ate, c.varredura.passos) : null;
  const linha = {
    projeto_id: c.projeto_id, nome: c.nome, id_tensoativo: c.id_tensoativo ?? null, oleo: c.oleo ?? null,
    tipo: p.tipo, cc: p.cc, k: r.k, alpha: r.alpha, eacn: p.eacn,
    salinidade_g_100ml: p.salinidade_g_100ml, salinidade_tensoativo_g_100ml: p.salinidade_tensoativo_g_100ml ?? null,
    temperatura_c: p.temperatura_c, b_etoxilado: p.b_etoxilado ?? null,
    hld: r.hld, winsor: r.winsor,
    salinidade_otima: salinidadeOtima(p), eacn_otimo: eacnOtimo(p), temperatura_otima: temperaturaOtima(p),
    variavel_varredura: c.varredura?.variavel ?? null, varredura: scan ? { pontos: scan.pontos, cruzamento: scan.cruzamento } : null,
    observacoes: c.observacoes ?? null,
  };
  const { data, error } = await sb.from("hld_cenarios").upsert(linha, { onConflict: "projeto_id,nome" }).select("id").single();
  if (error) throw pt(error, "cenário HLD");
  return { id: Number((data as { id: number }).id), resultado: r, varredura: scan };
}
