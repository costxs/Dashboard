// Cadastro manual de DRX: quando não há os arquivos do HighScore (laudo de terceiro, valores de artigo, digitação).
// Monta um ResultadoDrx e grava pelo mesmo caminho da importação (gravarDrx), então as fichas novas entram no catálogo.
import React, { useMemo, useState } from 'react'
import { Plus, Save, Trash2 } from 'lucide-react'
import { gravarDrx } from '../../drxmev/gravarDrxMev'
import { bancoDaFicha, LAMBDA_KALPHA1, lerDrx, parametrosVazios, type FaseDrx, type ResultadoDrx } from '../../drxmev/lerDrx'
import { listarFichas, destinoDoAlvo, nomeDoAlvo, type Alvo } from '../../drxmev/servico'
import { supabase } from '../../lib/supabase'
import { useConsulta } from '../../visualizacao/hooks/useConsulta'
import { Alert, Button, Card, Input, Select, Textarea } from '../UI'
import { fmt, mensagemErro, paraNumero } from '../../utils/formatacao'
import { AreaArquivos, LinhaCamposEnsaio, lerArquivo, type CamposEnsaio } from './comum'

interface LinhaFase { ref_code: string; mineral: string; formula: string; pct: string; banco: FaseDrx['banco'] }
const linhaVazia = (): LinhaFase => ({ ref_code: '', mineral: '', formula: '', pct: '', banco: null })
type Metodo = 'semiquantitativo' | 'qualitativo' | 'Rietveld'

