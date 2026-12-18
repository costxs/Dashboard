// =============================================================================
// Gravação de DRX e MEV no banco (migrações 025 e 026).
// A análise vai para uma amostra do banco (amostra_id) OU fica sem vínculo, só com o nome da amostra como veio no
// relatório (amostra_rotulo) e o projeto (projeto_id); dá para vincular depois com vincularAmostra().
//   gravarDrx: fichas cristalográficas (catálogo) + analise_drx + drx_fases + drx_picos + difratograma (curvas)
//              + arquivos originais no Storage
//   gravarMev: analise_mev + mev_eds + micrografias (Storage + arquivos + mev_imagens) + arquivo original
// Se algum passo falhar no meio, o que já foi gravado desta análise é desfeito (nada fica pela metade).
// =============================================================================
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ResultadoDrx } from "./lerDrx";
import type { PontoNaImagem, ResultadoMev } from "./lerMev";

type Erro = { code?: string; message: string };
const pt = (e: Erro, onde: string) =>
  new Error(e.code === "42501" ? `${onde}: sem permissão (é preciso ser editor do projeto)`
    : e.code === "23505" ? `${onde}: já existe (${e.message})`
    : e.code === "23503" ? `${onde}: referência inexistente (${e.message})` : `${onde}: ${e.message}`);

export interface ArquivoOriginal { nome: string; dados: Uint8Array | Blob; mime?: string }
const seguro = (nome: string) => nome.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w.-]+/g, "_").slice(0, 120);

/** Para onde vai a análise: amostra do banco, ou (sem vínculo) projeto + nome da amostra. */
export interface Destino { amostra_id?: string | null; projeto_id?: string | null; amostra_rotulo?: string | null }
function conferirDestino(d: Destino) {
  if (d.amostra_id) return;
  if (!d.projeto_id || !d.amostra_rotulo?.trim()) throw new Error("Escolha uma amostra do banco, ou informe o nome da amostra e o projeto");
}
const colunasDestino = (d: Destino) => ({ amostra_id: d.amostra_id ?? null, projeto_id: d.amostra_id ? null : d.projeto_id ?? null });
const pastaDestino = (d: Destino) => (d.amostra_id ? `amostras/${d.amostra_id}` : `projetos/${d.projeto_id}`);

async function enviarArquivo(sb: SupabaseClient, d: Destino, pasta: "drx" | "mev", analise_tabela: string, analise_id: number,
  a: ArquivoOriginal, tipo: string, ordem: number): Promise<{ id: number; caminho: string }> {
  const caminho = `${pastaDestino(d)}/${pasta}/${analise_id}/${String(ordem).padStart(2, "0")}_${seguro(a.nome)}`;
  const up = await sb.storage.from("arquivos").upload(caminho, a.dados, { contentType: a.mime ?? "application/octet-stream", upsert: false });
  if (up.error) throw pt(up.error as Erro, `envio de ${a.nome}`);
  const tamanho = a.dados instanceof Uint8Array ? a.dados.byteLength : (a.dados as Blob).size;
  const { data, error } = await sb.from("arquivos").insert({ ...colunasDestino(d), analise_tabela, analise_id, tipo, nome_original: a.nome, caminho, tamanho_bytes: tamanho })
    .select("id").single();
  if (error) throw pt(error, "arquivos");
  return { id: Number((data as { id: number }).id), caminho };
}

async function desfazer(sb: SupabaseClient, tabela: "analise_drx" | "analise_mev", id: number, caminhos: string[]) {
  if (caminhos.length) await sb.storage.from("arquivos").remove(caminhos);
  await sb.from("arquivos").delete().eq("analise_tabela", tabela).eq("analise_id", id);
  const cs = await sb.from("curvas").select("id").eq("analise_tabela", tabela).eq("analise_id", id);
  for (const c of ((cs.data ?? []) as { id: number }[])) await sb.from("curvas").delete().eq("id", c.id);
  await sb.from(tabela).delete().eq("id", id);
}

