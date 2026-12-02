// REATIVIDADE › HLB / HLD › HLB (formulação).
// Um blend de tensoativos por projeto: HLBr = média dos HLB pesada pelas proporções (Eq. 1 do artigo).
// Com HLB requerido e exatamente dois tensoativos, sugere a proporção que bate o alvo (proporcaoParaHlb).
// Grava em hlb_formulacoes (salvarFormulacaoHlb, upsert por projeto + nome).
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { FolderOpen, Plus, Save, Trash2, Wand2 } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { hlbMistura, proporcaoParaHlb } from '../../../hlbhld/calculoHlbHld'
import { salvarFormulacaoHlb, type ItemFormulacao } from '../../../hlbhld/gravarHlbHld'
import type { Projeto } from '../../../tipos/banco'
import { fmtData, mensagemErro } from '../../../utils/formatacao'
import { Alert, Button, Card, Input, Select, Textarea } from '../../UI'
import { CartaoNumero, ListaAvisos } from '../rda/comum'
import { lerNumero, paraCampo } from '../rda/numeros'
import { fixo, type TensoativoLinha } from './comum'

interface FormulacaoLinha {
  id: number; projeto_id: string; nome: string; oleo: string | null; hlb_requerido: number | null
  itens: ItemFormulacao[]; hlbr_calculado: number | null; observacoes: string | null; atualizado_em: string
}
interface ItemTela { id_tensoativo: string; nome: string; hlb: string; fracao: string }

const itemVazio = (): ItemTela => ({ id_tensoativo: '', nome: '', hlb: '', fracao: '' })
const VAZIO = { nome: '', oleo: '', hlbRequerido: '', observacoes: '' }

