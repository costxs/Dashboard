// =============================================================================
// Exclusão, busca de amostras e catálogo de fichas (migração 032). Gravação: gravarDrxMev.ts; leitura: visualizacao/servicos/drxmev.ts.
// =============================================================================
import { BUCKET_ARQUIVOS, supabase, tratarErro } from '../lib/supabase'
import { salvarPontos } from './gravarDrxMev'
import type { PontoNaImagem } from './eds'

/** grava (substitui) as posições dos pontos de EDS de uma micrografia já gravada (migração 034) */
export const salvarPontosImagem = (imagemId: number, pontos: PontoNaImagem[]) => salvarPontos(supabase, imagemId, pontos)

export interface PicoReferencia { d?: number | null; dois_theta?: number | null; i_rel?: number | null; hkl?: string | null }
export interface FichaLinha {
  id: number; ref_code: string; banco: string | null; mineral: string; nome_original: string | null; formula: string | null
  sistema_cristalino: string | null; grupo_espacial: string | null
  a_angstrom: number | null; b_angstrom: number | null; c_angstrom: number | null
  alfa_graus: number | null; beta_graus: number | null; gama_graus: number | null
  rir: number | null; picos_referencia: PicoReferencia[] | null; fonte: string | null; observacoes: string | null
}
function ler<T>(r: { data: unknown; error: unknown }, onde: string): T[] {
  if (r.error) throw new Error(`${onde}: ${tratarErro(r.error)}`)
  return (r.data ?? []) as T[]
}

// ---------------- Exclusão ----------------
/** Apaga a análise, as curvas e os arquivos dela (Storage + tabela arquivos). Fases, picos, EDS e imagens vão em cascata. */
export async function excluirAnalise(tabela: 'analise_drx' | 'analise_mev', id: number): Promise<void> {
  const arquivos = ler<{ caminho: string }>(await supabase.from('arquivos').select('caminho').eq('analise_tabela', tabela).eq('analise_id', id), 'arquivos')
  if (arquivos.length) {
    const { error } = await supabase.storage.from(BUCKET_ARQUIVOS).remove(arquivos.map((a) => a.caminho))
    if (error) throw new Error(`arquivos no Storage: ${tratarErro(error)}`)
  }
  for (const [t, q] of [
    ['arquivos', supabase.from('arquivos').delete().eq('analise_tabela', tabela).eq('analise_id', id)],
    ['curvas', supabase.from('curvas').delete().eq('analise_tabela', tabela).eq('analise_id', id)],
    [tabela, supabase.from(tabela).delete().eq('id', id)],
  ] as const) {
    const { error } = await q
    if (error) throw new Error(`${t}: ${tratarErro(error)}`)
  }
}

// ---------------- Amostras (para o seletor de grupos do MEV e o lote) ----------------
export interface AmostraCurta { id: string; codigo: string; litologia: string | null; projeto: string | null; projeto_id?: string | null }
/** Amostras pelo código. "AB-012", "ab 012" e "AB012" acham a mesma (compara também sem hífen/espaço). */
export async function buscarAmostras(termo: string, limite = 20, projetoId?: string | null): Promise<AmostraCurta[]> {
  const t = termo.trim().replace(/[%_]/g, '')
  if (!t) return []
  // "AB012" -> procura "AB%012" (acha "AB-012" e "AB 012"); "AB-012" -> também "AB012"
  const solto = t.replace(/[-\s]+/g, '').replace(/^([A-Za-z]+)(\d)/, '$1%$2')
  let q = supabase.from('v_amostras').select('id, codigo, litologia, projeto, projeto_id')
    .or(`codigo.ilike.%${t}%,codigo.ilike.%${solto}%`)
  if (projetoId) q = q.eq('projeto_id', projetoId)
  return ler<AmostraCurta>(await q.order('codigo').limit(limite), 'v_amostras')
}

// ---------------- Destino da análise: amostra do banco OU fora do banco (nome + projeto) — migração 033 ----------------
export type Alvo =
  | { tipo: 'amostra'; amostra: AmostraCurta }
  | { tipo: 'fora'; rotulo: string; projeto_id: string; projeto: string | null }
export const nomeDoAlvo = (a: Alvo) => (a.tipo === 'amostra' ? a.amostra.codigo : a.rotulo)
export const chaveDoAlvo = (a: Alvo) => (a.tipo === 'amostra' ? `a:${a.amostra.id}` : `p:${a.projeto_id}:${a.rotulo.trim().toUpperCase()}`)
/** Parâmetros de gravarDrx/gravarMev para o destino escolhido. */
export const destinoDoAlvo = (a: Alvo) => (a.tipo === 'amostra'
  ? { amostra_id: a.amostra.id }
  : { projeto_id: a.projeto_id, amostra_rotulo: a.rotulo.trim() })

