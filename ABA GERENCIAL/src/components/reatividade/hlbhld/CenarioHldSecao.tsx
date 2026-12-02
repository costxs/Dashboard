// REATIVIDADE › HLB / HLD › HLD (cenário).
// HLD = f(S) − k·EACN − α·(T − 25) + Cc (Salager / Abbott). O sinal dá o Winsor: < 0 → I (O/A), = 0 → III (ótimo),
// > 0 → II (A/O). Mostra a decomposição dos termos, os ótimos (salinidade, EACN, temperatura) e uma varredura
// HLD × variável com o cruzamento do zero. Grava em hld_cenarios (salvarCenarioHld, upsert por projeto + nome).
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { FolderOpen, Save, Trash2 } from 'lucide-react'
import {
  CartesianGrid, Line, LineChart, ReferenceArea, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { supabase } from '../../../lib/supabase'
import {
  alphaPadrao, eacnOtimo, hld, salinidadeOtima, salinidadeTensoativoIonico, temperaturaOtima, validarHld, varreduraHld,
  type ParametrosHld, type PontoVarredura, type TipoTensoativo, type VariavelVarredura, type Winsor,
} from '../../../hlbhld/calculoHlbHld'
import { salvarCenarioHld } from '../../../hlbhld/gravarHlbHld'
import type { Projeto } from '../../../tipos/banco'
import { mensagemErro } from '../../../utils/formatacao'
import { Alert, Button, Card, Input, Select, Textarea } from '../../UI'
import { CartaoNumero, ListaAvisos } from '../rda/comum'
import { lerNumero, paraCampo } from '../rda/numeros'
import { COR_WINSOR, fixo, ROTULO_TIPO, SeloWinsor, type TensoativoLinha } from './comum'

interface CenarioLinha {
  id: number; projeto_id: string; nome: string; id_tensoativo: number | null; tipo: TipoTensoativo
  cc: number | null; k: number | null; alpha: number | null; eacn: number | null; oleo: string | null
  salinidade_g_100ml: number | null; salinidade_tensoativo_g_100ml: number | null; temperatura_c: number | null
  b_etoxilado: number | null; hld: number | null; winsor: Winsor | null; salinidade_otima: number | null
  variavel_varredura: VariavelVarredura | null; varredura: { pontos: PontoVarredura[]; cruzamento: number | null } | null
  observacoes: string | null
}

const VARIAVEIS: [VariavelVarredura, string, string][] = [
  ['salinidade_g_100ml', 'Salinidade', 'g/100 mL'],
  ['temperatura_c', 'Temperatura', '°C'],
  ['eacn', 'EACN do óleo', ''],
  ['cc', 'Cc do tensoativo', ''],
]
const FAIXA_PADRAO: Record<VariavelVarredura, [number, number]> = {
  salinidade_g_100ml: [0.1, 10], temperatura_c: [10, 90], eacn: [0, 20], cc: [-3, 3],
}

const VAZIO = {
  nome: '', idTensoativo: '', oleo: '', tipo: 'nao_ionico' as TipoTensoativo, cc: '', k: '0,16', alpha: '',
  eacn: '', sal: '', salTens: '', molTens: '', temp: '25', b: '0,13', observacoes: '',
  variavel: 'salinidade_g_100ml' as VariavelVarredura, de: '0,1', ate: '10', passos: '50',
}

export const CenarioHldSecao: React.FC<{
  tensoativos: TensoativoLinha[]; projetos: Projeto[]; projetoId: string; aoMudarProjeto: (id: string) => void; editor: boolean
}> = ({ tensoativos, projetos, projetoId, aoMudarProjeto, editor }) => {
  const [f, setF] = useState(VAZIO)
  const [lista, setLista] = useState<CenarioLinha[]>([])
  const [ocupado, setOcupado] = useState(false)
  const [msg, setMsg] = useState<{ tipo: 'erro' | 'sucesso' | 'info'; texto: string } | null>(null)
  const set = (k: keyof typeof VAZIO) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((x) => ({ ...x, [k]: e.target.value }))

  const carregar = useCallback(async () => {
    if (!projetoId) { setLista([]); return }
    const { data, error } = await supabase.from('hld_cenarios').select('*').eq('projeto_id', projetoId).order('nome')
    if (error) setMsg({ tipo: 'erro', texto: `Não foi possível ler os cenários: ${error.message}` })
    setLista((data ?? []) as CenarioLinha[])
  }, [projetoId])
  useEffect(() => { void carregar() }, [carregar])

  function escolherTensoativo(id: string) {
    const t = tensoativos.find((x) => String(x.id) === id)
    setF((x) => ({
      ...x, idTensoativo: id,
      ...(t ? { tipo: t.tipo, cc: paraCampo(t.cc == null ? null : Number(t.cc)), k: paraCampo(t.k_eacn == null ? 0.16 : Number(t.k_eacn)), alpha: '' } : {}),
    }))
  }

  function mudarVariavel(v: VariavelVarredura) {
    const [de, ate] = FAIXA_PADRAO[v]
    setF((x) => ({ ...x, variavel: v, de: paraCampo(de), ate: paraCampo(ate) }))
  }

  // parâmetros lidos dos campos; null enquanto falta algo obrigatório
  const parametros = useMemo((): ParametrosHld | null => {
    const cc = lerNumero(f.cc), eacn = lerNumero(f.eacn), S = lerNumero(f.sal), T = lerNumero(f.temp)
    if (cc == null || eacn == null || S == null || T == null) return null
    return {
      tipo: f.tipo, cc, eacn, salinidade_g_100ml: S, temperatura_c: T,
      k: lerNumero(f.k) ?? undefined,
      alpha: lerNumero(f.alpha) ?? undefined,
      salinidade_tensoativo_g_100ml: f.tipo === 'ionico' ? lerNumero(f.salTens) ?? undefined : undefined,
      b_etoxilado: f.tipo === 'nao_ionico' ? lerNumero(f.b) ?? undefined : undefined,
    }
  }, [f])

  const avisos = useMemo(() => (parametros ? validarHld(parametros) : []), [parametros])
  const temErro = avisos.some((a) => a.severidade === 'ERRO')
  const resultado = useMemo(() => (parametros && !temErro ? hld(parametros) : null), [parametros, temErro])
  const otimos = useMemo(() => (parametros && !temErro
    ? { sal: salinidadeOtima(parametros), eacn: eacnOtimo(parametros), temp: temperaturaOtima(parametros) }
    : null), [parametros, temErro])

  const faixa = useMemo(() => {
    const de = lerNumero(f.de), ate = lerNumero(f.ate), passos = lerNumero(f.passos)
    if (de == null || ate == null || de === ate || passos == null || passos < 2 || passos > 1000) return null
    return { de, ate, passos: Math.round(passos) }
  }, [f.de, f.ate, f.passos])

  const varredura = useMemo(() => {
    if (!parametros || temErro || !faixa) return null
    // a salinidade começa em 0,1 por padrão: no iônico, S = 0 daria ln(0)
    return varreduraHld(parametros, f.variavel, faixa.de, faixa.ate, faixa.passos)
  }, [parametros, temErro, faixa, f.variavel])

  function calcularSalTens() {
    const m = lerNumero(f.molTens)
    if (m == null || m < 0) { setMsg({ tipo: 'erro', texto: 'Informe a molaridade do tensoativo (mol/L).' }); return }
    setF((x) => ({ ...x, salTens: paraCampo(Number(salinidadeTensoativoIonico(m).toFixed(4))) }))
  }

  function abrir(c: CenarioLinha) {
    const v = c.variavel_varredura ?? 'salinidade_g_100ml'
    const xs = c.varredura?.pontos.map((p) => p.x) ?? []
    setF({
      nome: c.nome, idTensoativo: c.id_tensoativo != null ? String(c.id_tensoativo) : '', oleo: c.oleo ?? '', tipo: c.tipo,
      cc: paraCampo(c.cc), k: paraCampo(c.k), alpha: c.alpha != null && c.alpha !== alphaPadrao(c.tipo) ? paraCampo(c.alpha) : '',
      eacn: paraCampo(c.eacn), sal: paraCampo(c.salinidade_g_100ml), salTens: paraCampo(c.salinidade_tensoativo_g_100ml), molTens: '',
      temp: paraCampo(c.temperatura_c), b: paraCampo(c.b_etoxilado ?? 0.13), observacoes: c.observacoes ?? '',
      variavel: v,
      de: paraCampo(xs.length ? xs[0] : FAIXA_PADRAO[v][0]),
      ate: paraCampo(xs.length ? xs[xs.length - 1] : FAIXA_PADRAO[v][1]),
      passos: String(xs.length ? xs.length - 1 : 50),
    })
    setMsg(null)
  }

  async function gravar() {
    if (!projetoId) { setMsg({ tipo: 'erro', texto: 'Escolha o projeto.' }); return }
    if (!f.nome.trim()) { setMsg({ tipo: 'erro', texto: 'Dê um nome ao cenário.' }); return }
    if (!parametros || temErro) { setMsg({ tipo: 'erro', texto: 'Preencha Cc, EACN, salinidade e temperatura (e corrija os erros).' }); return }
    setOcupado(true); setMsg(null)
    try {
      const r = await salvarCenarioHld(supabase, {
        projeto_id: projetoId, nome: f.nome.trim(), id_tensoativo: f.idTensoativo ? Number(f.idTensoativo) : null,
        oleo: f.oleo.trim() || null, parametros, observacoes: f.observacoes.trim() || null,
        varredura: faixa ? { variavel: f.variavel, ...faixa } : null,
      })
      setMsg({ tipo: 'sucesso', texto: `Cenário ${f.nome.trim()} gravado (HLD = ${fixo(r.resultado.hld, 2)}, Winsor ${r.resultado.winsor}).` })
      await carregar()
    } catch (e) { setMsg({ tipo: 'erro', texto: mensagemErro(e) }) } finally { setOcupado(false) }
  }

  async function apagar(c: CenarioLinha) {
    if (!window.confirm(`Apagar o cenário ${c.nome}?`)) return
    const { error } = await supabase.from('hld_cenarios').delete().eq('id', c.id)
    if (error) setMsg({ tipo: 'erro', texto: error.code === '42501' ? 'Sem permissão (é preciso ser editor do projeto).' : error.message })
    else await carregar()
  }

  const [, rotuloVar, unidadeVar] = VARIAVEIS.find(([k]) => k === f.variavel)!
  const nomeTensoativo = (id: number | null) => (id == null ? '—' : tensoativos.find((t) => t.id === id)?.nome ?? '—')
  const alphaEfetivo = resultado?.alpha ?? alphaPadrao(f.tipo)

  return (
    <div className="space-y-6">
      {msg && <Alert tipo={msg.tipo} mensagem={msg.texto} onClose={() => setMsg(null)} />}

      <Card titulo="Cenário HLD" subtitulo="HLD = f(S) − k·EACN − α·(T − 25) + Cc"
        acoes={<Button variant="secondary" size="sm" onClick={() => { setF(VAZIO); setMsg(null) }}>Novo cenário</Button>}>
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <Select label="Projeto" value={projetoId} onChange={(e) => aoMudarProjeto(e.target.value)} obrigatorio>
              <option value="">— escolha —</option>
              {projetos.map((p) => <option key={p.id} value={p.id}>{p.codigo} · {p.nome}</option>)}
            </Select>
            <Input label="Nome do cenário" value={f.nome} onChange={set('nome')} obrigatorio placeholder="T80 · castanha · 25 °C" />
            <Select label="Tensoativo" value={f.idTensoativo} onChange={(e) => escolherTensoativo(e.target.value)}>
              <option value="">— entrada manual —</option>
              {tensoativos.map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}
            </Select>
            <Input label="Óleo" value={f.oleo} onChange={set('oleo')} placeholder="óleo de castanha" />
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <Select label="Tipo" value={f.tipo} onChange={set('tipo')}>
              {(Object.keys(ROTULO_TIPO) as TipoTensoativo[]).map((k) => <option key={k} value={k}>{ROTULO_TIPO[k]}</option>)}
            </Select>
            <Input label="Cc" value={f.cc} onChange={set('cc')} obrigatorio placeholder="−0,5" />
            <Input label="k (EACN)" value={f.k} onChange={set('k')} placeholder="0,16" />
            <Input label="α (temperatura)" value={f.alpha} onChange={set('alpha')} placeholder={`padrão ${fixo(alphaPadrao(f.tipo), 2)}`} />
            <Input label="EACN do óleo" value={f.eacn} onChange={set('eacn')} obrigatorio placeholder="8" />
            <Input label="Salinidade S" unidade="g/100 mL" value={f.sal} onChange={set('sal')} obrigatorio placeholder="1" />
            <Input label="Temperatura" unidade="°C" value={f.temp} onChange={set('temp')} obrigatorio />
            {f.tipo === 'nao_ionico' && <Input label="b (etoxilado)" value={f.b} onChange={set('b')} placeholder="0,13" />}
          </div>

          {f.tipo === 'ionico' && (
            <div className="grid grid-cols-1 items-end gap-4 md:grid-cols-4">
              <Input label="Salinidade do tensoativo (opcional)" unidade="g/100 mL" value={f.salTens} onChange={set('salTens')} placeholder="em branco = 0" />
              <Input label="ou molaridade do tensoativo" unidade="mol/L" value={f.molTens} onChange={set('molTens')} />
              <Button variant="outline" onClick={calcularSalTens}>Calcular (≈30 % do equivalente em NaCl)</Button>
            </div>
          )}

          <ListaAvisos avisos={avisos} />

          {resultado ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-4 rounded-[10px] border border-[var(--color-neutral-300)] bg-white px-5 py-4">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-neutral-600)]">HLD</div>
                  <div className="font-mono text-[28px] font-bold" style={{ color: COR_WINSOR[resultado.winsor] }}>{fixo(resultado.hld, 2)}</div>
                </div>
                <SeloWinsor winsor={resultado.winsor} grande />
                <p className="m-0 text-[13px] text-[var(--color-neutral-700)]">{resultado.descricao}</p>
              </div>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <CartaoNumero rotulo="f(S)" valor={fixo(resultado.termos.fS, 2)}
                  detalhe={f.tipo === 'ionico' ? 'ln(S + S tensoativo)' : f.tipo === 'nao_ionico' ? 'b · S' : 'não depende do sal'} />
                <CartaoNumero rotulo="−k·EACN" valor={fixo(-resultado.termos.kEacn, 2)} detalhe={`k = ${fixo(resultado.k, 2)}`} />
                <CartaoNumero rotulo="−α·(T − 25)" valor={fixo(-resultado.termos.temperatura, 2)} detalhe={`α = ${fixo(alphaEfetivo, 2)}`} />
                <CartaoNumero rotulo="Cc" valor={fixo(resultado.termos.cc, 2)} />
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <CartaoNumero rotulo="Salinidade ótima" valor={otimos?.sal == null ? '—' : `${fixo(otimos.sal, 2)} g/100 mL`}
                  detalhe={f.tipo === 'outro' ? 'este tipo não depende do sal' : 'S que zera o HLD'} destaque={otimos?.sal != null} />
                <CartaoNumero rotulo="EACN ótimo" valor={fixo(otimos?.eacn, 2)} detalhe="óleo que zera o HLD" />
                <CartaoNumero rotulo="Temperatura ótima" valor={otimos?.temp == null ? '—' : `${fixo(otimos.temp, 1)} °C`}
                  detalhe={otimos?.temp == null ? 'α = 0: não depende de T' : 'T que zera o HLD'} />
              </div>
            </div>
          ) : (
            !temErro && <p className="m-0 text-[13px] text-[var(--color-neutral-600)]">Preencha Cc, EACN, salinidade e temperatura para calcular o HLD.</p>
          )}

          <div className="rounded-[10px] border border-[var(--color-neutral-300)] p-4">
            <div className="mb-3 text-[13px] font-bold text-[var(--color-blue-800)]">Varredura</div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
              <Select label="Variável" value={f.variavel} onChange={(e) => mudarVariavel(e.target.value as VariavelVarredura)}>
                {VARIAVEIS.map(([k, r]) => <option key={k} value={k}>{r}</option>)}
              </Select>
              <Input label="De" unidade={unidadeVar || undefined} value={f.de} onChange={set('de')} />
              <Input label="Até" unidade={unidadeVar || undefined} value={f.ate} onChange={set('ate')} />
              <Input label="Passos" value={f.passos} onChange={set('passos')} />
            </div>
            {varredura && <GraficoVarredura pontos={varredura.pontos} cruzamento={varredura.cruzamento} rotuloX={`${rotuloVar}${unidadeVar ? ` (${unidadeVar})` : ''}`} />}
            {varredura && (
              <p className="m-0 mt-2 text-[13px] text-[var(--color-neutral-700)]">
                {varredura.cruzamento != null
                  ? <>O HLD cruza o zero (Winsor III) em <strong>{rotuloVar.toLowerCase()} = {fixo(varredura.cruzamento, 2)}{unidadeVar ? ` ${unidadeVar}` : ''}</strong>.</>
                  : 'O HLD não cruza o zero nesta faixa.'}
              </p>
            )}
            {!faixa && <p className="m-0 mt-2 text-[12px] text-[var(--color-orange-700)]">Faixa inválida: “de” e “até” diferentes e de 2 a 1000 passos.</p>}
          </div>

          <Textarea label="Observações" value={f.observacoes} onChange={set('observacoes')} rows={2} />
          {editor && <Button icon={<Save size={15} />} loading={ocupado} onClick={() => void gravar()}>Gravar cenário</Button>}
        </div>
      </Card>

      <Card titulo="Cenários do projeto" subtitulo="Clique para abrir e editar">
        {lista.length === 0 ? (
          <p className="m-0 text-[13px] text-[var(--color-neutral-600)]">{projetoId ? 'Nenhum cenário gravado neste projeto.' : 'Escolha um projeto.'}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="table text-[13px]">
              <thead><tr><th>Nome</th><th>Tensoativo</th><th>Óleo</th><th className="text-right">HLD</th><th>Winsor</th><th className="text-right">Salinidade ótima</th><th className="w-20" /></tr></thead>
              <tbody>
                {lista.map((c) => (
                  <tr key={c.id}>
                    <td className="font-semibold">{c.nome}</td>
                    <td>{nomeTensoativo(c.id_tensoativo)}</td>
                    <td>{c.oleo ?? '—'}</td>
                    <td className="text-right font-mono">{fixo(c.hld == null ? null : Number(c.hld), 2)}</td>
                    <td><SeloWinsor winsor={c.winsor} /></td>
                    <td className="text-right font-mono">{c.salinidade_otima == null ? '—' : `${fixo(Number(c.salinidade_otima), 2)} g/100 mL`}</td>
                    <td>
                      <div className="flex gap-1">
                        <button type="button" className="btn-icone" title="Abrir" onClick={() => abrir(c)}><FolderOpen size={14} /></button>
                        {editor && <button type="button" className="btn-icone" title="Apagar" onClick={() => void apagar(c)}><Trash2 size={14} /></button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}

/** HLD × variável: linha HLD = 0, cruzamento destacado e fundo azul (Winsor I, HLD < 0) / laranja (Winsor II, HLD > 0). */
export const GraficoVarredura: React.FC<{ pontos: PontoVarredura[]; cruzamento: number | null; rotuloX: string }> = ({ pontos, cruzamento, rotuloX }) => {
  const finitos = pontos.filter((p) => Number.isFinite(p.hld))
  if (!finitos.length) return null
  const ys = finitos.map((p) => p.hld)
  const yMin = Math.min(0, ...ys), yMax = Math.max(0, ...ys)
  const folga = (yMax - yMin) * 0.08 || 1
  const dominioY: [number, number] = [yMin - folga, yMax + folga]
  const fmtEixo = (v: number) => fixo(v, Math.abs(v) >= 100 ? 0 : 1)
  return (
    <div className="mt-4 h-[320px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={finitos} margin={{ top: 10, right: 24, bottom: 28, left: 8 }}>
          <ReferenceArea y1={dominioY[0]} y2={0} fill={COR_WINSOR.I} fillOpacity={0.07} ifOverflow="hidden" />
          <ReferenceArea y1={0} y2={dominioY[1]} fill={COR_WINSOR.II} fillOpacity={0.07} ifOverflow="hidden" />
          <CartesianGrid strokeDasharray="3 3" stroke="var(--grafico-grade, #e5e7eb)" />
          <XAxis dataKey="x" type="number" domain={['dataMin', 'dataMax']} tickFormatter={fmtEixo}
            tick={{ fontSize: 11, fill: 'var(--grafico-texto, #4b5563)' }}
            label={{ value: rotuloX, position: 'insideBottom', offset: -16, fontSize: 12, fill: 'var(--grafico-texto, #4b5563)' }} />
          <YAxis domain={dominioY} tickFormatter={fmtEixo} width={56} tick={{ fontSize: 11, fill: 'var(--grafico-texto, #4b5563)' }}
            label={{ value: 'HLD', angle: -90, position: 'insideLeft', fontSize: 12, fill: 'var(--grafico-texto, #4b5563)' }} />
          <Tooltip formatter={(v) => [fixo(Number(v), 3), 'HLD']} labelFormatter={(x) => `${rotuloX}: ${fixo(Number(x), 2)}`} />
          <ReferenceLine y={0} stroke="#1a9e5c" strokeWidth={1.5} strokeDasharray="5 4"
            label={{ value: 'HLD = 0 (Winsor III)', position: 'insideTopRight', fontSize: 11, fill: '#1a9e5c' }} />
          <Line type="monotone" dataKey="hld" stroke="var(--color-blue-800, #1f3a5f)" strokeWidth={2} dot={false} isAnimationActive={false} />
          {cruzamento != null && (
            <ReferenceDot x={cruzamento} y={0} r={6} fill="#1a9e5c" stroke="#fff" strokeWidth={2} ifOverflow="extendDomain" />
          )}
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
