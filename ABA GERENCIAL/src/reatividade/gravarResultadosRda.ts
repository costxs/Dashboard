// =============================================================================
// Grava no banco o que lerResultadosRda leu das planilhas de séries do laboratório:
//   - cada disco vai para o SEU ensaio de RDA (analise_rda da amostra com aquele código): o do mesmo disco na
//     mesma rotação (o "aguardando resultado" que veio do controle) ou um novo;
//   - taxa, série, rotação, porosidade e a curva [H⁺] × tempo (rda_leituras + curvas) quando o disco ainda não
//     tem boletim gravado. Se já tem (taxa calculada do boletim), o boletim vale e a planilha só é comparada;
//   - a série (rda_series: C₀, ν, slope, Sc, D) com calcularEGravarSerie, e o ν no catálogo de viscosidade.
// =============================================================================
import type { SupabaseClient } from "@supabase/supabase-js";
import { calcularEGravarSerie } from "./gravarRda";
import type { SeriePlanilha } from "./lerResultadosRda";

export interface EscolhaSerie {
  serie: SeriePlanilha;
  /** sistema ácido dos discos que ainda não têm ensaio (e da série) */
  id_sistema: string | null;
  /** nome da série no sistema (padrão: serie.nome) */
  nome?: string;
  /** calcular e gravar rda_series (precisa de C₀ e ν) */
  gravarSerie: boolean;
}

export interface LinhaRelatorio {
  serie: string;
  codigo: string;
  rotacao_rpm: number;
  situacao: "atualizado" | "criado" | "sem amostra" | "mantido o boletim" | "sem sistema" | "erro";
  detalhe?: string;
}

export interface ResultadoImportacao {
  linhas: LinhaRelatorio[];
  series: { nome: string; sc: number | null; d_cm2_s: number | null; erro?: string }[];
}

type Erro = { message: string } | null;
const falhou = (e: Erro, onde: string) => { if (e) throw new Error(`${onde}: ${e.message}`); };
const maisComum = <T,>(xs: T[]) => {
  const n = new Map<T, number>();
  for (const x of xs) if (x != null) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};