export interface ProjetoCurto { id: string; codigo: string | null; nome: string | null }
/** Projetos ativos da empresa (para gravar análise fora do banco). Quem não for editor do projeto é barrado pelo banco. */
export async function projetosDaEmpresa(empresaId: string | null): Promise<ProjetoCurto[]> {
  let q = supabase.from('projetos').select('id, codigo, nome').eq('ativo', true).order('codigo')
  if (empresaId) q = q.eq('empresa_id', empresaId)
  return ler<ProjetoCurto>(await q, 'projetos')
}
/** Código sem hífen e em maiúsculas: é assim que codigoNoNome devolve ("PDZ-3" no banco = "PDZ3" no nome do arquivo). */
export const chaveCodigo = (c: string) => c.toUpperCase().replace(/[-\s]/g, '')

/** Amostras por código, comparando sem hífen. Mapa: chaveCodigo -> amostra. */
export async function amostrasPorCodigos(codigos: string[]): Promise<Map<string, AmostraCurta>> {
  // o código lido não tem hífen: procura as duas grafias (IL675 e IL-675)
  const variantes = [...new Set(codigos.flatMap((c) => {
    const k = chaveCodigo(c), m = /^([A-Z]+)(\d.*)$/.exec(k)
    return m ? [k, `${m[1]}-${m[2]}`] : [k]
  }))]
  const mapa = new Map<string, AmostraCurta>()
  for (let i = 0; i < variantes.length; i += 100) {
    const r = ler<AmostraCurta>(await supabase.from('v_amostras').select('id, codigo, litologia, projeto').in('codigo', variantes.slice(i, i + 100)), 'v_amostras')
    r.forEach((a) => mapa.set(chaveCodigo(a.codigo), a))
  }
  return mapa
}

// ---------------- Fichas cristalográficas ----------------
export async function listarFichas(): Promise<(FichaLinha & { n_analises: number })[]> {
  const fichas = ler<FichaLinha>(await supabase.from('fichas_cristalograficas').select('*').order('mineral').order('ref_code'), 'fichas_cristalograficas')
  const usos = ler<{ id_ficha: number | null; analise_id: number }>(await supabase.from('drx_fases').select('id_ficha, analise_id').not('id_ficha', 'is', null), 'drx_fases')
  const n = new Map<number, Set<number>>()
  usos.forEach((u) => { if (u.id_ficha != null) (n.get(u.id_ficha) ?? n.set(u.id_ficha, new Set()).get(u.id_ficha)!).add(u.analise_id) })
  return fichas.map((f) => ({ ...f, n_analises: n.get(f.id)?.size ?? 0 }))
}

export async function salvarFicha(id: number, campos: Partial<Omit<FichaLinha, 'id' | 'ref_code'>>): Promise<void> {
  const { error } = await supabase.from('fichas_cristalograficas').update(campos).eq('id', id)
  if (error) throw new Error(`fichas_cristalograficas: ${tratarErro(error)}`)
}

/** Lê "d | 2θ | I rel. | hkl" colado do Excel (tab ou ;; sem eles, espaços). Linhas de cabeçalho são ignoradas. */
export function lerPicosColados(texto: string): PicoReferencia[] {
  const n = (s: string | undefined) => {
    if (s == null || !s.trim()) return null
    const v = Number(s.trim().replace(',', '.'))
    return Number.isFinite(v) ? v : null
  }
  return texto.split(/\r?\n/).map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim()).map((l) => {
    // com tab ou ;, o hkl pode ter espaços ("1 0 4"); só com espaços, o que passa da 3ª coluna é o hkl
    const c = /[\t;]/.test(l) ? l.split(/\t|;/) : l.trim().split(/\s+/)
    const hkl = (/[\t;]/.test(l) ? c[3] : c.slice(3).join(' '))?.trim() || null
    return { d: n(c[0]), dois_theta: n(c[1]), i_rel: n(c[2]), hkl }
  }).filter((p) => p.d != null || p.dois_theta != null)
}

// ---------------- Consulta geral (painel DRX / MEV) ----------------
export interface LinhaDrxGeral {
  id: number; amostra_id: string | null; codigo: string; projeto_id: string | null; vinculada: boolean; data_ensaio: string | null; momento: string | null; metodo: string | null
  fases: { mineral: string; pct: number | null }[]
}
export interface LinhaMevGeral {
  id: number; amostra_id: string | null; codigo: string; projeto_id: string | null; vinculada: boolean; data_ensaio: string | null; momento: string | null; aumento: string | null
  n_pontos: number; n_imagens: number; arquivo_origem: string | null
}
type ComAmostra = { amostra_id: string | null; amostra_rotulo: string | null; projeto_id: string | null; amostras: { codigo: string } | { codigo: string }[] | null }
/** Código da amostra do banco; sem vínculo, o nome como veio no relatório (migração 033). */
const codigoDe = (x: ComAmostra) => (Array.isArray(x.amostras) ? x.amostras[0]?.codigo : x.amostras?.codigo) ?? x.amostra_rotulo ?? '—'
const vinculo = (x: ComAmostra) => ({ amostra_id: x.amostra_id, codigo: codigoDe(x), projeto_id: x.projeto_id, vinculada: !!x.amostra_id })

