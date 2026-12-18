// REATIVIDADE › Dissolução estática › Consultar ensaios (só leitura).
// Uma série de dissolução estática (REA-xxxx) usa vários mini-plugs cortados de uma rocha: os testes piloto do t₅₀
// e as 3 réplicas de cada um dos 4 estágios. Aqui dá para abrir o ensaio sem entrar no formulário e ver
// quais mini-plugs foram usados em cada etapa, os resultados (t₅₀, perda de massa, taxa, absorção atômica) e os gráficos.
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Check, ExternalLink, FlaskConical, Pencil, Plus, Search } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { supabase } from '../../lib/supabase'
import { useContexto } from '../../store/useContexto'
import { CartaoEnsaioReatividade } from '../../visualizacao/components/analises/ReatividadeT50DaAmostra'
import type { ReatividadeEnsaio, ReatividadeEnsaioComDetalhes, ReatividadePonto } from '../../visualizacao/tipos/banco'
import { fmtData, mensagemErro } from '../../utils/formatacao'
import { Alert, Card } from '../UI'

interface Sondagem {
  id: string; ensaio_id: string; ordem: number; codigo_mini_plug: string | null; amostra_id: string | null
  massa_inicial_g: number; tempo_contato_min: number; massa_final_g: number; escolhido: boolean | null
  t50_estimado_min: number | null
}
type Ponto = ReatividadePonto & { amostra_id?: string | null }
interface AmostraCod { id: string; codigo: string; projeto_id?: string }

const ROTULO_LIT: Record<string, string> = { calcario: 'Calcário', dolomita: 'Dolomita', outro: 'Outro' }
const REPLICA = ['Original', 'Duplicata', 'Triplicata']

/** número com vírgula, casas fixas */
const n = (v: number | string | null | undefined, casas = 4) => {
  const x = v == null || v === '' ? NaN : Number(v)
  return Number.isFinite(x) ? x.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }) : '—'
}