export const FormulacaoHlbSecao: React.FC<{
  tensoativos: TensoativoLinha[]; projetos: Projeto[]; projetoId: string; aoMudarProjeto: (id: string) => void; editor: boolean
}> = ({ tensoativos, projetos, projetoId, aoMudarProjeto, editor }) => {
  const [f, setF] = useState(VAZIO)
  const [itens, setItens] = useState<ItemTela[]>([itemVazio(), itemVazio()])
  const [lista, setLista] = useState<FormulacaoLinha[]>([])
  const [ocupado, setOcupado] = useState(false)
  const [msg, setMsg] = useState<{ tipo: 'erro' | 'sucesso' | 'info'; texto: string } | null>(null)
  const set = (k: keyof typeof VAZIO) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }))

  const carregar = useCallback(async () => {
    if (!projetoId) { setLista([]); return }
    const { data, error } = await supabase.from('hlb_formulacoes').select('*').eq('projeto_id', projetoId).order('nome')
    if (error) setMsg({ tipo: 'erro', texto: `Não foi possível ler as formulações: ${error.message}` })
    setLista((data ?? []) as FormulacaoLinha[])
  }, [projetoId])
  useEffect(() => { void carregar() }, [carregar])

  const nomeTensoativo = (id: string) => tensoativos.find((t) => String(t.id) === id)?.nome ?? ''

  // itens válidos (HLB e proporção numéricos)
  const validos = useMemo(
    () => itens
      .map((i) => ({ i, hlb: lerNumero(i.hlb), fracao: lerNumero(i.fracao) }))
      .filter((x): x is { i: ItemTela; hlb: number; fracao: number } => x.hlb != null && x.fracao != null && x.fracao >= 0),
    [itens],
  )
  const hlbr = useMemo(() => hlbMistura(validos.map((x) => ({ hlb: x.hlb, fracao: x.fracao }))), [validos])
  const somaFracoes = validos.reduce((s, x) => s + x.fracao, 0)
  const alvo = lerNumero(f.hlbRequerido)

  // sugestão de proporção quando há HLB requerido e exatamente dois tensoativos com HLB
  const comHlb = itens.filter((i) => lerNumero(i.hlb) != null)
  const sugestao = useMemo(() => {
    if (alvo == null || comHlb.length !== 2) return null
    return proporcaoParaHlb(lerNumero(comHlb[0].hlb)!, lerNumero(comHlb[1].hlb)!, alvo)
  }, [alvo, comHlb])

  function aplicarSugestao() {
    if (!sugestao) return
    const [a, b] = comHlb
    setItens((xs) => xs.map((x) =>
      x === a ? { ...x, fracao: paraCampo(Number((sugestao.fracaoA * 100).toFixed(2))) }
      : x === b ? { ...x, fracao: paraCampo(Number((sugestao.fracaoB * 100).toFixed(2))) } : x))
  }

  const setItem = (idx: number, campo: keyof ItemTela, v: string) =>
    setItens((xs) => xs.map((x, j) => {
      if (j !== idx) return x
      if (campo === 'id_tensoativo') {
        const t = tensoativos.find((y) => String(y.id) === v)
        return { ...x, id_tensoativo: v, nome: t?.nome ?? x.nome, hlb: t?.hlb != null ? paraCampo(Number(t.hlb)) : x.hlb }
      }
      return { ...x, [campo]: v }
    }))

  function limpar() { setF(VAZIO); setItens([itemVazio(), itemVazio()]); setMsg(null) }

  function abrir(l: FormulacaoLinha) {
    setF({ nome: l.nome, oleo: l.oleo ?? '', hlbRequerido: paraCampo(l.hlb_requerido), observacoes: l.observacoes ?? '' })
    setItens(l.itens.map((i) => ({
      id_tensoativo: i.id_tensoativo != null ? String(i.id_tensoativo) : '',
      nome: i.nome ?? '', hlb: paraCampo(i.hlb), fracao: paraCampo(i.fracao),
    })))
    setMsg(null)
  }

  async function gravar() {
    if (!projetoId) { setMsg({ tipo: 'erro', texto: 'Escolha o projeto.' }); return }
    if (!f.nome.trim()) { setMsg({ tipo: 'erro', texto: 'Dê um nome à formulação.' }); return }
    if (!validos.length || !(somaFracoes > 0)) { setMsg({ tipo: 'erro', texto: 'Informe ao menos um tensoativo com HLB e proporção.' }); return }
    setOcupado(true); setMsg(null)
    try {
      const r = await salvarFormulacaoHlb(supabase, {
        projeto_id: projetoId, nome: f.nome.trim(), oleo: f.oleo.trim() || null, hlb_requerido: alvo,
        observacoes: f.observacoes.trim() || null,
        itens: validos.map(({ i, hlb, fracao }) => ({
          id_tensoativo: i.id_tensoativo ? Number(i.id_tensoativo) : null,
          nome: (i.id_tensoativo ? nomeTensoativo(i.id_tensoativo) : i.nome.trim()) || null,
          hlb, fracao,
        })),
      })
      setMsg({ tipo: 'sucesso', texto: `Formulação ${f.nome.trim()} gravada (HLBr = ${fixo(r.hlbr, 2)}).` })
      await carregar()
    } catch (e) { setMsg({ tipo: 'erro', texto: mensagemErro(e) }) } finally { setOcupado(false) }
  }

  async function apagar(l: FormulacaoLinha) {
    if (!window.confirm(`Apagar a formulação ${l.nome}?`)) return
    const { error } = await supabase.from('hlb_formulacoes').delete().eq('id', l.id)
    if (error) setMsg({ tipo: 'erro', texto: error.code === '42501' ? 'Sem permissão (é preciso ser editor do projeto).' : error.message })
    else await carregar()
  }

  return (
    <div className="space-y-6">
      {msg && <Alert tipo={msg.tipo} mensagem={msg.texto} onClose={() => setMsg(null)} />}

      <Card titulo="Formulação (blend de tensoativos)" subtitulo="HLBr = Σ (HLB × proporção) / Σ proporção — Eq. 1 do artigo"
        acoes={<Button variant="secondary" size="sm" onClick={limpar}>Nova formulação</Button>}>
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <Select label="Projeto" value={projetoId} onChange={(e) => aoMudarProjeto(e.target.value)} obrigatorio>
              <option value="">— escolha —</option>
              {projetos.map((p) => <option key={p.id} value={p.id}>{p.codigo} · {p.nome}</option>)}
            </Select>
            <Input label="Nome da formulação" value={f.nome} onChange={set('nome')} obrigatorio placeholder="Blend T80/S80" />
            <Input label="Óleo" value={f.oleo} onChange={set('oleo')} placeholder="óleo de castanha" />
            <Input label="HLB requerido (alvo)" value={f.hlbRequerido} onChange={set('hlbRequerido')} placeholder="opcional" />
          </div>

          <div className="overflow-x-auto">
            <table className="table text-[13px]">
              <thead>
                <tr><th>Tensoativo do catálogo</th><th>ou nome livre</th><th className="w-28">HLB</th><th className="w-32">Proporção (%)</th><th className="w-28 text-right">Fração</th><th className="w-10" /></tr>
              </thead>
              <tbody>
                {itens.map((it, idx) => {
                  const fr = lerNumero(it.fracao)
                  return (
                    <tr key={idx}>
                      <td>
                        <select className="input w-full" value={it.id_tensoativo} onChange={(e) => setItem(idx, 'id_tensoativo', e.target.value)}>
                          <option value="">— manual —</option>
                          {tensoativos.map((t) => (
                            <option key={t.id} value={t.id}>{t.nome}{t.hlb != null ? ` · HLB ${fixo(Number(t.hlb), 1)}` : ''}</option>
                          ))}
                        </select>
                      </td>
                      <td><input className="input w-full" value={it.id_tensoativo ? nomeTensoativo(it.id_tensoativo) : it.nome} disabled={!!it.id_tensoativo} onChange={(e) => setItem(idx, 'nome', e.target.value)} /></td>
                      <td><input className="input w-full" value={it.hlb} onChange={(e) => setItem(idx, 'hlb', e.target.value)} /></td>
                      <td><input className="input w-full" value={it.fracao} onChange={(e) => setItem(idx, 'fracao', e.target.value)} /></td>
                      <td className="text-right font-mono">{fr != null && somaFracoes > 0 ? `${fixo((fr / somaFracoes) * 100, 1)} %` : '—'}</td>
                      <td>
                        <button type="button" className="btn-icone" title="Remover" onClick={() => setItens((xs) => xs.filter((_, j) => j !== idx))}><Trash2 size={14} /></button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <Button variant="outline" size="sm" icon={<Plus size={14} />} onClick={() => setItens((xs) => [...xs, itemVazio()])}>Adicionar tensoativo</Button>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <CartaoNumero rotulo="HLBr da mistura" valor={fixo(hlbr, 2)} destaque={hlbr != null}
              detalhe={alvo != null && hlbr != null ? `alvo ${fixo(alvo, 2)} · diferença ${fixo(hlbr - alvo, 2)}` : undefined} />
            {sugestao && (
              <div className="rounded-[10px] border border-[var(--color-blue-200)] bg-[var(--color-blue-50)]/50 px-4 py-3 md:col-span-2">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-neutral-600)]">Proporção para HLB {fixo(alvo, 2)}</div>
                <div className="mt-1 text-[14px] text-[var(--color-blue-900)]">
                  <strong>{comHlb[0].id_tensoativo ? nomeTensoativo(comHlb[0].id_tensoativo) : comHlb[0].nome || 'Tensoativo 1'}</strong>: {fixo(sugestao.fracaoA * 100, 1)} % ·{' '}
                  <strong>{comHlb[1].id_tensoativo ? nomeTensoativo(comHlb[1].id_tensoativo) : comHlb[1].nome || 'Tensoativo 2'}</strong>: {fixo(sugestao.fracaoB * 100, 1)} %
                </div>
                <div className="mt-2"><ListaAvisos avisos={sugestao.problemas} /></div>
                {!sugestao.problemas.length && (
                  <Button className="mt-2" variant="outline" size="sm" icon={<Wand2 size={14} />} onClick={aplicarSugestao}>Aplicar proporção</Button>
                )}
              </div>
            )}
            {alvo != null && comHlb.length !== 2 && (
              <p className="m-0 self-center text-[12px] text-[var(--color-neutral-600)] md:col-span-2">
                A sugestão de proporção aparece com exatamente dois tensoativos com HLB.
              </p>
            )}
          </div>

          <Textarea label="Observações" value={f.observacoes} onChange={set('observacoes')} rows={2} />
          {editor && <Button icon={<Save size={15} />} loading={ocupado} onClick={() => void gravar()}>Gravar formulação</Button>}
        </div>
      </Card>

      <Card titulo="Formulações do projeto" subtitulo="Clique para abrir e editar">
        {lista.length === 0 ? (
          <p className="m-0 text-[13px] text-[var(--color-neutral-600)]">{projetoId ? 'Nenhuma formulação gravada neste projeto.' : 'Escolha um projeto.'}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="table text-[13px]">
              <thead><tr><th>Nome</th><th>Óleo</th><th>Tensoativos</th><th className="text-right">HLBr</th><th className="text-right">HLB requerido</th><th>Atualizada</th><th className="w-20" /></tr></thead>
              <tbody>
                {lista.map((l) => (
                  <tr key={l.id}>
                    <td className="font-semibold">{l.nome}</td>
                    <td>{l.oleo ?? '—'}</td>
                    <td className="text-[12px]">{l.itens.map((i) => `${i.nome ?? '?'} (${fixo(i.fracao, 1)})`).join(' + ')}</td>
                    <td className="text-right font-mono">{fixo(l.hlbr_calculado, 2)}</td>
                    <td className="text-right font-mono">{fixo(l.hlb_requerido, 2)}</td>
                    <td>{fmtData(l.atualizado_em)}</td>
                    <td>
                      <div className="flex gap-1">
                        <button type="button" className="btn-icone" title="Abrir" onClick={() => abrir(l)}><FolderOpen size={14} /></button>
                        {editor && <button type="button" className="btn-icone" title="Apagar" onClick={() => void apagar(l)}><Trash2 size={14} /></button>}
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