export const CadastroDrx: React.FC<{ alvo: Alvo; aoGravar: () => void }> = ({ alvo, aoGravar }) => {
  const codigo = nomeDoAlvo(alvo)
  const fichas = useConsulta(() => listarFichas(), [])
  const [campos, setCampos] = useState<CamposEnsaio>({ momento: 'antes', data_ensaio: '', responsavel: '' })
  const [metodo, setMetodo] = useState<Metodo>('semiquantitativo')
  const [bancoRef, setBancoRef] = useState('')
  const [obs, setObs] = useState('')
  const [cond, setCond] = useState({ anodo: 'Co', tensao_kv: '', corrente_ma: '', inicio: '', fim: '', passo: '', equipamento: '' })
  const [fases, setFases] = useState<LinhaFase[]>([linhaVazia()])
  const [anexos, setAnexos] = useState<File[]>([])
  const [curva, setCurva] = useState<ResultadoDrx['difratograma']>(null)
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [sucesso, setSucesso] = useState<string | null>(null)
  const porCodigo = useMemo(() => new Map((fichas.dados ?? []).map((f) => [f.ref_code, f])), [fichas.dados])

  const mudarFase = (i: number, m: Partial<LinhaFase>) => setFases((fs) => fs.map((f, k) => {
    if (k !== i) return f
    const nova = { ...f, ...m }
    // código de uma ficha do catálogo: preenche mineral, fórmula e banco
    const ficha = m.ref_code != null ? porCodigo.get(m.ref_code.trim()) : undefined
    if (ficha) return { ...nova, mineral: nova.mineral || ficha.mineral, formula: nova.formula || (ficha.formula ?? ''), banco: (ficha.banco as FaseDrx['banco']) ?? bancoDaFicha(ficha.ref_code) }
    if (m.ref_code != null) return { ...nova, banco: nova.banco ?? bancoDaFicha(m.ref_code.trim()) }
    return nova
  }))
  const soma = fases.reduce((s, f) => s + (Number(paraNumero(f.pct)) || 0), 0)

  // anexos: um difratograma (.xrdml, .xy, .csv) vira a curva; todos ficam guardados como originais
  const anexar = async (novos: File[]) => {
    const todos = [...anexos, ...novos]
    setAnexos(todos); setErro(null)
    const curvas = todos.filter((f) => /\.(xrdml|xy|asc|csv|txt)$/i.test(f.name))
    if (!curvas.length) { setCurva(null); return }
    try {
      const r = await lerDrx(await Promise.all(curvas.map(lerArquivo)))
      setCurva(r.difratograma)
      const p = r.parametros
      setCond((c) => ({
        anodo: p.anodo ?? c.anodo, tensao_kv: c.tensao_kv || (p.tensao_kv != null ? String(p.tensao_kv) : ''), corrente_ma: c.corrente_ma || (p.corrente_ma != null ? String(p.corrente_ma) : ''),
        inicio: c.inicio || (p.inicio_2theta != null ? String(p.inicio_2theta).replace('.', ',') : ''), fim: c.fim || (p.fim_2theta != null ? String(p.fim_2theta).replace('.', ',') : ''),
        passo: c.passo || (p.passo_2theta != null ? String(p.passo_2theta).replace('.', ',') : ''), equipamento: c.equipamento || (p.equipamento ?? ''),
      }))
    } catch (e) { setErro(`Não consegui ler o difratograma: ${mensagemErro(e)}`) }
  }

  const gravar = async () => {
    const validas = fases.filter((f) => f.mineral.trim())
    const pcts = validas.map((f) => paraNumero(f.pct))
    if (pcts.some((v) => v != null && (Number.isNaN(v) || v < 0 || v > 100))) { setErro('Teor inválido: use números de 0 a 100'); return }
    if (!validas.length && !curva) { setErro('Informe pelo menos uma fase ou anexe o difratograma'); return }
    const n = (s: string) => { const v = paraNumero(s); return v == null || Number.isNaN(v) ? null : v }
    const parametros = {
      ...parametrosVazios(), anodo: cond.anodo || null, kalpha1_angstrom: cond.anodo ? LAMBDA_KALPHA1[cond.anodo] ?? null : null,
      tensao_kv: n(cond.tensao_kv), corrente_ma: n(cond.corrente_ma), inicio_2theta: n(cond.inicio), fim_2theta: n(cond.fim), passo_2theta: n(cond.passo),
      equipamento: cond.equipamento.trim() || null, software: 'cadastro manual',
    }
    const r: ResultadoDrx = {
      parametros, difratograma: curva, picos: [], problemas: [], arquivos: [],
      fases: validas.map((f, i) => ({
        ref_code: f.ref_code.trim() || null, banco: f.banco, nome_original: f.mineral.trim(), mineral: f.mineral.trim(),
        formula: f.formula.trim() || null, score: null, fator_escala: null, deslocamento_2theta: null, semiquant_pct: pcts[i], visivel: true,
      })),
    }
    setGravando(true); setErro(null); setSucesso(null)
    try {
      const g = await gravarDrx(supabase, {
        ...destinoDoAlvo(alvo), resultado: r, momento: campos.momento, data_ensaio: campos.data_ensaio || null, responsavel: campos.responsavel.trim() || null,
        metodo: pcts.some((v) => v != null) || metodo !== 'semiquantitativo' ? metodo : 'qualitativo', banco_referencia: bancoRef.trim() || null, observacoes: obs.trim() || null,
        originais: anexos.map((f) => ({ nome: f.name, dados: f, mime: f.type || undefined })),
      })
      setSucesso(`DRX cadastrado em ${codigo}: ${validas.length} fase(s)${g.n_pontos ? `, difratograma com ${g.n_pontos.toLocaleString('pt-BR')} pontos` : ''}${g.fichas_novas ? `, ${g.fichas_novas} ficha(s) nova(s) no catálogo` : ''}.`)
      setFases([linhaVazia()]); setAnexos([]); setCurva(null); setObs(''); aoGravar()
    } catch (e) { setErro(mensagemErro(e)) } finally { setGravando(false) }
  }

  return (
    <Card titulo="Cadastrar DRX" subtitulo="Digite as fases (de um laudo, relatório ou artigo). O difratograma e o laudo podem ir anexados.">
      <div className="flex flex-col gap-5">
        {erro && <Alert tipo="erro" mensagem={erro} onClose={() => setErro(null)} />}
        {sucesso && <Alert tipo="sucesso" mensagem={sucesso} onClose={() => setSucesso(null)} />}

        <div>
          <h3 className="m-0 mb-2 text-[14px] font-bold text-[var(--color-blue-800)]">Fases</h3>
          <datalist id="fichas-drx">{(fichas.dados ?? []).map((f) => <option key={f.id} value={f.ref_code}>{f.mineral}</option>)}</datalist>
          <table className="table">
            <thead><tr><th>Ficha (código)</th><th>Banco</th><th>Mineral</th><th>Fórmula</th><th className="text-right">Teor (%)</th><th /></tr></thead>
            <tbody>
              {fases.map((f, i) => (
                <tr key={i}>
                  <td><input className="input !w-[150px] !py-1 font-mono text-[12px]" list="fichas-drx" value={f.ref_code} placeholder="opcional" aria-label="Código da ficha" onChange={(e) => mudarFase(i, { ref_code: e.target.value })} /></td>
                  <td>
                    <select className="input !w-[92px] !py-1" value={f.banco ?? ''} aria-label="Banco" onChange={(e) => mudarFase(i, { banco: (e.target.value || null) as FaseDrx['banco'] })}>
                      <option value="">—</option><option>ICDD</option><option>COD</option><option>ICSD</option>
                    </select>
                  </td>
                  <td><input className="input !w-[160px] !py-1" value={f.mineral} placeholder="Calcita" aria-label="Mineral" onChange={(e) => mudarFase(i, { mineral: e.target.value })} /></td>
                  <td><input className="input !w-[150px] !py-1" value={f.formula} placeholder="CaCO3" aria-label="Fórmula" onChange={(e) => mudarFase(i, { formula: e.target.value })} /></td>
                  <td className="text-right"><input className="input !w-[80px] !py-1 text-right" value={f.pct} inputMode="decimal" aria-label="Teor" onChange={(e) => mudarFase(i, { pct: e.target.value })} /></td>
                  <td className="text-right"><button type="button" className="btn-icone perigo" title="Tirar a linha" onClick={() => setFases((fs) => (fs.length > 1 ? fs.filter((_, k) => k !== i) : [linhaVazia()]))}><Trash2 size={14} /></button></td>
                </tr>
              ))}
              <tr>
                <td colSpan={4}><button type="button" className="btn btn-secondary btn-sm" onClick={() => setFases((fs) => [...fs, linhaVazia()])}><Plus size={13} /> Fase</button></td>
                <td className={`text-right font-semibold tabular-nums ${soma > 0 && Math.abs(soma - 100) > 1 ? 'text-[var(--color-red-700)]' : ''}`}>{soma > 0 ? `Σ ${fmt(soma, 1)}` : ''}</td><td />
              </tr>
            </tbody>
          </table>
          <p className="m-0 mt-1 text-[12px] text-[var(--color-neutral-600)]">O código da ficha liga a fase ao catálogo (com sugestões das fichas já cadastradas). Sem teor, a análise fica qualitativa.</p>
        </div>

        <div>
          <h3 className="m-0 mb-2 text-[14px] font-bold text-[var(--color-blue-800)]">Condições da medida (opcional)</h3>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-7">
            <Select label="Ânodo" value={cond.anodo} onChange={(e) => setCond({ ...cond, anodo: e.target.value })}>
              <option value="">—</option>{Object.keys(LAMBDA_KALPHA1).map((a) => <option key={a} value={a}>{a} ({fmt(LAMBDA_KALPHA1[a], 4)} Å)</option>)}
            </Select>
            <Input label="Tensão" unidade="kV" value={cond.tensao_kv} onChange={(e) => setCond({ ...cond, tensao_kv: e.target.value })} />
            <Input label="Corrente" unidade="mA" value={cond.corrente_ma} onChange={(e) => setCond({ ...cond, corrente_ma: e.target.value })} />
            <Input label="2θ inicial" unidade="°" value={cond.inicio} onChange={(e) => setCond({ ...cond, inicio: e.target.value })} />
            <Input label="2θ final" unidade="°" value={cond.fim} onChange={(e) => setCond({ ...cond, fim: e.target.value })} />
            <Input label="Passo" unidade="°" value={cond.passo} onChange={(e) => setCond({ ...cond, passo: e.target.value })} />
            <Input label="Equipamento" value={cond.equipamento} onChange={(e) => setCond({ ...cond, equipamento: e.target.value })} />
          </div>
        </div>

        <AreaArquivos titulo="Anexos (opcional): difratograma e laudo" aceita=".xrdml,.xy,.asc,.csv,.txt,.pdf,.docx,.xlsx,.png,.jpg"
          dica="Um .xrdml, .xy ou .csv de 2θ × contagens vira o difratograma do gráfico; PDF, Word e imagens ficam guardados junto da análise." aoEscolher={(f) => void anexar(f)} desabilitado={gravando} />
        {anexos.length > 0 && (
          <p className="m-0 text-[13px]">{anexos.map((a) => a.name).join(' · ')}
            {curva && <span className="ml-2 tag tag-blue">difratograma com {curva.x.length.toLocaleString('pt-BR')} pontos</span>}
            <button type="button" className="ml-2 btn btn-secondary btn-sm" onClick={() => { setAnexos([]); setCurva(null) }}>Tirar anexos</button></p>
        )}

        <LinhaCamposEnsaio valor={campos} aoMudar={setCampos}>
          <Select label="Método" value={metodo} onChange={(e) => setMetodo(e.target.value as Metodo)}>
            <option value="semiquantitativo">semiquantitativo</option><option value="qualitativo">qualitativo</option><option value="Rietveld">Rietveld</option>
          </Select>
        </LinhaCamposEnsaio>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Input label="Banco de referência" value={bancoRef} placeholder="ex.: ICDD PDF-4+ 2024, COD" onChange={(e) => setBancoRef(e.target.value)} />
          <Textarea label="Observações" rows={2} value={obs} placeholder="Ex.: laudo do laboratório X, nº do relatório" onChange={(e) => setObs(e.target.value)} />
        </div>
        <div><Button icon={<Save size={15} />} loading={gravando} onClick={() => void gravar()}>Cadastrar DRX em {codigo}</Button></div>
      </div>
    </Card>
  )
}