export const ConsultaEnsaiosEstatica: React.FC = () => {
  const { editor, isAdmin } = useAuth()
  const podeEditar = editor || isAdmin
  const projetoContexto = useContexto((s) => s.projetoId)
  const [params, setParams] = useSearchParams()
  const ensaioNaUrl = params.get('ensaio')

  const [ensaios, setEnsaios] = useState<ReatividadeEnsaio[]>([])
  const [rochas, setRochas] = useState<Map<string, AmostraCod>>(new Map())
  const [sistemas, setSistemas] = useState<Map<string, string>>(new Map())
  const [miniplugsPorEnsaio, setMiniplugsPorEnsaio] = useState<Map<string, string[]>>(new Map())
  const [busca, setBusca] = useState('')
  const [selId, setSelId] = useState<string | null>(ensaioNaUrl)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    setSelId(ensaioNaUrl)
  }, [ensaioNaUrl])

  const escolherEnsaio = (id: string | null) => {
    setSelId(id)
    const prox = new URLSearchParams(params)
    prox.set('aba', 'dissolucao-estatica')
    prox.set('secao', 'consulta')
    if (id) prox.set('ensaio', id)
    else prox.delete('ensaio')
    setParams(prox, { replace: true })
  }

  useEffect(() => {
    let vivo = true
    ;(async () => {
      setCarregando(true)
      try {
        const { data, error } = await supabase.from('reatividade_ensaios').select('*')
          .eq('modalidade', 'estatica').order('codigo', { ascending: false })
        if (error) throw new Error(error.message)
        const lista = (data ?? []) as ReatividadeEnsaio[]
        const idsEns = lista.map((e) => e.id)
        const idsRocha = [...new Set(lista.map((e) => e.amostra_id).filter((x): x is string => !!x))]
        const idsSis = [...new Set(lista.map((e) => e.id_sistema).filter((x): x is string => !!x))]

        const [am, si, sds, pts] = await Promise.all([
          idsRocha.length ? supabase.from('amostras').select('id, codigo, projeto_id').in('id', idsRocha) : Promise.resolve({ data: [] }),
          idsSis.length ? supabase.from('sistemas_acidos').select('id_sistema, nome_sistema').in('id_sistema', idsSis) : Promise.resolve({ data: [] }),
          idsEns.length ? supabase.from('reatividade_sondagem_t50').select('ensaio_id, codigo_mini_plug, amostra_id').in('ensaio_id', idsEns).order('ordem') : Promise.resolve({ data: [] }),
          idsEns.length ? supabase.from('reatividade_pontos').select('ensaio_id, codigo_mini_plug, amostra_id').in('ensaio_id', idsEns).order('estagio_ordem').order('replica') : Promise.resolve({ data: [] }),
        ])

        const sdsRows = (sds.data ?? []) as { ensaio_id: string; codigo_mini_plug: string | null; amostra_id: string | null }[]
        const ptsRows = (pts.data ?? []) as { ensaio_id: string; codigo_mini_plug: string | null; amostra_id: string | null }[]
        const idsMp = [...new Set([...sdsRows, ...ptsRows].map((r) => r.amostra_id).filter((x): x is string => !!x))]
        const amMp = idsMp.length ? await supabase.from('amostras').select('id, codigo').in('id', idsMp) : { data: [] }
        const mpCod = new Map(((amMp.data ?? []) as { id: string; codigo: string }[]).map((a) => [a.id, a.codigo]))

        const porEnsaio = new Map<string, string[]>()
        for (const r of [...sdsRows, ...ptsRows]) {
          const cod = (r.amostra_id && mpCod.get(r.amostra_id)) || r.codigo_mini_plug?.trim()
          if (!cod) continue
          const arr = porEnsaio.get(r.ensaio_id) ?? []
          if (!arr.includes(cod)) arr.push(cod)
          porEnsaio.set(r.ensaio_id, arr)
        }

        if (!vivo) return
        setEnsaios(lista)
        setRochas(new Map(((am.data ?? []) as AmostraCod[]).map((a) => [a.id, a])))
        setSistemas(new Map(((si.data ?? []) as { id_sistema: string; nome_sistema: string }[]).map((s) => [s.id_sistema, s.nome_sistema])))
        setMiniplugsPorEnsaio(porEnsaio)
      } catch (e) {
        if (vivo) setErro(`Não foi possível ler os ensaios: ${mensagemErro(e)}`)
      } finally {
        if (vivo) setCarregando(false)
      }
    })()
    return () => { vivo = false }
  }, [])

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase()
    return ensaios.filter((e) => {
      const rocha = e.amostra_id ? rochas.get(e.amostra_id) : undefined
      if (projetoContexto && rocha?.projeto_id && rocha.projeto_id !== projetoContexto) return false
      if (!q) return true
      const mps = miniplugsPorEnsaio.get(e.id) ?? []
      return [
        e.codigo,
        rocha?.codigo ?? '',
        e.id_sistema ? sistemas.get(e.id_sistema) ?? e.id_sistema : '',
        e.operador ?? '',
        ...mps,
      ].some((t) => (t ?? '').toLowerCase().includes(q))
    })
  }, [ensaios, busca, rochas, sistemas, miniplugsPorEnsaio, projetoContexto])

  const selecionado = ensaios.find((e) => e.id === selId) ?? null

  if (selecionado) {
    const rochaSel = selecionado.amostra_id ? rochas.get(selecionado.amostra_id) ?? { id: selecionado.amostra_id, codigo: '—' } : null
    return (
      <DetalheEnsaio
        ensaio={selecionado}
        rocha={rochaSel}
        sistema={selecionado.id_sistema ? sistemas.get(selecionado.id_sistema) ?? selecionado.id_sistema : null}
        editor={podeEditar}
        aoVoltar={() => escolherEnsaio(null)}
      />
    )
  }

  return (
    <Card
      titulo="Séries e ensaios de dissolução estática"
      icone={<FlaskConical size={18} />}
      subtitulo="Modo somente leitura: clique em um experimento (REA-####) para visualizar todos os mini-plugs utilizados, os resultados calculados e os gráficos"
      acoes={podeEditar ? (
        <Link to="/reatividade?aba=dissolucao-estatica&secao=t50" className="btn btn-primary btn-sm">
          <Plus size={14} /> Novo / editar ensaio t₅₀
        </Link>
      ) : undefined}
    >
      {erro && <Alert tipo="erro" mensagem={erro} />}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex w-full max-w-lg items-center gap-2">
          <Search size={15} className="shrink-0 text-[var(--color-neutral-500)]" />
          <input
            className="input w-full"
            placeholder="Buscar por experimento (REA-0001), rocha (IL027), mini-plug (IL027-3), ácido ou operador"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>
        <span className="text-xs text-[var(--color-neutral-500)]">{filtrados.length} experimento(s)</span>
      </div>

      {carregando ? (
        <p className="m-0 text-[13px] text-[var(--color-neutral-600)]">Carregando…</p>
      ) : filtrados.length === 0 ? (
        <p className="m-0 text-[13px] text-[var(--color-neutral-600)]">
          {ensaios.length ? 'Nenhum ensaio encontrado para essa busca.' : 'Nenhum ensaio de dissolução estática gravado.'}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="table text-[13px]">
            <thead>
              <tr>
                <th>Experimento</th>
                <th>Rocha de origem</th>
                <th>Mini-plugs utilizados</th>
                <th>Sistema ácido</th>
                <th>Litologia</th>
                <th>Data</th>
                <th className="text-right">t₅₀ (min)</th>
                <th className="text-right">Taxa (%/s)</th>
                <th className="text-right">R²</th>
              </tr>
            </thead>
            <tbody>
              {filtrados.map((e) => {
                const rocha = e.amostra_id ? rochas.get(e.amostra_id) : undefined
                const mps = miniplugsPorEnsaio.get(e.id) ?? []
                const resumoMps =
                  mps.length === 0
                    ? '—'
                    : mps.length <= 3
                      ? `${mps.length} (${mps.join(', ')})`
                      : `${mps.length} (${mps[0]}, ${mps[1]} … ${mps[mps.length - 1]})`
                return (
                  <tr key={e.id} className="lcp-row cursor-pointer" onClick={() => escolherEnsaio(e.id)}>
                    <td className="font-heading font-extrabold text-[var(--color-red)] whitespace-nowrap">{e.codigo}</td>
                    <td className="font-semibold text-[var(--color-blue-800)]">{rocha?.codigo ?? '—'}</td>
                    <td className="text-xs text-[var(--color-neutral-700)]" title={mps.join(', ')}>{resumoMps}</td>
                    <td>{e.id_sistema ? sistemas.get(e.id_sistema) ?? e.id_sistema : '—'}</td>
                    <td>{ROTULO_LIT[e.litologia] ?? e.litologia}</td>
                    <td className="whitespace-nowrap">{fmtData(e.data_ensaio)}</td>
                    <td className="text-right font-mono tabular-nums">{n(e.t50_min, 2)}</td>
                    <td className="text-right font-mono tabular-nums">
                      {e.taxa_dissolucao_m == null ? '—' : Number(e.taxa_dissolucao_m).toExponential(3).replace('.', ',')}
                    </td>
                    <td className="text-right font-mono tabular-nums">{n(e.taxa_dissolucao_r2, 4)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

const DetalheEnsaio: React.FC<{
  ensaio: ReatividadeEnsaio; rocha: AmostraCod | null; sistema: string | null; editor: boolean; aoVoltar: () => void
}> = ({ ensaio, rocha, sistema, editor, aoVoltar }) => {
  const [pontos, setPontos] = useState<Ponto[]>([])
  const [sondagens, setSondagens] = useState<Sondagem[]>([])
  const [miniplugs, setMiniplugs] = useState<Map<string, string>>(new Map())
  const [erro, setErro] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(true)

  const carregar = useCallback(async () => {
    setCarregando(true)
    try {
      const [p, s] = await Promise.all([
        supabase.from('reatividade_pontos').select('*').eq('ensaio_id', ensaio.id).order('estagio_ordem').order('replica'),
        supabase.from('reatividade_sondagem_t50').select('*').eq('ensaio_id', ensaio.id).order('ordem'),
      ])
      if (p.error) throw new Error(p.error.message)
      if (s.error) throw new Error(s.error.message)
      const pts = (p.data ?? []) as Ponto[], sds = (s.data ?? []) as Sondagem[]
      const ids = [...new Set([...pts.map((x) => x.amostra_id), ...sds.map((x) => x.amostra_id)].filter((x): x is string => !!x))]
      const am = ids.length ? await supabase.from('amostras').select('id, codigo').in('id', ids) : { data: [] }
      setPontos(pts); setSondagens(sds)
      setMiniplugs(new Map(((am.data ?? []) as AmostraCod[]).map((a) => [a.id, a.codigo])))
    } catch (e) { setErro(`Não foi possível ler os pontos do ensaio: ${mensagemErro(e)}`) } finally { setCarregando(false) }
  }, [ensaio.id])
  useEffect(() => { void carregar() }, [carregar])

  const completo: ReatividadeEnsaioComDetalhes = useMemo(
    () => ({
      ...ensaio,
      pontos,
      sondagens,
      miniplugs_map: Object.fromEntries(miniplugs.entries()),
      sistema_nome: sistema,
      amostra_codigo: rocha?.codigo ?? null,
    }),
    [ensaio, pontos, sondagens, miniplugs, sistema, rocha],
  )

  const listaUnicaMiniplugs = useMemo(() => {
    const vistos = new Map<string, { id?: string | null; codigo: string; etapa: string }>()
    for (const s of sondagens) {
      const cod = (s.amostra_id && miniplugs.get(s.amostra_id)) || s.codigo_mini_plug?.trim()
      if (!cod) continue
      const chave = s.amostra_id ?? cod.toUpperCase()
      if (!vistos.has(chave)) vistos.set(chave, { id: s.amostra_id, codigo: cod, etapa: `Piloto P${s.ordem}` })
    }
    for (const p of pontos) {
      const cod = (p.amostra_id && miniplugs.get(p.amostra_id)) || p.codigo_mini_plug?.trim()
      if (!cod) continue
      const chave = p.amostra_id ?? cod.toUpperCase()
      if (!vistos.has(chave)) vistos.set(chave, { id: p.amostra_id, codigo: cod, etapa: `T${p.estagio_ordem}·R${p.replica}` })
    }
    return [...vistos.values()]
  }, [sondagens, pontos, miniplugs])

  // código do mini-plug com link para a amostra (quando ele foi cadastrado como amostra)
  const MiniPlug: React.FC<{ id?: string | null; codigo: string | null }> = ({ id, codigo }) => {
    const texto = (id && miniplugs.get(id)) || codigo || '—'
    return id
      ? <Link to={`/amostras/${id}`} className="font-semibold text-[var(--color-blue)] hover:underline">{texto}</Link>
      : <span className="text-[var(--color-neutral-700)]" title="Mini-plug sem cadastro de amostra">{texto}</span>
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={aoVoltar}
          className="flex cursor-pointer items-center gap-1.5 text-[13px] font-semibold text-[var(--color-neutral-600)] hover:text-[var(--color-red)]">
          <ArrowLeft size={14} /> Todos os ensaios
        </button>
        <div className="flex flex-wrap gap-2">
          {rocha && (
            <Link to={`/amostras/${rocha.id}?aba=reatividade`} className="btn btn-secondary btn-sm">
              <ExternalLink size={14} /> Ficha da rocha {rocha.codigo}
            </Link>
          )}
          {editor && (
            <Link to={`/reatividade?aba=dissolucao-estatica&secao=t50&ensaio=${ensaio.id}`} className="btn btn-primary btn-sm">
              <Pencil size={14} /> Editar no formulário
            </Link>
          )}
        </div>
      </div>

      {erro && <Alert tipo="erro" mensagem={erro} />}

      <Card titulo={`${ensaio.codigo} · Rocha ${rocha?.codigo ?? 'não informada'}`} icone={<FlaskConical size={18} />}
        subtitulo={[sistema ?? 'Sistema ácido não informado', ROTULO_LIT[ensaio.litologia] ?? ensaio.litologia, fmtData(ensaio.data_ensaio), ensaio.operador].filter(Boolean).join(' · ')}>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 text-[13px] md:grid-cols-5">
            <Info rotulo="Rocha de origem" valor={rocha ? rocha.codigo : '—'} />
            <Info rotulo="Mini-plugs utilizados" valor={carregando ? '…' : String(listaUnicaMiniplugs.length)} />
            <Info rotulo="Temperatura" valor={ensaio.temperatura_c == null ? '—' : `${n(ensaio.temperatura_c, 1)} °C`} />
            <Info rotulo="[H⁺] inicial" valor={ensaio.h_inicial_mol_l == null ? '—' : `${n(ensaio.h_inicial_mol_l, 2)} mol/L`} />
            <Info rotulo="Volume de solução" valor={ensaio.volume_solucao_ml == null ? '—' : `${n(ensaio.volume_solucao_ml, 1)} mL`} />
          </div>

          {listaUnicaMiniplugs.length > 0 && (
            <div className="border-t border-[var(--color-neutral-200,#e5e7eb)] pt-3">
              <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-[var(--color-neutral-600)]">
                Todos os mini-plugs deste experimento (clique para abrir a amostra individual):
              </div>
              <div className="flex flex-wrap gap-1.5">
                {listaUnicaMiniplugs.map((mp) =>
                  mp.id ? (
                    <Link
                      key={`${mp.id}-${mp.codigo}`}
                      to={`/amostras/${mp.id}`}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--color-blue-200)] bg-[var(--color-blue-50)] px-2.5 py-1 text-xs font-semibold text-[var(--color-blue-800)] hover:border-[var(--color-blue)]"
                    >
                      <span>{mp.codigo}</span>
                      <span className="text-[10px] font-normal text-[var(--color-neutral-500)]">({mp.etapa})</span>
                    </Link>
                  ) : (
                    <span
                      key={mp.codigo}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--color-neutral-300)] bg-white px-2.5 py-1 text-xs font-medium text-[var(--color-neutral-700)]"
                    >
                      <span>{mp.codigo}</span>
                      <span className="text-[10px] text-[var(--color-neutral-500)]">({mp.etapa})</span>
                    </span>
                  ),
                )}
              </div>
            </div>
          )}
        </div>
      </Card>

      <Card titulo="1. Testes piloto do t₅₀ (Sondagem)" subtitulo="Mini-plugs da sondagem preliminar; o marcado definiu o t₅₀ e os tempos dos 4 estágios">
        {sondagens.length === 0 ? (
          <p className="m-0 text-[13px] text-[var(--color-neutral-600)]">{carregando ? 'Carregando…' : 'Nenhum teste piloto gravado.'}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="table text-[13px]">
              <thead>
                <tr>
                  <th>Teste</th><th>Mini-plug</th><th className="text-right">m₀ (g)</th><th className="text-right">Tempo (min)</th>
                  <th className="text-right">m_f (g)</th><th className="text-right">Perda (%)</th><th className="text-right">t₅₀ estimado (min)</th><th>Definidor</th>
                </tr>
              </thead>
              <tbody>
                {sondagens.map((s) => (
                  <tr key={s.id} className={s.escolhido ? 'bg-[var(--color-orange-50,#fff4ee)] font-semibold' : ''}>
                    <td>P{s.ordem}</td>
                    <td><MiniPlug id={s.amostra_id} codigo={s.codigo_mini_plug} /></td>
                    <td className="text-right font-mono">{n(s.massa_inicial_g)}</td>
                    <td className="text-right font-mono">{n(s.tempo_contato_min, 1)}</td>
                    <td className="text-right font-mono">{n(s.massa_final_g)}</td>
                    <td className="text-right font-mono">{Number(s.massa_inicial_g) > 0 ? n((1 - Number(s.massa_final_g) / Number(s.massa_inicial_g)) * 100, 2) : '—'}</td>
                    <td className="text-right font-mono">{n(s.t50_estimado_min, 2)}</td>
                    <td>{s.escolhido ? <span className="inline-flex items-center gap-1 text-xs font-bold text-[var(--color-orange-700)]"><Check size={14} /> Escolhido</span> : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card titulo="2. Dissolução por estágio (Triplicata)" subtitulo="Um mini-plug por réplica: 25 %, 50 %, 75 % e 100 % do t₅₀ (e 125 % e 150 % quando usados) × 3 réplicas">
        {pontos.length === 0 ? (
          <p className="m-0 text-[13px] text-[var(--color-neutral-600)]">{carregando ? 'Carregando…' : 'Nenhum ponto gravado.'}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="table text-[13px]">
              <thead>
                <tr>
                  <th>Estágio</th><th>Réplica</th><th>Mini-plug</th><th className="text-right">Tempo (s)</th>
                  <th className="text-right">m₀ (g)</th><th className="text-right">m_f (g)</th><th className="text-right">Perda (%)</th>
                  <th className="text-right">Abs. Ca</th><th className="text-right">Abs. Mg</th>
                </tr>
              </thead>
              <tbody>
                {pontos.map((p) => {
                  const perda = p.perda_massa_pct ?? (Number(p.massa_inicial_g) > 0 ? (1 - Number(p.massa_final_g) / Number(p.massa_inicial_g)) * 100 : null)
                  return (
                    <tr key={p.id} className={p.replica === 1 ? 'border-t-2 border-[var(--color-neutral-300)]' : ''}>
                      <td className="font-semibold text-[var(--color-blue-800)]">
                        {p.replica === 1 ? `T${p.estagio_ordem} (${Math.round(Number(p.fracao_t50) * 100)} %·t₅₀)` : ''}
                      </td>
                      <td>{REPLICA[p.replica - 1] ?? p.replica}</td>
                      <td><MiniPlug id={p.amostra_id} codigo={p.codigo_mini_plug} /></td>
                      <td className="text-right font-mono">{Math.round(Number(p.tempo_contato_s))}</td>
                      <td className="text-right font-mono">{n(p.massa_inicial_g)}</td>
                      <td className="text-right font-mono">{n(p.massa_final_g)}</td>
                      <td className="text-right font-mono font-semibold">{n(perda, 2)}</td>
                      <td className="text-right font-mono">{n(p.abs_ca, 4)}</td>
                      <td className="text-right font-mono">{n(p.abs_mg, 4)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {!carregando && <CartaoEnsaioReatividade key={ensaio.id} ensaio={completo} ocultarMiniplugsDetalhados />}
    </div>
  )
}

const Info: React.FC<{ rotulo: string; valor: string }> = ({ rotulo, valor }) => (
  <div>
    <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-neutral-600)]">{rotulo}</div>
    <div className="mt-1 font-semibold text-[var(--color-blue-800)]">{valor}</div>
  </div>
)