export async function gravarResultadosRda(sb: SupabaseClient, escolhas: EscolhaSerie[], arquivo: string): Promise<ResultadoImportacao> {
  const linhas: LinhaRelatorio[] = [];
  const series: ResultadoImportacao["series"] = [];
  const codigos = [...new Set(escolhas.flatMap((e) => e.serie.discos.map((d) => d.codigo)))];
  const amostras = new Map<string, { id: string; projeto_id: string; litologia: string | null }>();
  for (let i = 0; i < codigos.length; i += 150) {
    const { data, error } = await sb.from("amostras").select("id, codigo, projeto_id, litologia").in("codigo", codigos.slice(i, i + 150));
    falhou(error, "amostras");
    for (const a of (data ?? []) as { id: string; codigo: string; projeto_id: string; litologia: string | null }[]) amostras.set(a.codigo.toUpperCase(), a);
  }

  for (const esc of escolhas) {
    const s = esc.serie, nome = (esc.nome ?? s.nome).trim();
    const projetos: string[] = [], lits: (string | null)[] = [];
    for (const d of s.discos) {
      const base = { serie: nome, codigo: d.codigo, rotacao_rpm: d.rotacao_rpm };
      const am = amostras.get(d.codigo.toUpperCase());
      if (!am) { linhas.push({ ...base, situacao: "sem amostra", detalhe: "código não está no banco de amostras" }); continue; }
      projetos.push(am.projeto_id); lits.push(am.litologia);
      try {
        const { data: ex, error } = await sb.from("analise_rda")
          .select("id, rotacao_rpm, origem_registro, taxa_reacao_mol_cm2_s, taxa_calculada, id_sistema, temperatura_c, conc_inicial_mol_l, mineral")
          .eq("amostra_id", am.id).order("id");
        falhou(error, "analise_rda");
        const rows = (ex ?? []) as { id: number; rotacao_rpm: number | null; origem_registro: string; taxa_reacao_mol_cm2_s: number | null;
          taxa_calculada: boolean | null; id_sistema: string | null; temperatura_c: number | null; conc_inicial_mol_l: number | null; mineral: string | null }[];
        const alvo = rows.find((r) => Number(r.rotacao_rpm) === d.rotacao_rpm) ?? rows.find((r) => r.rotacao_rpm == null && r.taxa_reacao_mol_cm2_s == null) ?? null;
        const doBoletim = !!alvo && alvo.taxa_calculada === true && alvo.taxa_reacao_mol_cm2_s != null;

        const patch: Record<string, unknown> = { serie: nome, rotacao_rpm: d.rotacao_rpm, tipo_variavel: "rotação (RDA)" };
        if (!doBoletim) {
          if (d.taxa != null) {
            Object.assign(patch, { taxa_reacao_mol_cm2_s: d.taxa, taxa_calculada: false,
              metodo_taxa: `planilha "${arquivo}", aba "${s.aba}" (TR informada; 2·|d[H+]/dt| / área corrigida)` });
          }
          if (d.porosidade_pct != null) patch.porosidade_pct = d.porosidade_pct;
          if (d.inclinacao_h != null) patch.inclinacao_h = d.inclinacao_h;
          if (d.r2_h != null) patch.r2_h = d.r2_h;
          if (d.tempos_s.length) { patch.n_pontos = d.tempos_s.length; patch.tempo_min = Math.max(...d.tempos_s) / 60; }
        }
        if (!alvo?.temperatura_c && s.temperatura_c != null) patch.temperatura_c = s.temperatura_c;
        if (!alvo?.conc_inicial_mol_l && d.h_mol_l.length) patch.conc_inicial_mol_l = d.h_mol_l[0];
        if (!alvo?.id_sistema && esc.id_sistema) patch.id_sistema = esc.id_sistema;
        // mineral pela rocha do disco (SD = dolomita; IL, COQ = calcita)
        if (!alvo?.mineral) { const m = /dolom/i.test(am.litologia ?? "") ? "dolomita" : /lime|indiana|coquin|calc/i.test(am.litologia ?? "") ? "calcita" : null; if (m) patch.mineral = m; }

        let id: number;
        if (alvo) {
          const { error: e1 } = await sb.from("analise_rda").update(patch).eq("id", alvo.id);
          falhou(e1, "analise_rda");
          id = alvo.id;
        } else {
          if (!esc.id_sistema) { linhas.push({ ...base, situacao: "sem sistema", detalhe: "o disco não tem ensaio: escolha o sistema ácido da série" }); continue; }
          const { data: novo, error: e2 } = await sb.from("analise_rda")
            .insert({ amostra_id: am.id, origem_registro: "formulario", id_sistema: esc.id_sistema, ...patch }).select("id").single();
          falhou(e2, "analise_rda");
          id = Number((novo as { id: number }).id);
        }

        // curva [H⁺] × tempo: só se o ensaio ainda não tem leituras (as do boletim valem mais)
        if (!doBoletim && d.tempos_s.length) {
          const { count, error: e3 } = await sb.from("rda_leituras").select("ordem", { count: "exact", head: true }).eq("analise_id", id);
          falhou(e3, "rda_leituras");
          if (!count) {
            const { error: e4 } = await sb.from("rda_leituras").insert(d.tempos_s.map((t, i) => ({
              analise_id: id, ordem: i, rotulo: `${d.codigo}-T${i}`, tempo_s: t, h_mol_l: d.h_mol_l[i], usado: true,
            })));
            falhou(e4, "rda_leituras");
            const { data: cs, error: e5 } = await sb.from("curvas").select("id").eq("analise_tabela", "analise_rda").eq("analise_id", id);
            falhou(e5, "curvas");
            if (!(cs ?? []).length) {
              const { data: c, error: e6 } = await sb.from("curvas").insert({
                amostra_id: am.id, analise_tabela: "analise_rda", analise_id: id, nome: "[H⁺] × tempo (RDA)",
                x_grandeza: "Tempo", x_unidade: "s", y_grandeza: "[H⁺]", y_unidade: "mol/L",
              }).select("id").single();
              falhou(e6, "curvas");
              const { error: e7 } = await sb.from("curva_pontos").insert(d.tempos_s.map((t, i) => ({ curva_id: (c as { id: number }).id, ordem: i, x: t, y: d.h_mol_l[i] })));
              falhou(e7, "curva_pontos");
            }
          }
        }
        const dif = doBoletim && d.taxa != null && alvo!.taxa_reacao_mol_cm2_s
          ? ` (boletim ${Number(alvo!.taxa_reacao_mol_cm2_s).toExponential(3)} · planilha ${d.taxa.toExponential(3)})` : "";
        linhas.push({ ...base, situacao: doBoletim ? "mantido o boletim" : alvo ? "atualizado" : "criado", detalhe: `ensaio ${id}${dif}` });
      } catch (e) {
        linhas.push({ ...base, situacao: "erro", detalhe: e instanceof Error ? e.message : String(e) });
      }
    }

    // série e ν
    if (esc.gravarSerie && s.c0_mol_cm3 && s.viscosidade_cm2_s && projetos.length) {
      try {
        const projeto_id = maisComum(projetos)!;
        const r = await calcularEGravarSerie(sb, {
          projeto_id, nome, litologia: maisComum(lits), id_sistema: esc.id_sistema, temperatura_c: s.temperatura_c,
          c0_mol_cm3: s.c0_mol_cm3, viscosidade_cm2_s: s.viscosidade_cm2_s, fonte_viscosidade: s.fonte_constantes,
          diametro_cm: 3.81, modo_omega: "planilha", observacoes: `importada de "${arquivo}", aba "${s.aba}"`,
        });
        series.push({ nome, sc: r.resultado.sc, d_cm2_s: r.resultado.d_cm2_s });
        if (esc.id_sistema && s.temperatura_c != null) {
          await sb.from("viscosidade_fluido").upsert(
            { id_sistema: esc.id_sistema, temperatura_c: s.temperatura_c, viscosidade_cinematica_cm2_s: s.viscosidade_cm2_s, fonte: s.fonte_constantes },
            { onConflict: "id_sistema,temperatura_c", ignoreDuplicates: true });
        }
      } catch (e) {
        series.push({ nome, sc: null, d_cm2_s: null, erro: e instanceof Error ? e.message : String(e) });
      }
    }
  }
  return { linhas, series };
}
