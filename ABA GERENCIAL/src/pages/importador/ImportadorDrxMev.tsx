// Importar › "DRX / MEV em lote": muitos arquivos de uma vez, agrupados pelo código da amostra no nome do arquivo.
import React, { useState } from 'react'
import { Save } from 'lucide-react'
import { codigoNoNome, lerDrx, type ResultadoDrx } from '../../drxmev/lerDrx'
import { lerMev, type ResultadoMev } from '../../drxmev/lerMev'
import { extensao, type Aviso } from '../../drxmev/documento'
import { gravarDrx, gravarMev } from '../../drxmev/gravarDrxMev'
import { amostrasPorCodigos, chaveCodigo, type AmostraCurta } from '../../drxmev/servico'
import { supabase } from '../../lib/supabase'
import { AreaArquivos, LinhaCamposEnsaio, ListaAvisos, lerArquivo, type CamposEnsaio } from '../../components/drxmev/comum'
import { Alert, Button, Card } from '../../components/UI'
import { fmt, mensagemErro } from '../../utils/formatacao'
import { BarrasProgresso, type PropsImportador } from './comum'

interface ItemMev { arquivo: File; r: ResultadoMev }
interface Linha {
  chave: string; codigo: string; amostra: AmostraCurta | null
  drxArquivos: File[]; drx: ResultadoDrx | null; mev: ItemMev[]; problemas: Aviso[]; marcada: boolean
}

const PARECE_MEV = /mev|eds|aztec|\bsem\b|micrograf|espectro|spectrum/i
const PARECE_DRX = /drx|xrd|peak|pattern|highscore|difrat|picos/i

/** DRX ou MEV? .xrdml é DRX; depois decide pelo nome; na dúvida, lê como MEV e vê se tem EDS. */
async function classificar(f: File): Promise<{ tipo: 'drx' } | { tipo: 'mev'; r: ResultadoMev }> {
  const ext = extensao(f.name)
  if (['xrdml', 'xy', 'asc', 'csv', 'txt'].includes(ext) || (PARECE_DRX.test(f.name) && !PARECE_MEV.test(f.name))) return { tipo: 'drx' }
  try {
    const r = await lerMev(f.name, await f.arrayBuffer())
    if (PARECE_MEV.test(f.name) || r.espectros.length > 0) return { tipo: 'mev', r }
  } catch { /* não é relatório de MEV legível: tenta como DRX */ }
  return { tipo: 'drx' }
}

const resumoDrx = (r: ResultadoDrx) => [
  r.difratograma && `difratograma (${r.difratograma.x.length.toLocaleString('pt-BR')} pontos)`,
  r.picos.length && `${r.picos.length} picos`,
  r.fases.length && r.fases.map((f) => (f.semiquant_pct != null ? `${f.mineral} ${fmt(f.semiquant_pct, 1)}%` : f.mineral)).join(' · '),
].filter(Boolean).join(' · ') || 'nada reconhecido'

