// Peças comuns às telas de importação de DRX e MEV.
import React, { useEffect, useRef, useState, type DragEvent } from 'react'
import { Search, Upload } from 'lucide-react'
import type { Aviso } from '../../drxmev/documento'
import { buscarAmostras, projetosDaEmpresa, type Alvo, type AmostraCurta, type ProjetoCurto } from '../../drxmev/servico'
import { chaveAmostra } from '../../drxmev/lerMev'
import { useContexto } from '../../store/useContexto'
import { Input, Select } from '../UI'

/** Área de soltar/escolher arquivos (vários). */
export const AreaArquivos: React.FC<{
  titulo: string; dica: React.ReactNode; aceita: string; multiplos?: boolean; aoEscolher: (arquivos: File[]) => void; desabilitado?: boolean
}> = ({ titulo, dica, aceita, multiplos = true, aoEscolher, desabilitado }) => {
  const [arrastando, setArrastando] = useState(false)
  return (
    <label
      onDragOver={(e) => { e.preventDefault(); setArrastando(true) }}
      onDragLeave={() => setArrastando(false)}
      onDrop={(e: DragEvent) => {
        e.preventDefault(); setArrastando(false)
        if (!desabilitado) aoEscolher(Array.from(e.dataTransfer.files ?? []).slice(0, multiplos ? undefined : 1))
      }}
      className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-[14px] border-2 border-dashed px-6 py-8 text-center transition-colors ${desabilitado ? 'opacity-60' : ''} ${arrastando
        ? 'border-[var(--color-orange)] bg-[var(--color-orange-50)]'
        : 'border-[var(--color-blue-200)] bg-[var(--color-blue-50)] hover:border-[var(--color-blue)]'}`}
    >
      <Upload size={24} className="text-[var(--color-blue)]" />
      <p className="m-0 font-semibold text-[var(--color-blue-800)]">{titulo}</p>
      <p className="m-0 text-[12px] text-[var(--color-neutral-600)]">{dica}</p>
      <span className="btn btn-blue btn-sm mt-1">Escolher arquivo{multiplos ? 's' : ''}</span>
      <input type="file" accept={aceita} multiple={multiplos} className="hidden" disabled={desabilitado}
        onChange={(e) => { aoEscolher(Array.from(e.target.files ?? [])); e.target.value = '' }} />
    </label>
  )
}

const CLASSE_SEVERIDADE: Record<Aviso['severidade'], string> = { ERRO: 'tag-accent', AVISO: 'tag-orange', CORRIGIDO: 'tag-blue' }

/** Problemas do leitor: ERRO (impede gravar), AVISO (conferir) e CORRIGIDO (o leitor ajustou sozinho). */
export const ListaAvisos: React.FC<{ avisos: Aviso[] }> = ({ avisos }) => {
  if (!avisos.length) return null
  const ordem = { ERRO: 0, AVISO: 1, CORRIGIDO: 2 }
  return (
    <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
      {[...avisos].sort((a, b) => ordem[a.severidade] - ordem[b.severidade]).map((a, i) => (
        <li key={i} className="flex items-start gap-2 text-[13px]">
          <span className={`tag ${CLASSE_SEVERIDADE[a.severidade]} shrink-0`}>{a.severidade}</span>
          <span><span className="font-mono text-[12px] text-[var(--color-neutral-600)]">{a.campo}</span> · {a.mensagem}</span>
        </li>
      ))}
    </ul>
  )
}

/** Busca de amostra pelo código (para os grupos do relatório de MEV). */
export const CampoAmostra: React.FC<{
  valor: AmostraCurta | null; aoEscolher: (a: AmostraCurta | null) => void; rotulo?: string
  /** texto inicial (ex.: a amostra lida do arquivo) */
  termoInicial?: string; aoDigitar?: (t: string) => void; projetoId?: string | null
}> = ({ valor, aoEscolher, rotulo = 'Amostra', termoInicial, aoDigitar, projetoId }) => {
  const [termo, setTermo] = useState(valor?.codigo ?? termoInicial ?? '')
  const [opcoes, setOpcoes] = useState<AmostraCurta[]>([])
  const [aberto, setAberto] = useState(false)
  const pedido = useRef(0)
  useEffect(() => setTermo(valor?.codigo ?? ''), [valor?.codigo])
  useEffect(() => {
    if (!aberto || termo.trim().length < 2) { setOpcoes([]); return }
    const meu = ++pedido.current
    const t = setTimeout(() => {
      buscarAmostras(termo, 20, projetoId).then((r) => { if (meu === pedido.current) setOpcoes(r) }).catch(() => setOpcoes([]))
    }, 250)
    return () => clearTimeout(t)
  }, [termo, aberto, projetoId])
  return (
    <div className="relative">
      <Input label={rotulo} value={termo} placeholder="Código da amostra"
        onFocus={() => setAberto(true)} onBlur={() => setTimeout(() => setAberto(false), 150)}
        onChange={(e) => { setTermo(e.target.value); aoDigitar?.(e.target.value); if (valor) aoEscolher(null) }} />
      <Search size={14} className="pointer-events-none absolute right-3 top-[34px] text-[var(--color-neutral-500)]" />
      {aberto && opcoes.length > 0 && (
        <ul className="absolute z-20 m-0 mt-1 max-h-[240px] w-full list-none overflow-auto rounded-[10px] border border-[var(--color-neutral-300)] bg-white p-1 shadow-lg">
          {opcoes.map((a) => (
            <li key={a.id}>
              <button type="button" className="w-full cursor-pointer rounded-[6px] px-2 py-1.5 text-left text-[13px] hover:bg-[var(--color-blue-50)]"
                onMouseDown={(e) => { e.preventDefault(); aoEscolher(a); setTermo(a.codigo); setAberto(false) }}>
                <strong>{a.codigo}</strong>
                <span className="text-[var(--color-neutral-600)]">{[a.projeto, a.litologia].filter(Boolean).map((x) => ` · ${x}`).join('')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/**
 * Para onde vai a análise: amostra do banco (busca com sugestões) ou "fora do banco" (só o nome + o projeto).
 * Com `sugestao` (a amostra lida do arquivo), já procura no banco e escolhe sozinha se o código bater.
 */
export const CampoAlvo: React.FC<{
  valor: Alvo | null; aoMudar: (a: Alvo | null) => void; sugestao?: string | null; rotulo?: string
}> = ({ valor, aoMudar, sugestao, rotulo = 'Amostra' }) => {
  const { empresaId, projetoId } = useContexto()
  const [fora, setFora] = useState(valor?.tipo === 'fora')
  const [texto, setTexto] = useState(valor ? (valor.tipo === 'amostra' ? valor.amostra.codigo : valor.rotulo) : sugestao ?? '')
  const [projeto, setProjeto] = useState<string>(valor?.tipo === 'fora' ? valor.projeto_id : projetoId ?? '')
  const [projetos, setProjetos] = useState<ProjetoCurto[]>([])

  useEffect(() => { if (fora && !projetos.length) projetosDaEmpresa(empresaId).then(setProjetos).catch(() => setProjetos([])) }, [fora, empresaId, projetos.length])
  // código do arquivo que bate com uma amostra do banco: escolhe sozinha
  useEffect(() => {
    if (valor || !sugestao?.trim()) return
    let vivo = true
    buscarAmostras(sugestao, 10).then((r) => {
      const igual = r.find((a) => chaveAmostra(a.codigo) === chaveAmostra(sugestao))
      if (vivo && igual) aoMudar({ tipo: 'amostra', amostra: igual })
    }).catch(() => undefined)
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sugestao])

  const nomeProjeto = (id: string) => { const p = projetos.find((x) => x.id === id); return p ? [p.codigo, p.nome].filter(Boolean).join(' · ') : null }
  const mudarFora = (rot: string, pid: string) => aoMudar(rot.trim() && pid ? { tipo: 'fora', rotulo: rot, projeto_id: pid, projeto: nomeProjeto(pid) } : null)

  return (
    <div className="flex flex-col gap-2">
      {!fora ? (
        <CampoAmostra rotulo={rotulo} valor={valor?.tipo === 'amostra' ? valor.amostra : null} termoInicial={texto} aoDigitar={setTexto}
          aoEscolher={(a) => aoMudar(a ? { tipo: 'amostra', amostra: a } : null)} />
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Input label={`${rotulo} (sem vínculo)`} value={texto} placeholder="Nome como no relatório"
            onChange={(e) => { setTexto(e.target.value); mudarFora(e.target.value, projeto) }} />
          <Select label="Projeto" value={projeto} onChange={(e) => { setProjeto(e.target.value); mudarFora(texto, e.target.value) }}>
            <option value="">— escolha —</option>
            {projetos.map((p) => <option key={p.id} value={p.id}>{[p.codigo, p.nome].filter(Boolean).join(' · ')}</option>)}
          </Select>
        </div>
      )}
      <label className="flex items-center gap-2 text-[12px] text-[var(--color-neutral-600)]">
        <input type="checkbox" checked={fora} onChange={(e) => {
          setFora(e.target.checked)
          if (e.target.checked) mudarFora(texto, projeto); else aoMudar(null)
        }} />
        Amostra fora do banco — gravar só com o nome
      </label>
    </div>
  )
}

/** Selo cinza das análises sem amostra do banco. */
export const SeloSemVinculo: React.FC = () => <span className="tag tag-neutral ml-1.5 align-middle" title="Análise sem amostra do banco: só o nome como veio no relatório">fora do banco</span>

export interface CamposEnsaio { momento: 'antes' | 'depois'; data_ensaio: string; responsavel: string }

/** Momento, data e responsável (comuns a DRX e MEV). */
export const LinhaCamposEnsaio: React.FC<{ valor: CamposEnsaio; aoMudar: (v: CamposEnsaio) => void; children?: React.ReactNode }> = ({ valor, aoMudar, children }) => (
  <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
    <Select label="Momento" value={valor.momento} onChange={(e) => aoMudar({ ...valor, momento: e.target.value as CamposEnsaio['momento'] })}>
      <option value="antes">antes (rocha original)</option>
      <option value="depois">depois (após o ensaio)</option>
    </Select>
    <Input label="Data do ensaio" type="date" value={valor.data_ensaio} onChange={(e) => aoMudar({ ...valor, data_ensaio: e.target.value })} />
    <Input label="Responsável" value={valor.responsavel} onChange={(e) => aoMudar({ ...valor, responsavel: e.target.value })} />
    {children}
  </div>
)

/** Data de "2024-03-05T10:22:00" ou "05/03/2024" -> "2024-03-05" (para o input de data). */
export function dataParaInput(v: string | null | undefined): string {
  if (!v) return ''
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(v)
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(v)
  return br ? `${br[3]}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}` : ''
}

export const lerArquivo = async (f: File) => ({ nome: f.name, dados: new Uint8Array(await f.arrayBuffer()) })
