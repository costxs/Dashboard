// "Importar DRX": arquivos do X'Pert/HighScore -> prévia -> gravar (gravarDrx).
// Na ficha da amostra, grava nela (amostraId). Na página DRX / MEV, a amostra é escolhida depois de ler os arquivos
// (já sugerida pelo nome do arquivo), e pode ficar fora do banco: só o nome + o projeto (migração 033).
import React, { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, FileText, Save, Trash2, X } from 'lucide-react'
import { lerDrx, codigoNoNome, type FaseDrx, type ResultadoDrx } from '../../drxmev/lerDrx'
import { gravarDrx } from '../../drxmev/gravarDrxMev'
import { chaveCodigo, destinoDoAlvo, excluirAnalise, nomeDoAlvo, type Alvo } from '../../drxmev/servico'
import { supabase } from '../../lib/supabase'
import { listarDrxDaAmostra, type AnaliseDrxV } from '../../visualizacao/servicos/drxmev'
import { useConsulta } from '../../visualizacao/hooks/useConsulta'
import { CORES_FASES, GraficoDifratograma, resolvedorDeFase } from '../../visualizacao/components/charts/GraficoDifratograma'
import { confirmar } from '../Confirmar'
import { Alert, Button, Card, Input, Select } from '../UI'
import { fmt, fmtData, mensagemErro, paraNumero } from '../../utils/formatacao'
import { AreaArquivos, CampoAlvo, dataParaInput, LinhaCamposEnsaio, ListaAvisos, lerArquivo, type CamposEnsaio } from './comum'

type Metodo = 'semiquantitativo' | 'qualitativo' | 'Rietveld'
const BANCOS: FaseDrx['banco'][] = ['ICDD', 'COD', 'ICSD']

