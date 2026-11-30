// REATIVIDADE › RDA › Séries: importar as planilhas de séries que o laboratório já usa
// ("Resultados DD - média e desvio" e "calculo dissertação"). Mostra o que foi lido, confere com o banco
// (cada disco tem amostra? já tem ensaio? de que rocha?) e recalcula Sc e D antes de gravar.
import React, { useMemo, useRef, useState } from 'react'
import { FileSpreadsheet, Save, Upload } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { lerArquivoBruto } from '../../../importador/lerArquivo'
import { calcularSerie } from '../../../reatividade/calculoRda'
import { lerResultadosRda, type ResultadosLidos, type SeriePlanilha } from '../../../reatividade/lerResultadosRda'
import { gravarResultadosRda, type ResultadoImportacao } from '../../../reatividade/gravarResultadosRda'
import type { SistemaAcido } from '../../../tipos/banco'
import { mensagemErro } from '../../../utils/formatacao'
import { Alert, Badge, Button, Card } from '../../UI'
import { ListaAvisos } from './comum'
import { cient, num } from './numeros'

interface NoBanco { codigo: string; litologia: string | null; ensaios: { rotacao_rpm: number | null; id_sistema: string | null; taxa: number | null; doBoletim: boolean }[] }
interface Escolha { marcada: boolean; nome: string; id_sistema: string; gravarSerie: boolean }

const ROCHA: Record<string, RegExp> = { SD: /dolom/i, IL: /indiana|limest|calc/i, COQ: /coquin/i }