// ---------------------------------------------------------------------------
// DRX
// ---------------------------------------------------------------------------
export interface GravarDrx extends Destino {
  resultado: ResultadoDrx;
  momento?: "antes" | "depois" | null;
  data_ensaio?: string | null;
  responsavel?: string | null;
  observacoes?: string | null;
  /** 'semiquantitativo' quando há %; 'qualitativo' quando só há as fases */
  metodo?: "semiquantitativo" | "qualitativo" | "Rietveld" | null;
  banco_referencia?: string | null;   // "ICDD PDF-4+ 2024", "COD"…
  originais?: ArquivoOriginal[];
}

export async function gravarDrx(sb: SupabaseClient, g: GravarDrx) {
  const r = g.resultado, p = r.parametros;
  conferirDestino(g);
  if (r.problemas.some((x) => x.severidade === "ERRO")) throw new Error("O DRX tem erros: corrija antes de gravar");
  if (!r.fases.length && !r.difratograma && !r.picos.length) throw new Error("Nada para gravar: nenhum difratograma, pico ou fase");

  // 1) fichas cristalográficas (catálogo): cria as que faltam; mantém o que alguém já completou à mão
  const fichas = new Map<string, number>();
  let fichasNovas = 0;
  const codigos = [...new Set(r.fases.map((f) => f.ref_code).filter((c): c is string => !!c))];
  if (codigos.length) {
    const ja = await sb.from("fichas_cristalograficas").select("id, ref_code").in("ref_code", codigos);
    if (ja.error) throw pt(ja.error, "fichas cristalográficas");
    for (const f of (ja.data ?? []) as { id: number; ref_code: string }[]) fichas.set(f.ref_code, Number(f.id));
    const novas = r.fases.filter((f) => f.ref_code && !fichas.has(f.ref_code))
      .filter((f, i, arr) => arr.findIndex((x) => x.ref_code === f.ref_code) === i)
      .map((f) => ({ ref_code: f.ref_code, banco: f.banco, mineral: f.mineral.replace(/\s*\(.*\)$/, ""), nome_original: f.nome_original, formula: f.formula, fonte: p.software ?? "importação de DRX" }));
    if (novas.length) {
      const ins = await sb.from("fichas_cristalograficas").insert(novas).select("id, ref_code");
      if (ins.error) throw pt(ins.error, "fichas cristalográficas");
      for (const f of (ins.data ?? []) as { id: number; ref_code: string }[]) fichas.set(f.ref_code, Number(f.id));
      fichasNovas = novas.length;
    }
  }

  // 2) análise
  const temPct = r.fases.some((f) => f.semiquant_pct != null);
  const { extras, amostra: _a, data_medicao, ...cond } = p;
  void _a;
  const nomes = (g.originais ?? []).map((o) => o.nome).join(", ") || r.arquivos.map((a) => a.nome).join(", ");
  const ins = await sb.from("analise_drx").insert({
    ...colunasDestino(g), amostra_rotulo: g.amostra_rotulo?.trim() || p.amostra || null, data_ensaio: g.data_ensaio ?? data_medicao, momento: g.momento ?? null,
    metodo: g.metodo ?? (temPct ? "semiquantitativo" : "qualitativo"), responsavel: g.responsavel ?? null, observacoes: g.observacoes ?? null,
    banco_referencia: g.banco_referencia ?? ([...new Set(r.fases.map((f) => f.banco).filter(Boolean))].join(" + ") || null),
    ...cond, arquivo_origem: nomes || null, parametros: Object.keys(extras).length ? extras : null,
  }).select("id").single();
  if (ins.error) throw pt(ins.error, "analise_drx");
  const id = Number((ins.data as { id: number }).id);
  const caminhos: string[] = [];

  try {
    // 3) fases
    if (r.fases.length) {
      const { error } = await sb.from("drx_fases").insert(r.fases.map((f) => ({
        analise_id: id, mineral: f.mineral, pct: f.semiquant_pct, ref_code: f.ref_code, id_ficha: f.ref_code ? fichas.get(f.ref_code) ?? null : null,
        nome_original: f.nome_original, formula: f.formula, score: f.score, fator_escala: f.fator_escala, deslocamento_2theta: f.deslocamento_2theta,
      })));
      if (error) throw pt(error, "drx_fases");
    }
    // 4) picos
    if (r.picos.length) {
      const { error } = await sb.from("drx_picos").insert(r.picos.map((pk, i) => ({ analise_id: id, ordem: i, ...pk })));
      if (error) throw pt(error, "drx_picos");
    }
    // 5) difratograma
    if (r.difratograma) {
      const c = await sb.from("curvas").insert({ ...colunasDestino(g), analise_tabela: "analise_drx", analise_id: id, nome: "Difratograma",
        x_grandeza: "2θ", x_unidade: "°", y_grandeza: "Intensidade", y_unidade: "contagens" }).select("id").single();
      if (c.error) throw pt(c.error, "curvas");
      const cid = Number((c.data as { id: number }).id);
      const { x, y } = r.difratograma;
      for (let i = 0; i < x.length; i += 1000) {
        const { error } = await sb.from("curva_pontos").insert(x.slice(i, i + 1000).map((xx, k) => ({ curva_id: cid, ordem: i + k, x: xx, y: y[i + k] })));
        if (error) throw pt(error, "curva_pontos");
      }
    }
    // 6) arquivos originais (.xrdml, relatório…)
    for (const [k, a] of (g.originais ?? []).entries()) caminhos.push((await enviarArquivo(sb, g, "drx", "analise_drx", id, a, "drx-original", k)).caminho);
  } catch (e) {
    await desfazer(sb, "analise_drx", id, caminhos);
    throw e;
  }
  return { analise_id: id, fichas_novas: fichasNovas, n_pontos: r.difratograma?.x.length ?? 0 };
}

