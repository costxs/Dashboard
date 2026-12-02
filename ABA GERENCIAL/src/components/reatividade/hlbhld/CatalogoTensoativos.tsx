// REATIVIDADE › HLB / HLD › Tensoativos.
// Catálogo compartilhado (tabela tensoativos): HLB + método + Cc + k. O mesmo cadastro serve para o HLB (blends)
// e para o HLD (cenários). O HLB pode vir de Griffin (massa, etoxilado ou éster), de Davies ou do catálogo.
// Só editor grava (RLS); o erro 42501 vira "sem permissão".
import React, { useMemo, useState } from 'react'
import { Pencil, Plus, Save, Trash2 } from 'lucide-react'
import { useAuth } from '../../../context/AuthContext'
import { supabase } from '../../../lib/supabase'
import {
  GRUPOS_DAVIES, hlbDavies, hlbGriffinEster, hlbGriffinEtoxilado, hlbGriffinMassa,
  type Aviso, type TipoTensoativo,
} from '../../../hlbhld/calculoHlbHld'
import { salvarTensoativo, type Tensoativo } from '../../../hlbhld/gravarHlbHld'
import { mensagemErro } from '../../../utils/formatacao'
import { Alert, Button, Card, Input, Select, Textarea } from '../../UI'
import { CartaoNumero, ListaAvisos } from '../rda/comum'
import { lerNumero, num, paraCampo } from '../rda/numeros'
import { fixo, ROTULO_METODO, ROTULO_TIPO, type TensoativoLinha } from './comum'

type MetodoTela = 'catalogo' | 'griffin_massa' | 'griffin_etoxilado' | 'griffin_ester' | 'davies'
const METODOS: [MetodoTela, string][] = [
  ['catalogo', 'Catálogo (HLB informado)'],
  ['griffin_massa', 'Griffin · fração de massa'],
  ['griffin_etoxilado', 'Griffin · etoxilado (%EO)'],
  ['griffin_ester', 'Griffin · éster de poliálcool'],
  ['davies', 'Davies · contribuição de grupos'],
]
const NOMES_GRUPOS = Object.keys(GRUPOS_DAVIES)

interface LinhaDavies { grupo: string; n: string; valor: string }
const linhaDavies = (grupo = NOMES_GRUPOS[0]): LinhaDavies => ({ grupo, n: '1', valor: paraCampo(GRUPOS_DAVIES[grupo]) })

const VAZIO = {
  nome: '', abreviacao: '', tipo: 'nao_ionico' as TipoTensoativo, metodo: 'catalogo' as MetodoTela,
  hlb: '', massaHid: '', massaTot: '', pctEO: '', pctPoliol: '', iSap: '', iAcid: '',
  cc: '', k: '', massaMolar: '', fonte: '', observacoes: '',
}