/** Todas as análises de DRX que a pessoa pode ver (a RLS filtra por projeto), mais recentes primeiro. */
export async function listarDrxGeral(): Promise<LinhaDrxGeral[]> {
  const r = ler<{ id: number; data_ensaio: string | null; momento: string | null; metodo: string | null
    drx_fases: { mineral: string; pct: number | null }[] } & ComAmostra>(await supabase.from('analise_drx')
    .select('id, amostra_id, amostra_rotulo, projeto_id, data_ensaio, momento, metodo, amostras(codigo), drx_fases(mineral, pct)')
    .order('data_ensaio', { ascending: false, nullsFirst: false }).order('id', { ascending: false }).limit(1000), 'analise_drx')
  return r.map((a) => ({
    id: a.id, ...vinculo(a), data_ensaio: a.data_ensaio, momento: a.momento, metodo: a.metodo,
    fases: (a.drx_fases ?? []).map((f) => ({ mineral: f.mineral, pct: f.pct == null ? null : Number(f.pct) })).sort((x, y) => (y.pct ?? -1) - (x.pct ?? -1)),
  }))
}

export async function listarMevGeral(): Promise<LinhaMevGeral[]> {
  const r = ler<{ id: number; data_ensaio: string | null; momento: string | null; aumento: string | null; arquivo_origem: string | null
    mev_eds: { ponto: string }[]; mev_imagens: { id: number }[] } & ComAmostra>(await supabase.from('analise_mev')
    .select('id, amostra_id, amostra_rotulo, projeto_id, data_ensaio, momento, aumento, arquivo_origem, amostras(codigo), mev_eds(ponto), mev_imagens(id)')
    .order('data_ensaio', { ascending: false, nullsFirst: false }).order('id', { ascending: false }).limit(1000), 'analise_mev')
  return r.map((a) => ({
    id: a.id, ...vinculo(a), data_ensaio: a.data_ensaio, momento: a.momento, aumento: a.aumento,
    arquivo_origem: a.arquivo_origem, n_pontos: new Set((a.mev_eds ?? []).map((e) => e.ponto)).size, n_imagens: (a.mev_imagens ?? []).length,
  }))
}

// ---------------- Criar / importar fichas ----------------
type CamposFicha = Omit<FichaLinha, 'id' | 'picos_referencia'> & { picos_referencia?: PicoReferencia[] | null }

/** Fichas que já existem, por código. */
export async function fichasExistentes(codigos: string[]): Promise<Map<string, FichaLinha>> {
  const m = new Map<string, FichaLinha>()
  for (let i = 0; i < codigos.length; i += 100) {
    ler<FichaLinha>(await supabase.from('fichas_cristalograficas').select('*').in('ref_code', codigos.slice(i, i + 100)), 'fichas_cristalograficas')
      .forEach((f) => m.set(f.ref_code, f))
  }
  return m
}

export async function criarFicha(campos: CamposFicha): Promise<void> {
  const { error } = await supabase.from('fichas_cristalograficas').insert(campos)
  if (error) throw new Error(error.code === '23505' ? `Já existe uma ficha com o código ${campos.ref_code}` : `fichas_cristalograficas: ${tratarErro(error)}`)
}

/** Grava as fichas importadas: cria as novas; nas que existem, só preenche os campos vazios (o que alguém editou à mão fica). */
export async function gravarFichasImportadas(fichas: CamposFicha[], aoAvancar?: (feitas: number) => void): Promise<{ novas: number; completadas: number; iguais: number }> {
  const existentes = await fichasExistentes(fichas.map((f) => f.ref_code))
  const novas = fichas.filter((f) => !existentes.has(f.ref_code))
  for (let i = 0; i < novas.length; i += 200) {
    const { error } = await supabase.from('fichas_cristalograficas').insert(novas.slice(i, i + 200))
    if (error) throw new Error(`fichas_cristalograficas: ${tratarErro(error)}`)
    aoAvancar?.(Math.min(i + 200, novas.length))
  }
  let completadas = 0, iguais = 0
  for (const f of fichas.filter((x) => existentes.has(x.ref_code))) {
    const atual = existentes.get(f.ref_code)! as unknown as Record<string, unknown>
    const vazios = Object.fromEntries(Object.entries(f).filter(([k, v]) => v != null && v !== '' && k !== 'ref_code' && (atual[k] == null || atual[k] === '')))
    if (!Object.keys(vazios).length) { iguais++; continue }
    await salvarFicha(Number(atual.id), vazios)
    completadas++
  }
  return { novas: novas.length, completadas, iguais }
}