// ---------------------------------------------------------------------------
// MEV
// ---------------------------------------------------------------------------
export interface GravarMev extends Destino {
  resultado: ResultadoMev;
  momento?: "antes" | "depois" | null;
  data_ensaio?: string | null;
  responsavel?: string | null;
  descricao?: string | null;
  observacoes?: string | null;
  /** índices das imagens a gravar (padrão: micrografias e mapas de EDS que o navegador mostra; gráficos de espectro ficam de fora) */
  imagens?: number[];
  /** relatório(s) original(is) (Word/Excel/PDF); as imagens TIFF originais já vão junto de cada imagem */
  original?: ArquivoOriginal | null;
  originais?: ArquivoOriginal[];
}

export async function gravarMev(sb: SupabaseClient, g: GravarMev) {
  const r = g.resultado, c = r.condicoes;
  conferirDestino(g);
  if (r.problemas.some((x) => x.severidade === "ERRO")) throw new Error("O MEV tem erros: corrija antes de gravar");
  const escolhidas = (g.imagens ?? r.imagens.map((_, i) => i).filter((i) => r.imagens[i].exibivel && r.imagens[i].tipo_imagem !== "grafico_eds")).map((i) => ({ i, im: r.imagens[i] })).filter((x) => x.im);
  if (!r.espectros.length && !escolhidas.length) throw new Error("Nada para gravar: nenhum EDS nem micrografia");

  const ins = await sb.from("analise_mev").insert({
    ...colunasDestino(g), amostra_rotulo: g.amostra_rotulo?.trim() || r.amostra || null, data_ensaio: g.data_ensaio ?? c.data ?? null, momento: g.momento ?? null, aumento: c.aumento, detector: c.detector,
    tensao_kv: c.tensao_kv, distancia_trabalho_mm: c.distancia_trabalho_mm, equipamento: c.equipamento, software: c.software,
    descricao: g.descricao ?? null, responsavel: g.responsavel ?? null, observacoes: g.observacoes ?? null,
    arquivo_origem: [g.original, ...(g.originais ?? [])].filter(Boolean).map((o) => o!.nome).join(", ") || null,
  }).select("id").single();
  if (ins.error) throw pt(ins.error, "analise_mev");
  const id = Number((ins.data as { id: number }).id);
  const caminhos: string[] = [];
  try {
    const linhas = r.espectros.flatMap((e) => e.elementos.map((x) => ({
      analise_id: id, ponto: e.rotulo, tipo_ponto: e.tipo, elemento: x.elemento, linha: x.linha,
      pct_massa: x.pct_massa, sigma_pct_massa: x.sigma_pct_massa, pct_atomico: x.pct_atomico,
    })));
    if (linhas.length) {
      const { error } = await sb.from("mev_eds").insert(linhas);
      if (error) throw pt(error, "mev_eds");
    }
    let k = 0;
    for (const [ordem, { im }] of escolhidas.entries()) {
      const a = await enviarArquivo(sb, g, "mev", "analise_mev", id, { nome: im.nome, dados: im.dados, mime: im.mime }, im.tipo_imagem, k++);
      caminhos.push(a.caminho);
      let original: number | null = null;
      if (im.original) {   // TIFF do microscópio: guarda o original; o PNG é o que aparece na tela
        const o = await enviarArquivo(sb, g, "mev", "analise_mev", id, im.original, `${im.tipo_imagem}-original`, k++);
        caminhos.push(o.caminho);
        original = o.id;
      }
      const mi = await sb.from("mev_imagens").insert({ analise_id: id, arquivo_id: a.id, arquivo_original_id: original, tipo: im.tipo_imagem, ordem,
        legenda: im.legenda, aumento: im.aumento, detector: im.detector, tensao_kv: im.tensao_kv, distancia_trabalho_mm: im.distancia_trabalho_mm, escala: im.escala })
        .select("id").single();
      if (mi.error) throw pt(mi.error, "mev_imagens");
      if (im.pontos?.length) await inserirPontos(sb, Number((mi.data as { id: number }).id), im.pontos);
    }
    for (const [j, o] of [g.original, ...(g.originais ?? [])].filter((x): x is ArquivoOriginal => !!x).entries())
      caminhos.push((await enviarArquivo(sb, g, "mev", "analise_mev", id, o, "mev-original", 90 + j)).caminho);
  } catch (e) {
    await desfazer(sb, "analise_mev", id, caminhos);
    throw e;
  }
  return { analise_id: id, n_espectros: r.espectros.length, n_imagens: escolhidas.length };
}