export const CatalogoTensoativos: React.FC<{ tensoativos: TensoativoLinha[]; aoMudar: () => Promise<void> }> = ({ tensoativos, aoMudar }) => {
  const { editor } = useAuth()
  const [f, setF] = useState(VAZIO)
  const [grupos, setGrupos] = useState<LinhaDavies[]>([linhaDavies()])
  const [editando, setEditando] = useState<TensoativoLinha | null>(null)
  const [aberto, setAberto] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [msg, setMsg] = useState<{ tipo: 'erro' | 'sucesso'; texto: string } | null>(null)
  const set = (k: keyof typeof VAZIO) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((x) => ({ ...x, [k]: e.target.value }))

  // HLB pelo método escolhido, ao vivo
  const calculo = useMemo((): { hlb: number | null; problemas: Aviso[] } => {
    const n = lerNumero
    switch (f.metodo) {
      case 'griffin_massa': {
        const a = n(f.massaHid), b = n(f.massaTot)
        if (a == null || b == null) return { hlb: null, problemas: [] }
        const h = hlbGriffinMassa(a, b)
        return { hlb: h, problemas: h == null ? [{ severidade: 'ERRO', campo: 'massa', mensagem: 'a massa hidrofílica precisa estar entre 0 e a massa total (> 0)' }] : [] }
      }
      case 'griffin_etoxilado': {
        const eo = n(f.pctEO)
        if (eo == null) return { hlb: null, problemas: [] }
        const h = hlbGriffinEtoxilado(eo, n(f.pctPoliol) ?? 0)
        return { hlb: h, problemas: h == null ? [{ severidade: 'ERRO', campo: 'eo', mensagem: '%EO + %poliol precisa ficar entre 0 e 100' }] : [] }
      }
      case 'griffin_ester': {
        const s = n(f.iSap), a = n(f.iAcid)
        if (s == null || a == null) return { hlb: null, problemas: [] }
        const h = hlbGriffinEster(s, a)
        return { hlb: h, problemas: h == null ? [{ severidade: 'ERRO', campo: 'acidez', mensagem: 'o índice de acidez precisa ser maior que zero' }] : [] }
      }
      case 'davies': {
        const lista = grupos.map((g) => ({ grupo: g.grupo.trim(), n: n(g.n) ?? NaN, valor: n(g.valor) ?? undefined }))
        if (!lista.length) return { hlb: null, problemas: [] }
        return hlbDavies(lista)
      }
      default:
        return { hlb: n(f.hlb), problemas: [] }
    }
  }, [f, grupos])

  function novo() {
    setEditando(null); setF(VAZIO); setGrupos([linhaDavies()]); setAberto(true); setMsg(null)
  }

  function editar(t: TensoativoLinha) {
    const davies = t.hlb_metodo === 'davies' && Array.isArray(t.grupos_davies) && t.grupos_davies.length > 0
    setEditando(t)
    setF({
      ...VAZIO,
      nome: t.nome, abreviacao: t.abreviacao ?? '', tipo: t.tipo,
      metodo: davies ? 'davies' : 'catalogo',
      hlb: paraCampo(t.hlb), cc: paraCampo(t.cc), k: paraCampo(t.k_eacn), massaMolar: paraCampo(t.massa_molar_g_mol),
      fonte: t.fonte ?? '', observacoes: t.observacoes ?? '',
    })
    setGrupos(davies
      ? (t.grupos_davies as { grupo: string; n: number; valor?: number }[]).map((g) => ({
          grupo: g.grupo, n: paraCampo(g.n), valor: paraCampo(g.valor ?? GRUPOS_DAVIES[g.grupo]),
        }))
      : [linhaDavies()])
    setAberto(true); setMsg(null)
  }

  async function gravar() {
    if (!f.nome.trim()) { setMsg({ tipo: 'erro', texto: 'Informe o nome do tensoativo.' }); return }
    if (calculo.problemas.some((p) => p.severidade === 'ERRO')) { setMsg({ tipo: 'erro', texto: 'Corrija o cálculo do HLB antes de gravar.' }); return }
    // ao editar sem mexer no HLB, o método original (ex.: Griffin) é mantido
    const metodoBanco: Tensoativo['hlb_metodo'] = calculo.hlb == null ? null
      : f.metodo === 'davies' ? 'davies'
      : f.metodo.startsWith('griffin') ? 'griffin'
      : editando && editando.hlb === calculo.hlb ? editando.hlb_metodo ?? 'catalogo' : 'catalogo'
    const t: Tensoativo = {
      id: editando?.id,
      nome: f.nome.trim(), abreviacao: f.abreviacao.trim() || null, tipo: f.tipo,
      hlb: calculo.hlb, hlb_metodo: metodoBanco,
      grupos_davies: f.metodo === 'davies'
        ? grupos.map((g) => ({ grupo: g.grupo.trim(), n: lerNumero(g.n), valor: lerNumero(g.valor) }))
        : null,
      cc: lerNumero(f.cc), k_eacn: lerNumero(f.k), massa_molar_g_mol: lerNumero(f.massaMolar),
      fonte: f.fonte.trim() || (f.metodo === 'davies' ? 'Davies' : null), observacoes: f.observacoes.trim() || null,
    }
    setOcupado(true); setMsg(null)
    try {
      await salvarTensoativo(supabase, t)
      setMsg({ tipo: 'sucesso', texto: `Tensoativo ${t.nome} gravado.` })
      setAberto(false); setEditando(null); setF(VAZIO)
      await aoMudar()
    } catch (e) { setMsg({ tipo: 'erro', texto: mensagemErro(e) }) } finally { setOcupado(false) }
  }

  async function apagar(t: TensoativoLinha) {
    if (!window.confirm(`Apagar o tensoativo ${t.nome} do catálogo? Cenários HLD que o usam ficam sem tensoativo ligado.`)) return
    setOcupado(true); setMsg(null)
    const { error } = await supabase.from('tensoativos').delete().eq('id', t.id)
    setOcupado(false)
    if (error) setMsg({ tipo: 'erro', texto: error.code === '42501' ? 'Sem permissão (é preciso ser editor).' : error.message })
    else await aoMudar()
  }

  const setGrupo = (i: number, campo: keyof LinhaDavies, v: string) =>
    setGrupos((gs) => gs.map((g, j) => {
      if (j !== i) return g
      // trocando o grupo, puxa o número da tabela de Davies
      if (campo === 'grupo') return { ...g, grupo: v, valor: v in GRUPOS_DAVIES ? paraCampo(GRUPOS_DAVIES[v]) : g.valor }
      return { ...g, [campo]: v }
    }))

  return (
    <div className="space-y-6">
      {msg && <Alert tipo={msg.tipo} mensagem={msg.texto} onClose={() => setMsg(null)} />}

      {editor && aberto && (
        <Card titulo={editando ? `Editar ${editando.nome}` : 'Novo tensoativo'}
          subtitulo="O HLB e o método ficam gravados no tensoativo; o Cc (curvatura) alimenta o HLD">
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
              <Input label="Nome" value={f.nome} onChange={set('nome')} obrigatorio placeholder="Polysorbate 80 (Tween 80)" />
              <Input label="Abreviação" value={f.abreviacao} onChange={set('abreviacao')} placeholder="T80" />
              <Select label="Tipo" value={f.tipo} onChange={set('tipo')} obrigatorio>
                {(Object.keys(ROTULO_TIPO) as TipoTensoativo[]).map((k) => <option key={k} value={k}>{ROTULO_TIPO[k]}</option>)}
              </Select>
              <Select label="Método do HLB" value={f.metodo} onChange={set('metodo')}>
                {METODOS.map(([k, r]) => <option key={k} value={k}>{r}</option>)}
              </Select>
            </div>

            <div className="rounded-[10px] border border-[var(--color-neutral-300)] bg-[var(--color-neutral-50,#f7f8fa)] p-4">
              {f.metodo === 'catalogo' && (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
                  <Input label="HLB" value={f.hlb} onChange={set('hlb')} placeholder="15,0" />
                </div>
              )}
              {f.metodo === 'griffin_massa' && (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
                  <Input label="Massa hidrofílica" unidade="g/mol" value={f.massaHid} onChange={set('massaHid')} />
                  <Input label="Massa total" unidade="g/mol" value={f.massaTot} onChange={set('massaTot')} />
                  <p className="m-0 self-end text-[12px] text-[var(--color-neutral-600)] md:col-span-2">HLB = 20 × (massa hidrofílica / massa total)</p>
                </div>
              )}
              {f.metodo === 'griffin_etoxilado' && (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
                  <Input label="Óxido de etileno" unidade="%" value={f.pctEO} onChange={set('pctEO')} />
                  <Input label="Poliol" unidade="%" value={f.pctPoliol} onChange={set('pctPoliol')} placeholder="0" />
                  <p className="m-0 self-end text-[12px] text-[var(--color-neutral-600)] md:col-span-2">HLB = (%EO + %poliol) / 5</p>
                </div>
              )}
              {f.metodo === 'griffin_ester' && (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
                  <Input label="Índice de saponificação (S)" value={f.iSap} onChange={set('iSap')} />
                  <Input label="Índice de acidez (A)" value={f.iAcid} onChange={set('iAcid')} />
                  <p className="m-0 self-end text-[12px] text-[var(--color-neutral-600)] md:col-span-2">HLB = 20 × (1 − S/A)</p>
                </div>
              )}
              {f.metodo === 'davies' && (
                <div className="space-y-3">
                  <p className="m-0 text-[12px] text-[var(--color-neutral-600)]">
                    HLB = 7 + Σ (quantidade × número do grupo). Grupos hidrofílicos entram positivos e os lipofílicos negativos;
                    o número do grupo vem da tabela de Davies e pode ser editado.
                  </p>
                  <table className="table text-[13px]">
                    <thead><tr><th>Grupo</th><th className="w-28">Quantidade</th><th className="w-32">Número do grupo</th><th className="w-28 text-right">Contribuição</th><th className="w-10" /></tr></thead>
                    <tbody>
                      {grupos.map((g, i) => {
                        const c = (lerNumero(g.n) ?? 0) * (lerNumero(g.valor) ?? 0)
                        return (
                          <tr key={i}>
                            <td>
                              <input className="input w-full" list="grupos-davies" value={g.grupo} onChange={(e) => setGrupo(i, 'grupo', e.target.value)} />
                            </td>
                            <td><input className="input w-full" value={g.n} onChange={(e) => setGrupo(i, 'n', e.target.value)} /></td>
                            <td><input className="input w-full" value={g.valor} onChange={(e) => setGrupo(i, 'valor', e.target.value)} /></td>
                            <td className="text-right font-mono">{num(c, 3)}</td>
                            <td>
                              <button type="button" className="btn-icone" title="Remover grupo" onClick={() => setGrupos((gs) => gs.filter((_, j) => j !== i))}>
                                <Trash2 size={14} />
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                  <datalist id="grupos-davies">{NOMES_GRUPOS.map((g) => <option key={g} value={g} />)}</datalist>
                  <Button variant="outline" size="sm" icon={<Plus size={14} />} onClick={() => setGrupos((gs) => [...gs, linhaDavies()])}>Adicionar grupo</Button>
                </div>
              )}
              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-[220px_1fr]">
                <CartaoNumero rotulo="HLB calculado" valor={calculo.hlb == null ? '—' : fixo(calculo.hlb, 2)} destaque={calculo.hlb != null} />
                <ListaAvisos avisos={calculo.problemas} />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
              <Input label="Cc (curvatura característica)" value={f.cc} onChange={set('cc')} placeholder="−0,5" />
              <Input label="k do EACN" value={f.k} onChange={set('k')} placeholder="0,16 (estendido ≈ 0,06)" />
              <Input label="Massa molar" unidade="g/mol" value={f.massaMolar} onChange={set('massaMolar')} />
              <Input label="Fonte" value={f.fonte} onChange={set('fonte')} placeholder="catálogo do fabricante, artigo…" />
            </div>
            <Textarea label="Observações" value={f.observacoes} onChange={set('observacoes')} rows={2} />

            <div className="flex gap-2">
              <Button icon={<Save size={15} />} loading={ocupado} onClick={() => void gravar()}>Gravar tensoativo</Button>
              <Button variant="secondary" onClick={() => { setAberto(false); setEditando(null) }}>Cancelar</Button>
            </div>
          </div>
        </Card>
      )}

      <Card titulo="Catálogo de tensoativos" subtitulo="Compartilhado entre os projetos: HLB para os blends e Cc para o HLD"
        acoes={editor && !aberto ? <Button size="sm" icon={<Plus size={14} />} onClick={novo}>Novo tensoativo</Button> : undefined}>
        {tensoativos.length === 0 ? (
          <p className="m-0 text-[13px] text-[var(--color-neutral-600)]">Nenhum tensoativo no catálogo.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="table text-[13px]">
              <thead>
                <tr>
                  <th>Nome</th><th>Abrev.</th><th>Tipo</th><th className="text-right">HLB</th><th>Método</th>
                  <th className="text-right">Cc</th><th className="text-right">k</th><th>Fonte</th>{editor && <th className="w-20" />}
                </tr>
              </thead>
              <tbody>
                {tensoativos.map((t) => (
                  <tr key={t.id}>
                    <td className="font-semibold">{t.nome}</td>
                    <td>{t.abreviacao ?? '—'}</td>
                    <td>{ROTULO_TIPO[t.tipo]}</td>
                    <td className="text-right font-mono">{t.hlb == null ? '—' : fixo(Number(t.hlb), 1)}</td>
                    <td>{t.hlb_metodo ? ROTULO_METODO[t.hlb_metodo] : '—'}</td>
                    <td className="text-right font-mono">{t.cc == null ? '—' : fixo(Number(t.cc), 2)}</td>
                    <td className="text-right font-mono">{t.k_eacn == null ? '0,16' : fixo(Number(t.k_eacn), 2)}</td>
                    <td className="text-[12px] text-[var(--color-neutral-600)]">{t.fonte ?? '—'}</td>
                    {editor && (
                      <td>
                        <div className="flex gap-1">
                          <button type="button" className="btn-icone" title="Editar" onClick={() => editar(t)}><Pencil size={14} /></button>
                          <button type="button" className="btn-icone" title="Apagar" disabled={ocupado} onClick={() => void apagar(t)}><Trash2 size={14} /></button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="m-0 mt-3 text-[12px] text-[var(--color-neutral-600)]">
          Os valores de Cc da semente são aproximados (literatura). O ideal é ajustá-los com os ensaios de varredura de salinidade do laboratório.
        </p>
      </Card>
    </div>
  )
}