export const ImportadorDrxMev: React.FC<PropsImportador> = ({ aoOcupado }) => {
  const [linhas, setLinhas] = useState<Linha[]>([])
  const [semCodigo, setSemCodigo] = useState<string[]>([])
  const [lendo, setLendo] = useState<string | null>(null)
  const [gravando, setGravando] = useState(false)
  const [progresso, setProgresso] = useState<Record<string, [number, number]>>({})
  const [erro, setErro] = useState<string | null>(null)
  const [sucesso, setSucesso] = useState<string | null>(null)
  const [campos, setCampos] = useState<CamposEnsaio>({ momento: 'antes', data_ensaio: '', responsavel: '' })

  const ler = async (arquivos: File[]) => {
    setErro(null); setSucesso(null); setProgresso({})
    const grupos = new Map<string, { codigo: string; arquivos: File[] }>()
    const sem: string[] = []
    for (const f of arquivos) {
      const c = codigoNoNome(f.name)
      if (!c) { sem.push(f.name); continue }
      const k = chaveCodigo(c)
      ;(grupos.get(k) ?? grupos.set(k, { codigo: c, arquivos: [] }).get(k)!).arquivos.push(f)
    }
    setSemCodigo(sem)
    try {
      setLendo('procurando as amostras…')
      const amostras = await amostrasPorCodigos([...grupos.values()].map((g) => g.codigo))
      const novas: Linha[] = []
      let n = 0
      for (const [chave, g] of grupos) {
        setLendo(`lendo ${++n} de ${grupos.size}: ${g.codigo}`)
        const drxArquivos: File[] = [], mev: ItemMev[] = [], problemas: Aviso[] = []
        for (const f of g.arquivos) {
          const c = await classificar(f)
          if (c.tipo === 'drx') drxArquivos.push(f)
          else {
            mev.push({ arquivo: f, r: c.r })
            c.r.problemas.forEach((p) => problemas.push({ ...p, campo: `${f.name} · ${p.campo}` }))
            if (c.r.grupos > 1) problemas.push({ severidade: 'AVISO', campo: f.name,
              mensagem: `relatório com ${c.r.grupos} micrografias (podem ser de amostras diferentes): importe-o pela ficha da amostra para escolher a amostra de cada uma` })
          }
        }
        let drx: ResultadoDrx | null = null
        if (drxArquivos.length) {
          try {
            drx = await lerDrx(await Promise.all(drxArquivos.map(lerArquivo)))
            drx.problemas.forEach((p) => problemas.push({ ...p, campo: `DRX · ${p.campo}` }))
            if (drx.parametros.amostra && chaveCodigo(drx.parametros.amostra) !== chave)
              problemas.push({ severidade: 'AVISO', campo: 'DRX · amostra', mensagem: `o arquivo indica a amostra ${drx.parametros.amostra}` })
          } catch (e) { problemas.push({ severidade: 'ERRO', campo: 'DRX', mensagem: mensagemErro(e) }) }
        }
        const amostra = amostras.get(chave) ?? null
        if (!amostra) problemas.push({ severidade: 'ERRO', campo: 'amostra', mensagem: `amostra ${g.codigo} não encontrada no banco: será pulada` })
        const temErro = problemas.some((p) => p.severidade === 'ERRO')
        novas.push({ chave, codigo: amostra?.codigo ?? g.codigo, amostra, drxArquivos, drx, mev, problemas,
          marcada: !!amostra && !temErro && !mev.some((m) => m.r.grupos > 1) })
      }
      setLinhas(novas.sort((a, b) => a.codigo.localeCompare(b.codigo)))
    } catch (e) { setErro(mensagemErro(e)) } finally { setLendo(null) }
  }

  const marcadas = linhas.filter((l) => l.marcada && l.amostra)
  const gravar = async () => {
    setGravando(true); aoOcupado(true); setErro(null); setSucesso(null)
    const totDrx = marcadas.filter((l) => l.drx).length, totMev = marcadas.reduce((s, l) => s + l.mev.length, 0)
    let fDrx = 0, fMev = 0
    const atualizar = () => setProgresso({ ...(totDrx ? { DRX: [fDrx, totDrx] } : {}), ...(totMev ? { MEV: [fMev, totMev] } : {}) })
    atualizar()
    const falhas: string[] = []
    const comuns = { momento: campos.momento, data_ensaio: campos.data_ensaio || null, responsavel: campos.responsavel.trim() || null }
    for (const l of marcadas) {
      if (l.drx) {
        try {
          await gravarDrx(supabase, { amostra_id: l.amostra!.id, resultado: l.drx, ...comuns,
            originais: l.drxArquivos.map((f) => ({ nome: f.name, dados: f, mime: f.type || undefined })) })
        } catch (e) { falhas.push(`${l.codigo} (DRX): ${mensagemErro(e)}`) }
        fDrx++; atualizar()
      }
      for (const m of l.mev) {
        try {
          await gravarMev(supabase, { amostra_id: l.amostra!.id, resultado: m.r, ...comuns,
            original: { nome: m.arquivo.name, dados: m.arquivo, mime: m.arquivo.type || undefined } })
        } catch (e) { falhas.push(`${l.codigo} (MEV ${m.arquivo.name}): ${mensagemErro(e)}`) }
        fMev++; atualizar()
      }
    }
    const ok = marcadas.length - new Set(falhas.map((f) => f.split(' (')[0])).size
    if (falhas.length) setErro(`Não gravei ${falhas.length} item(ns): ${falhas.join(' | ')}`)
    setSucesso(ok ? `Gravado em ${ok} amostra${ok > 1 ? 's' : ''}.` : null)
    if (!falhas.length) setLinhas([])
    setGravando(false); aoOcupado(false)
  }

  return (
    <Card titulo="DRX / MEV em lote" subtitulo="Os arquivos são agrupados pelo código da amostra no nome (ex.: IL675_drx.xrdml, IL675_mev.docx)">
      <div className="flex flex-col gap-5">
        {erro && <Alert tipo="erro" mensagem={erro} onClose={() => setErro(null)} />}
        {sucesso && <Alert tipo="sucesso" mensagem={sucesso} onClose={() => setSucesso(null)} />}
        <AreaArquivos titulo="Arraste os arquivos de DRX e MEV aqui ou clique para escolher"
          aceita=".xrdml,.xml,.csv,.txt,.xlsx,.xls,.docx,.pdf,.asc,.xy" desabilitado={!!lendo || gravando}
          dica="DRX: .xrdml, Peak List, Pattern List e relatório do HighScore. MEV: relatório em Word, Excel ou PDF. O código da amostra precisa estar no nome do arquivo."
          aoEscolher={(f) => void ler(f)} />
        {lendo && <p className="m-0 text-[13px] text-[var(--color-neutral-600)]">{lendo}</p>}
        {semCodigo.length > 0 && (
          <div className="aviso aviso-info">Sem código de amostra no nome (ficaram de fora): {semCodigo.join(', ')}</div>
        )}

        {linhas.length > 0 && (
          <>
            <div className="overflow-x-auto">
              <table className="table">
                <thead><tr>
                  <th className="w-[36px]"><input type="checkbox" aria-label="Marcar todas" checked={marcadas.length === linhas.filter((l) => l.amostra).length}
                    onChange={(e) => setLinhas((ls) => ls.map((l) => ({ ...l, marcada: !!l.amostra && e.target.checked })))} /></th>
                  <th>Amostra</th><th>DRX</th><th>MEV</th><th>Problemas</th>
                </tr></thead>
                <tbody>
                  {linhas.map((l) => (
                    <tr key={l.chave} className={l.amostra ? '' : 'opacity-60'}>
                      <td><input type="checkbox" disabled={!l.amostra || gravando} checked={l.marcada} aria-label={`Gravar ${l.codigo}`}
                        onChange={(e) => setLinhas((ls) => ls.map((x) => (x.chave === l.chave ? { ...x, marcada: e.target.checked } : x)))} /></td>
                      <td><strong>{l.codigo}</strong>{l.amostra?.projeto && <div className="text-[12px] text-[var(--color-neutral-600)]">{l.amostra.projeto}</div>}</td>
                      <td className="text-[13px]">{l.drx ? <>{resumoDrx(l.drx)}<div className="text-[12px] text-[var(--color-neutral-600)]">{l.drxArquivos.map((f) => f.name).join(', ')}</div></> : '—'}</td>
                      <td className="text-[13px]">{l.mev.length ? l.mev.map((m) => (
                        <div key={m.arquivo.name}>{m.r.espectros.length} espectros · {m.r.imagens.filter((i) => i.exibivel && i.tipo_imagem === 'micrografia').length} micrografias
                          <span className="text-[12px] text-[var(--color-neutral-600)]"> · {m.arquivo.name}</span></div>)) : '—'}</td>
                      <td className="max-w-[420px]"><ListaAvisos avisos={l.problemas} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <LinhaCamposEnsaio valor={campos} aoMudar={setCampos} />
            <p className="m-0 text-[12px] text-[var(--color-neutral-600)]">Data em branco: usa a data da medida lida em cada arquivo (quando houver).</p>
            <BarrasProgresso progresso={progresso} />
            <div className="flex flex-wrap items-center gap-2">
              <Button icon={<Save size={15} />} loading={gravando} disabled={!marcadas.length} onClick={() => void gravar()}>
                Gravar selecionadas ({marcadas.length})
              </Button>
              <Button variant="secondary" disabled={gravando} onClick={() => { setLinhas([]); setSemCodigo([]); setProgresso({}) }}>Descartar</Button>
            </div>
          </>
        )}
      </div>
    </Card>
  )
}