// ---------------------------------------------------------------------------
// Vincular depois: análise sem vínculo -> amostra do banco (mesmo projeto)
// ---------------------------------------------------------------------------
export async function vincularAmostra(sb: SupabaseClient, ensaio: "drx" | "mev", analise_id: number, amostra_id: string) {
  const { error } = await sb.rpc("vincular_analise_amostra", { p_tabela: ensaio === "drx" ? "analise_drx" : "analise_mev", p_id: analise_id, p_amostra: amostra_id });
  if (error) throw pt(error as Erro, "vincular à amostra");
}

// ---------------------------------------------------------------------------
// Pontos de EDS na micrografia (migração 027)
// ---------------------------------------------------------------------------
function conferirPontos(pontos: PontoNaImagem[]) {
  const dentro = (v: number | null | undefined) => v == null || (v >= 0 && v <= 1);
  for (const q of pontos) if (!q.ponto?.trim() || !dentro(q.x) || !dentro(q.y) || !dentro(q.largura) || !dentro(q.altura))
    throw new Error(`Ponto "${q.ponto}" fora da imagem (x e y vão de 0 a 1)`);
  const repetidos = pontos.map((q) => q.ponto).filter((v, i, a) => a.indexOf(v) !== i);
  if (repetidos.length) throw new Error(`Ponto marcado duas vezes na mesma imagem: ${repetidos.join(", ")}`);
}
async function inserirPontos(sb: SupabaseClient, imagem_id: number, pontos: PontoNaImagem[]) {
  conferirPontos(pontos);
  const { error } = await sb.from("mev_pontos_imagem").insert(pontos.map((q) => ({
    imagem_id, ponto: q.ponto, x: q.x, y: q.y, largura: q.largura ?? null, altura: q.altura ?? null })));
  if (error) throw pt(error as Erro, "mev_pontos_imagem");
}

/** Marca (ou remarca) os pontos de uma imagem já gravada: substitui todos os pontos daquela imagem. */
export async function salvarPontos(sb: SupabaseClient, imagem_id: number, pontos: PontoNaImagem[]) {
  conferirPontos(pontos);
  const del = await sb.from("mev_pontos_imagem").delete().eq("imagem_id", imagem_id);
  if (del.error) throw pt(del.error as Erro, "mev_pontos_imagem");
  if (pontos.length) await inserirPontos(sb, imagem_id, pontos);
}