export const ImportarResultadosRda: React.FC<{ sistemas: SistemaAcido[]; aoGravar: () => void }> = ({ sistemas, aoGravar }) => {
  const arquivoRef = useRef<HTMLInputElement>(null)
  const [arquivo, setArquivo] = useState<string>('')
  const [lido, setLido] = useState<ResultadosLidos | null>(null)
  const [banco, setBanco] = useState<Map<string, NoBanco>>(new Map())
  const [escolhas, setEscolhas] = useState<Record<number, Escolha>>({})
  const [ocupado, setOcupado] = useState(false)
  const [msg, setMsg] = useState<{ tipo: 'erro' | 'sucesso' | 'info'; texto: string } | null>(null)
  const [relatorio, setRelatorio] = useState<ResultadoImportacao | null>(null)

  async function abrir(a: File) {
    setMsg(null); setRelatorio(null); setOcupado(true)
    try {
      const r = lerResultadosRda(await lerArquivoBruto(a))
      if (!r.series.length) throw new Error('não encontrei séries (blocos "100 rpm" com códigos de discos, ou a aba "Calculo TR & De")')
      const codigos = [...new Set(r.series.flatMap((s) => s.discos.map((d) => d.codigo)))]
      const [{ data: ams, error: e1 }, { data: ens, error: e2 }] = await Promise.all([
        supabase.from('v_amostras').select('codigo, litologia').in('codigo', codigos),
        supabase.from('v_analise_rda').select('amostra, rotacao_rpm, id_sistema, taxa_reacao_mol_cm2_s, taxa_calculada').in('amostra', codigos),
      ])
      if (e1 || e2) throw new Error((e1 ?? e2)!.message)
      const mapa = new Map<string, NoBanco>()
      for (const x of (ams ?? []) as { codigo: string; litologia: string | null }[]) mapa.set(x.codigo.toUpperCase(), { codigo: x.codigo, litologia: x.litologia, ensaios: [] })
      for (const x of (ens ?? []) as { amostra: string; rotacao_rpm: number | null; id_sistema: string | null; taxa_reacao_mol_cm2_s: number | null; taxa_calculada: boolean | null }[]) {
        mapa.get(x.amostra.toUpperCase())?.ensaios.push({ rotacao_rpm: x.rotacao_rpm == null ? null : Number(x.rotacao_rpm), id_sistema: x.id_sistema,
          taxa: x.taxa_reacao_mol_cm2_s, doBoletim: x.taxa_calculada === true && x.taxa_reacao_mol_cm2_s != null })
      }
      setBanco(mapa)
      // sistema padrão: o que os ensaios desses discos já têm (o mais comum)
      const esc: Record<number, Escolha> = {}
      r.series.forEach((s, i) => {
        const ids = s.discos.flatMap((d) => mapa.get(d.codigo)?.ensaios.map((e) => e.id_sistema) ?? []).filter(Boolean) as string[]
        const comum = [...new Set(ids)].sort((a, b) => ids.filter((x) => x === b).length - ids.filter((x) => x === a).length)[0] ?? ''
        esc[i] = { marcada: true, nome: s.nome, id_sistema: comum, gravarSerie: !!(s.c0_mol_cm3 && s.viscosidade_cm2_s) }
      })
      setEscolhas(esc); setLido(r); setArquivo(a.name)
    } catch (e) {
      setLido(null); setMsg({ tipo: 'erro', texto: `Não foi possível ler a planilha: ${mensagemErro(e)}` })
    } finally { setOcupado(false) }
  }

  const recalculo = useMemo(() => (lido?.series ?? []).map((s) => {
    const ds = s.discos.filter((d) => d.taxa != null).map((d) => ({ codigo: d.codigo, rotacao_rpm: d.rotacao_rpm, taxa_reacao: d.taxa! }))
    return s.c0_mol_cm3 && s.viscosidade_cm2_s && ds.length
      ? calcularSerie({ discos: ds, c0_mol_cm3: s.c0_mol_cm3, viscosidade_cm2_s: s.viscosidade_cm2_s, diametro_cm: 3.81, modoOmega: 'planilha' })
      : null
  }), [lido])

  function avisosDaSerie(s: SeriePlanilha) {
    const out: { severidade: 'ERRO' | 'AVISO'; mensagem: string }[] = []
    const re = s.sigla ? ROCHA[s.sigla] : undefined
    for (const d of s.discos) {
      const b = banco.get(d.codigo)
      if (!b) out.push({ severidade: 'AVISO', mensagem: `${d.codigo}: não está no banco de amostras (será ignorado).` })
      else if (re && b.litologia && !re.test(b.litologia)) out.push({ severidade: 'AVISO', mensagem: `${d.codigo}: a aba é ${s.sigla}, mas o disco está cadastrado como ${b.litologia}.` })
      const outraRot = b?.ensaios.find((e) => e.rotacao_rpm != null && e.rotacao_rpm !== d.rotacao_rpm)
      if (b && outraRot && !b.ensaios.some((e) => e.rotacao_rpm === d.rotacao_rpm))
        out.push({ severidade: 'AVISO', mensagem: `${d.codigo}: no banco o ensaio está a ${outraRot.rotacao_rpm} rpm; a planilha diz ${d.rotacao_rpm} rpm (será criado outro ensaio).` })
    }
    return out
  }

  async function gravar() {
    if (!lido) return
    const sel = lido.series.map((s, i) => ({ s, e: escolhas[i] })).filter((x) => x.e?.marcada)
    if (!sel.length) return
    setOcupado(true); setMsg(null)
    try {
      const r = await gravarResultadosRda(supabase, sel.map(({ s, e }) => ({ serie: s, id_sistema: e.id_sistema || null, nome: e.nome, gravarSerie: e.gravarSerie })), arquivo)
      setRelatorio(r)
      const ok = r.linhas.filter((l) => l.situacao === 'atualizado' || l.situacao === 'criado').length
      const erros = r.linhas.filter((l) => l.situacao === 'erro').length + r.series.filter((s) => s.erro).length
      setMsg({ tipo: erros ? 'erro' : 'sucesso', texto: `${ok} disco(s) gravados em ${sel.length} série(s)${erros ? `, ${erros} erro(s): veja o relatório` : ''}.` })
      aoGravar()
    } catch (e) { setMsg({ tipo: 'erro', texto: mensagemErro(e) }) } finally { setOcupado(false) }
  }

  const muda = (i: number, p: Partial<Escolha>) => setEscolhas((x) => ({ ...x, [i]: { ...x[i], ...p } }))

  return (
    <Card titulo="Importar planilha de séries" icone={<FileSpreadsheet size={18} />}
      subtitulo={'"Resultados DD - média e desvio" (uma aba por série + "Coef. dif.") ou "calculo dissertação" ("Calculo TR & De")'}
      acoes={<>
        <input ref={arquivoRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={(e) => { const a = e.target.files?.[0]; if (a) void abrir(a); e.target.value = '' }} />
        <Button size="sm" variant="blue" icon={<Upload size={14} />} loading={ocupado && !lido} onClick={() => arquivoRef.current?.click()}>Escolher planilha</Button>
      </>}>
      {msg && <div className="mb-4"><Alert tipo={msg.tipo} mensagem={msg.texto} onClose={() => setMsg(null)} /></div>}
      {!lido ? (
        <p className="m-0 text-[13px] text-[var(--color-neutral-600)]">
          Cada disco vai para o ensaio de RDA da própria amostra (o da mesma rotação, que veio do controle). Discos que já têm boletim gravado
          ficam com o resultado do boletim; a planilha só é comparada.
        </p>
      ) : (
        <div className="space-y-6">
          <p className="m-0 text-[13px] text-[var(--color-neutral-700)]">
            <strong>{arquivo}</strong> · {lido.formato === 'dissertacao' ? 'planilha da dissertação' : 'planilha de resultados (média e desvio)'} · {lido.series.length} série(s)
          </p>
          <ListaAvisos avisos={lido.problemas} />
          {lido.series.map((s, i) => {
            const e = escolhas[i]
            const rc = recalculo[i]
            const difD = rc?.d_cm2_s && s.planilha.d_cm2_s ? Math.abs(rc.d_cm2_s - s.planilha.d_cm2_s) / s.planilha.d_cm2_s : null
            return (
              <div key={i} className={`rounded-[10px] border p-4 ${e?.marcada ? 'border-[var(--color-blue-200,#bfd3f2)]' : 'border-[var(--color-neutral-300)] opacity-60'}`}>
                <div className="flex flex-wrap items-end gap-4">
                  <label className="flex items-center gap-2 text-[13px] font-bold text-[var(--color-blue-800)]">
                    <input type="checkbox" checked={!!e?.marcada} onChange={(x) => muda(i, { marcada: x.target.checked })} /> aba "{s.aba}"
                  </label>
                  <label className="field w-48"><span className="rotulo">Série</span>
                    <input className="input" value={e?.nome ?? ''} onChange={(x) => muda(i, { nome: x.target.value })} /></label>
                  <label className="field w-72"><span className="rotulo">Sistema ácido</span>
                    <select className="input" value={e?.id_sistema ?? ''} onChange={(x) => muda(i, { id_sistema: x.target.value })}>
                      <option value="">—</option>
                      {sistemas.map((x) => <option key={x.id_sistema} value={x.id_sistema}>{x.id_sistema} · {x.nome_sistema}</option>)}
                    </select></label>
                  <label className="flex items-center gap-2 text-[13px]">
                    <input type="checkbox" checked={!!e?.gravarSerie} disabled={!(s.c0_mol_cm3 && s.viscosidade_cm2_s)} onChange={(x) => muda(i, { gravarSerie: x.target.checked })} />
                    calcular e gravar a série (Sc, D)
                  </label>
                </div>
                <p className="m-0 mt-2 text-[12px] text-[var(--color-neutral-600)]">
                  C₀ = {s.c0_mol_cm3 != null ? `${cient(s.c0_mol_cm3, 4)} mol/cm³` : '—'} · ν = {s.viscosidade_cm2_s != null ? `${num(s.viscosidade_cm2_s, 6)} cm²/s` : '—'}
                  {s.fonte_constantes ? ` (${s.fonte_constantes})` : ''} · T = {num(s.temperatura_c, 0)} °C
                </p>
                <div className="-mx-4 mt-3 overflow-x-auto px-4">
                  <table className="table text-[13px]">
                    <thead><tr><th>Disco</th><th>No banco</th><th className="text-right">Rotação</th><th className="text-right">TR planilha (mol/cm²·s)</th><th className="text-right">Pontos [H⁺]</th><th className="text-right">R² [H⁺] × t</th><th>Vai para</th></tr></thead>
                    <tbody>
                      {s.discos.map((d) => {
                        const b = banco.get(d.codigo)
                        const ens = b?.ensaios.find((x) => x.rotacao_rpm === d.rotacao_rpm)
                        return (
                          <tr key={d.codigo + d.rotacao_rpm}>
                            <td className="font-bold text-[var(--color-red)]">{d.codigo}</td>
                            <td>{b ? b.litologia ?? '—' : <Badge variant="red">não cadastrado</Badge>}</td>
                            <td className="text-right tabular-nums">{d.rotacao_rpm}</td>
                            <td className="text-right font-mono text-[12px]">{cient(d.taxa)}</td>
                            <td className="text-right tabular-nums">{d.tempos_s.length || '—'}</td>
                            <td className="text-right tabular-nums">{num(d.r2_h, 3)}</td>
                            <td className="text-[12px]">{!b ? 'ignorado' : ens?.doBoletim ? `mantém o boletim (${cient(ens.taxa)})` : ens ? 'atualiza o ensaio do controle' : 'cria o ensaio'}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                {rc && (
                  <p className="m-0 mt-3 text-[13px]">
                    <strong>Recalculado:</strong> slope {cient(rc.slope)} · Sc {num(rc.sc, 1)} · D {cient(rc.d_cm2_s)} cm²/s · R² {num(rc.r2, 3)}
                    {s.planilha.sc != null && <> · <span className={difD != null && difD > 0.001 ? 'font-semibold text-[var(--color-red-700)]' : ''}>
                      planilha: Sc {num(s.planilha.sc, 1)} · D {cient(s.planilha.d_cm2_s)}{difD != null ? ` (${num(100 * difD, 2)} %)` : ''}</span></>}
                  </p>
                )}
                <div className="mt-2"><ListaAvisos avisos={[...avisosDaSerie(s), ...(rc?.avisos ?? [])]} /></div>
              </div>
            )
          })}
          <div className="flex justify-end">
            <Button icon={<Save size={15} />} loading={ocupado} onClick={() => void gravar()}
              disabled={!Object.values(escolhas).some((e) => e.marcada)}>Gravar séries marcadas</Button>
          </div>
          {relatorio && (
            <div className="-mx-6 overflow-x-auto px-6">
              <table className="table text-[13px]">
                <thead><tr><th>Série</th><th>Disco</th><th className="text-right">Rotação</th><th>Situação</th><th>Detalhe</th></tr></thead>
                <tbody>
                  {relatorio.linhas.map((l, i) => (
                    <tr key={i}><td>{l.serie}</td><td className="font-bold">{l.codigo}</td><td className="text-right">{l.rotacao_rpm}</td>
                      <td className={l.situacao === 'erro' ? 'text-[var(--color-red-700)]' : ''}>{l.situacao}</td><td className="text-[12px]">{l.detalhe}</td></tr>
                  ))}
                  {relatorio.series.map((s) => (
                    <tr key={s.nome}><td>{s.nome}</td><td colSpan={3}>{s.erro ? <span className="text-[var(--color-red-700)]">série: {s.erro}</span> : 'série gravada'}</td>
                      <td className="text-[12px]">{s.sc != null ? `Sc ${num(s.sc, 1)} · D ${cient(s.d_cm2_s)} cm²/s` : ''}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Card>
  )
}