export const ImportarDrx: React.FC<{ amostraId?: string; codigo?: string; aoGravar: (alvo: Alvo) => void }> = ({ amostraId, codigo: codigoFixo, aoGravar }) => {
  const fixo = !!amostraId
  const [alvo, setAlvo] = useState<Alvo | null>(amostraId ? { tipo: 'amostra', amostra: { id: amostraId, codigo: codigoFixo ?? '', litologia: null, projeto: null } } : null)
  const codigo = alvo ? nomeDoAlvo(alvo) : ''
  const idAmostra = alvo?.tipo === 'amostra' ? alvo.amostra.id : null
  const [arquivos, setArquivos] = useState<File[]>([])
  const [r, setR] = useState<ResultadoDrx | null>(null)
  const [lendo, setLendo] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [sucesso, setSucesso] = useState<string | null>(null)
  const [gravando, setGravando] = useState(false)
  const [campos, setCampos] = useState<CamposEnsaio>({ momento: 'antes', data_ensaio: '', responsavel: '' })
  const [metodo, setMetodo] = useState<Metodo>('semiquantitativo')
  const [bancoRef, setBancoRef] = useState('')
  const [verPicos, setVerPicos] = useState(false)
  const lista = useConsulta(() => (idAmostra ? listarDrxDaAmostra(idAmostra) : Promise.resolve([])), [idAmostra])

  const ler = async (novos: File[]) => {
    const todos = [...arquivos, ...novos.filter((n) => !arquivos.some((a) => a.name === n.name && a.size === n.size))]
    setArquivos(todos); setErro(null); setSucesso(null); setLendo(true)
    try {
      const res = await lerDrx(await Promise.all(todos.map(lerArquivo)))
      setR(res)
      setMetodo(res.fases.some((f) => f.semiquant_pct != null) ? 'semiquantitativo' : 'qualitativo')
      setCampos((c) => ({ ...c, data_ensaio: c.data_ensaio || dataParaInput(res.parametros.data_medicao) }))
      setBancoRef((b) => b || [...new Set(res.fases.map((f) => f.banco).filter(Boolean))].join(' + '))
    } catch (e) {
      setErro(`Não consegui ler os arquivos: ${mensagemErro(e)}`); setR(null)
    } finally { setLendo(false) }
  }
  const limpar = () => { setArquivos([]); setR(null); setErro(null); setVerPicos(false) }
  const tirarArquivo = (nome: string) => {
    const resto = arquivos.filter((a) => a.name !== nome)
    setArquivos([]); setR(null)
    if (resto.length) void ler(resto)
  }

  // amostra dos arquivos diferente da amostra aberta
  const outrasAmostras = useMemo(() => {
    if (!r || !fixo) return []
    const c = new Set<string>()
    if (r.parametros.amostra) c.add(chaveCodigo(r.parametros.amostra))
    arquivos.forEach((a) => { const k = codigoNoNome(a.name); if (k) c.add(chaveCodigo(k)) })
    return [...c].filter((k) => k !== chaveCodigo(codigo))
  }, [r, arquivos, codigo, fixo])

  const mudarFase = (i: number, campo: Partial<FaseDrx>) => setR((x) => x && ({ ...x, fases: x.fases.map((f, k) => (k === i ? { ...f, ...campo } : f)) }))
  const coresFases = useMemo(() => new Map((r?.fases ?? []).map((f, i) => [f.mineral, CORES_FASES[i % CORES_FASES.length]])), [r?.fases])
  const resolverFase = useMemo(() => resolvedorDeFase(r?.fases ?? []), [r?.fases])
  const soma = (r?.fases ?? []).reduce((s, f) => s + (f.semiquant_pct ?? 0), 0)
  const temErro = !!r?.problemas.some((p) => p.severidade === 'ERRO')

  const gravar = async () => {
    if (!r || !alvo) return
    if (outrasAmostras.length && !(await confirmar(
      `Os arquivos parecem ser da amostra ${outrasAmostras.join(', ')}, não de ${codigo}. Gravar mesmo assim em ${codigo}?`,
      { titulo: 'Amostra diferente', textoSim: 'Gravar em ' + codigo }))) return
    setGravando(true); setErro(null); setSucesso(null)
    try {
      const g = await gravarDrx(supabase, {
        ...destinoDoAlvo(alvo), resultado: r, momento: campos.momento, data_ensaio: campos.data_ensaio || null,
        responsavel: campos.responsavel.trim() || null, metodo, banco_referencia: bancoRef.trim() || null,
        originais: arquivos.map((f) => ({ nome: f.name, dados: f, mime: f.type || undefined })),
      })
      const partes = [`${r.fases.length} fase${r.fases.length === 1 ? '' : 's'}`, `${r.picos.length} picos`,
        g.n_pontos ? `difratograma com ${g.n_pontos.toLocaleString('pt-BR')} pontos` : 'sem difratograma']
      setSucesso(`DRX gravado em ${codigo}${alvo.tipo === 'fora' ? ' (fora do banco)' : ''}: ${partes.join(', ')}${g.fichas_novas ? ` (${g.fichas_novas} ficha${g.fichas_novas > 1 ? 's' : ''} nova${g.fichas_novas > 1 ? 's' : ''} no catálogo)` : ''}.`)
      limpar(); lista.recarregar(); aoGravar(alvo)
    } catch (e) { setErro(mensagemErro(e)) } finally { setGravando(false) }
  }

  const excluir = async (a: AnaliseDrxV) => {
    if (!(await confirmar(`Excluir o DRX de ${fmtData(a.data_ensaio)} (${a.momento ?? 'sem momento'})? Saem também as fases, os picos, o difratograma e os arquivos enviados.`,
      { titulo: 'Excluir DRX', textoSim: 'Excluir' }))) return
    try { await excluirAnalise('analise_drx', a.id); lista.recarregar(); if (alvo) aoGravar(alvo) } catch (e) { setErro(mensagemErro(e)) }
  }

  const p = r?.parametros
  return (
    <Card titulo="Importar DRX" subtitulo="Arquivos do X'Pert e do HighScore: .xrdml, Peak List, Pattern List e relatório (Word, Excel, CSV ou PDF)">
      <div className="flex flex-col gap-5">
        {erro && <Alert tipo="erro" mensagem={erro} onClose={() => setErro(null)} />}
        {sucesso && <Alert tipo="sucesso" mensagem={sucesso} onClose={() => setSucesso(null)} />}

        <AreaArquivos titulo="Arraste os arquivos do DRX aqui ou clique para escolher" aceita=".xrdml,.xml,.csv,.txt,.xlsx,.xls,.docx,.pdf,.asc,.xy"
          dica="Pode mandar vários de uma vez: o difratograma (.xrdml), a lista de picos e o relatório com as fases." aoEscolher={(f) => void ler(f)} desabilitado={lendo || gravando} />
        {lendo && <p className="m-0 text-[13px] text-[var(--color-neutral-600)]">Lendo os arquivos…</p>}

        {r && (
          <>
            <div className="flex flex-col gap-2">
              {r.arquivos.map((a) => (
                <div key={a.nome} className="flex items-center gap-2 text-[13px]">
                  <FileText size={14} className="text-[var(--color-blue)]" />
                  <strong>{a.nome}</strong>
                  <span className="text-[var(--color-neutral-600)]">{a.conteudo.length ? a.conteudo.join(' · ') : 'nada reconhecido'}</span>
                  <button type="button" className="btn-icone ml-auto" title="Tirar este arquivo" onClick={() => tirarArquivo(a.nome)}><X size={14} /></button>
                </div>
              ))}
            </div>
            {outrasAmostras.length > 0 && (
              <div className="aviso aviso-info">Os arquivos indicam a amostra <strong>{outrasAmostras.join(', ')}</strong>, mas a ficha aberta é <strong>{codigo}</strong>. Confira antes de gravar.</div>
            )}
            <ListaAvisos avisos={r.problemas} />
            {!fixo && (
              <div className="max-w-[560px]">
                <CampoAlvo valor={alvo} aoMudar={setAlvo} sugestao={r.parametros.amostra ?? (arquivos[0] ? codigoNoNome(arquivos[0].name) : null)} />
              </div>
            )}

            {p && (
              <div className="grid grid-cols-2 gap-3 rounded-[10px] bg-[var(--color-neutral-100)] p-4 text-[13px] md:grid-cols-4">
                <div><span className="rotulo">Ânodo / λ</span><div>{p.anodo ?? '—'}{p.kalpha1_angstrom != null ? ` · ${fmt(p.kalpha1_angstrom, 5)} Å` : ''}</div></div>
                <div><span className="rotulo">Tensão / corrente</span><div>{p.tensao_kv != null ? `${fmt(p.tensao_kv, 0)} kV` : '—'}{p.corrente_ma != null ? ` · ${fmt(p.corrente_ma, 0)} mA` : ''}</div></div>
                <div><span className="rotulo">Faixa / passo</span><div>{p.inicio_2theta != null ? `${fmt(p.inicio_2theta, 2)}–${fmt(p.fim_2theta, 2)}°` : '—'}{p.passo_2theta != null ? ` · ${fmt(p.passo_2theta, 4)}°` : ''}</div></div>
                <div><span className="rotulo">Tempo por passo</span><div>{p.tempo_passo_s != null ? `${fmt(p.tempo_passo_s, 2)} s` : '—'}</div></div>
                <div><span className="rotulo">Varredura</span><div>{p.tipo_varredura ?? '—'}</div></div>
                <div><span className="rotulo">Equipamento</span><div>{p.equipamento ?? '—'}</div></div>
                <div><span className="rotulo">Software</span><div>{p.software ?? '—'}</div></div>
                <div><span className="rotulo">Amostra no arquivo / data</span><div>{p.amostra ?? '—'} · {fmtData(p.data_medicao)}</div></div>
              </div>
            )}

            {(r.difratograma || r.picos.length > 0) && (
              <GraficoDifratograma curva={r.difratograma} picos={r.picos} coresFases={coresFases} resolverFase={resolverFase} altura={320} />
            )}

            {r.fases.length > 0 && (
              <div className="overflow-x-auto">
                <table className="table">
                  <thead><tr><th>Mineral</th><th>Nome no HighScore</th><th>Ficha</th><th>Banco</th><th>Fórmula</th><th className="text-right">Score</th><th className="text-right">%</th></tr></thead>
                  <tbody>
                    {r.fases.map((f, i) => (
                      <tr key={`${f.ref_code ?? f.nome_original}-${i}-${arquivos.length}`}>
                        <td><span className="mr-2 inline-block h-[10px] w-[10px] rounded-sm" style={{ background: coresFases.get(f.mineral) }} />
                          <input className="input inline-block !w-[150px] !py-1" value={f.mineral} aria-label="Mineral" onChange={(e) => mudarFase(i, { mineral: e.target.value })} /></td>
                        <td>{f.nome_original}</td>
                        <td className="font-mono text-[12px]">{f.ref_code ?? '—'}</td>
                        <td>
                          <select className="input !w-[96px] !py-1" value={f.banco ?? ''} aria-label="Banco da ficha"
                            onChange={(e) => mudarFase(i, { banco: (e.target.value || null) as FaseDrx['banco'] })}>
                            <option value="">—</option>
                            {BANCOS.map((b) => <option key={b!} value={b!}>{b}</option>)}
                          </select>
                        </td>
                        <td className="text-[12px]">{f.formula ?? '—'}</td>
                        <td className="text-right tabular-nums">{fmt(f.score, 0)}</td>
                        <td className="text-right">
                          <input className="input !w-[76px] !py-1 text-right" defaultValue={f.semiquant_pct == null ? '' : String(f.semiquant_pct).replace('.', ',')} aria-label="Teor (%)"
                            onBlur={(e) => { const v = paraNumero(e.target.value); mudarFase(i, { semiquant_pct: v == null || Number.isNaN(v) ? null : v }) }} />
                        </td>
                      </tr>
                    ))}
                    {soma > 0 && (
                      <tr><td colSpan={6} className="font-semibold">Soma</td>
                        <td className={`text-right font-semibold tabular-nums ${Math.abs(soma - 100) > 1 ? 'text-[var(--color-red-700)]' : ''}`}>{fmt(soma, 1)}</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {r.picos.length > 0 && (
              <div>
                <button type="button" className="flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[13px] font-semibold text-[var(--color-blue-800)]" onClick={() => setVerPicos((v) => !v)}>
                  {verPicos ? <ChevronDown size={14} /> : <ChevronRight size={14} />} Picos ({r.picos.length})
                </button>
                {verPicos && (
                  <div className="mt-2 max-h-[320px] overflow-auto">
                    <table className="table">
                      <thead><tr><th className="text-right">2θ (°)</th><th className="text-right">d (Å)</th><th className="text-right">Altura (cts)</th><th className="text-right">FWHM (°)</th><th className="text-right">I rel. (%)</th><th>Fase</th></tr></thead>
                      <tbody>
                        {r.picos.map((pk, i) => (
                          <tr key={i}>
                            <td className="text-right tabular-nums">{fmt(pk.pos_2theta, 3)}</td><td className="text-right tabular-nums">{fmt(pk.d_angstrom, 4)}</td>
                            <td className="text-right tabular-nums">{fmt(pk.altura_cts, 1)}</td><td className="text-right tabular-nums">{fmt(pk.fwhm_2theta, 4)}</td>
                            <td className="text-right tabular-nums">{fmt(pk.int_rel_pct, 1)}</td><td>{pk.fase ?? '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            <LinhaCamposEnsaio valor={campos} aoMudar={setCampos}>
              <Select label="Método" value={metodo} onChange={(e) => setMetodo(e.target.value as Metodo)}>
                <option value="semiquantitativo">semiquantitativo</option>
                <option value="qualitativo">qualitativo</option>
                <option value="Rietveld">Rietveld</option>
              </Select>
            </LinhaCamposEnsaio>
            <Input label="Banco de referência" value={bancoRef} placeholder="ex.: ICDD PDF-4+ 2024, COD" onChange={(e) => setBancoRef(e.target.value)} />

            <div className="flex flex-wrap items-center gap-2">
              <Button icon={<Save size={15} />} loading={gravando} disabled={temErro || !alvo} onClick={() => void gravar()}>Gravar DRX{alvo && !fixo ? ` em ${codigo}` : ''}</Button>
              <Button variant="secondary" onClick={limpar} disabled={gravando}>Descartar</Button>
              {temErro && <span className="text-[13px] text-[var(--color-red-700)]">Corrija os erros acima antes de gravar.</span>}
              {!temErro && !alvo && <span className="text-[13px] text-[var(--color-neutral-600)]">Escolha a amostra (ou marque "fora do banco").</span>}
            </div>
          </>
        )}

        {!!lista.dados?.length && (
          <div>
            <h3 className="m-0 mb-2 text-[14px] font-bold text-[var(--color-blue-800)]">Análises de DRX desta amostra</h3>
            <table className="table">
              <thead><tr><th>Data</th><th>Momento</th><th>Método</th><th>Fases</th><th /></tr></thead>
              <tbody>
                {lista.dados.map((a) => (
                  <tr key={a.id}>
                    <td>{fmtData(a.data_ensaio)}</td><td>{a.momento ?? '—'}</td><td>{a.metodo ?? '—'}</td>
                    <td>{a.fases.map((f) => (f.pct != null ? `${f.mineral} ${fmt(f.pct, 1)}%` : f.mineral)).join(' · ') || '—'}</td>
                    <td className="text-right"><button type="button" className="btn-icone perigo" title="Excluir este DRX" onClick={() => void excluir(a)}><Trash2 size={15} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {lista.erro && <Alert tipo="erro" mensagem={lista.erro} />}
      </div>
    </Card>
  )
}
