// Cadastro manual de MEV: tabela de EDS digitada (ou colada do Excel) + micrografias avulsas (PNG/JPEG/TIFF).
// Monta um ResultadoMev e grava pelo mesmo caminho da importação (gravarMev).
import React, { useMemo, useState } from 'react'
import { ClipboardPaste, Plus, Save, Trash2 } from 'lucide-react'
import { gravarMev } from '../../drxmev/gravarDrxMev'
import { destinoDoAlvo, nomeDoAlvo, type Alvo } from '../../drxmev/servico'
import { lerElemento, lerImagemMev, razaoMgCaMg, sugestaoMineral, type ElementoEds, type EspectroEds, type ImagemMev } from '../../drxmev/lerMev'
import { num } from '../../drxmev/documento'
import { supabase } from '../../lib/supabase'
import { Alert, Button, Card, Input, Textarea } from '../UI'
import { fmt, mensagemErro, paraNumero } from '../../utils/formatacao'
import { AreaArquivos, LinhaCamposEnsaio, type CamposEnsaio } from './comum'

interface LinhaEds { ponto: string; tipo: EspectroEds['tipo']; elemento: string; linha: string; massa: string; sigma: string; atomico: string }
/** lida: TIFF do microscópio já convertido para PNG (com as condições gravadas no arquivo) */
interface Foto { arquivo: File; url: string; legenda: string; aumento: string; detector: string; escala: string; lida?: ImagemMev }
const vazia = (ponto = 'Ponto 1'): LinhaEds => ({ ponto, tipo: 'ponto', elemento: '', linha: '', massa: '', sigma: '', atomico: '' })
const nOuNull = (s: string) => { const v = paraNumero(s); return v == null || Number.isNaN(v) ? null : v }
const MIME_EXIBIVEL = /^image\/(png|jpeg|gif|webp|bmp)$/

/** Colado do Excel: "Ponto | Elemento | % massa | σ | % atômico" ou só "Elemento | % massa | % atômico" (cabeçalho é ignorado). */
export function lerEdsColado(texto: string, pontoPadrao: string): LinhaEds[] {
  const linhas: LinhaEds[] = []
  for (const bruta of texto.split(/\r?\n/)) {
    if (!bruta.trim()) continue
    const c = bruta.split(/\t|;/).map((x) => x.trim())
    // acha a coluna do elemento (símbolo químico, com ou sem linha: "Ca", "Ca K", "CaK")
    const iEl = c.findIndex((x) => lerElemento(x) != null && num(x) == null)
    if (iEl < 0) continue
    const el = lerElemento(c[iEl])!
    const nums = c.slice(iEl + 1).map((x) => num(x))
    const vals = nums.filter((x): x is number => x != null)
    if (!vals.length) continue
    // 3 números: massa, sigma, atômico; 2: massa, atômico; 1: massa
    const [massa, sigma, atomico] = vals.length >= 3 ? [vals[0], vals[1], vals[2]] : vals.length === 2 ? [vals[0], null, vals[1]] : [vals[0], null, null]
    linhas.push({ ponto: iEl > 0 && c[0] ? c[0] : pontoPadrao, tipo: 'ponto', elemento: el.elemento, linha: el.linha ?? '',
      massa: String(massa).replace('.', ','), sigma: sigma == null ? '' : String(sigma).replace('.', ','), atomico: atomico == null ? '' : String(atomico).replace('.', ',') })
  }
  return linhas
}

export const CadastroMev: React.FC<{ alvo: Alvo; aoGravar: () => void }> = ({ alvo, aoGravar }) => {
  const codigo = nomeDoAlvo(alvo)
  const [campos, setCampos] = useState<CamposEnsaio>({ momento: 'antes', data_ensaio: '', responsavel: '' })
  const [cond, setCond] = useState({ equipamento: '', detector: '', aumento: '', tensao_kv: '', wd: '' })
  const [descricao, setDescricao] = useState('')
  const [eds, setEds] = useState<LinhaEds[]>([vazia()])
  const [colar, setColar] = useState<string | null>(null)
  const [fotos, setFotos] = useState<Foto[]>([])
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [sucesso, setSucesso] = useState<string | null>(null)

  const mudar = (i: number, m: Partial<LinhaEds>) => setEds((ls) => ls.map((l, k) => (k === i ? { ...l, ...m } : l)))
  const espectros: EspectroEds[] = useMemo(() => {
    const m = new Map<string, EspectroEds>()
    for (const l of eds) {
      if (!l.elemento.trim() || !l.ponto.trim()) continue
      const e = m.get(l.ponto) ?? m.set(l.ponto, { rotulo: l.ponto.trim(), tipo: l.tipo, elementos: [], total_massa: null, grupo: 1 }).get(l.ponto)!
      e.elementos.push({ elemento: l.elemento.trim(), linha: l.linha.trim() || null, pct_massa: nOuNull(l.massa), sigma_pct_massa: nOuNull(l.sigma), pct_atomico: nOuNull(l.atomico) } as ElementoEds)
    }
    for (const e of m.values()) e.total_massa = e.elementos.some((x) => x.pct_massa != null) ? e.elementos.reduce((s, x) => s + (x.pct_massa ?? 0), 0) : null
    return [...m.values()]
  }, [eds])

  const aplicarColado = () => {
    const novas = lerEdsColado(colar ?? '', eds.at(-1)?.ponto || 'Ponto 1')
    if (!novas.length) { setErro('Não reconheci nenhuma linha com elemento químico e número.'); return }
    setEds((ls) => [...ls.filter((l) => l.elemento.trim()), ...novas]); setColar(null); setErro(null)
  }
  const adicionarFotos = async (arquivos: File[]) => {
    const novas: Foto[] = []
    for (const a of arquivos.filter((x) => x.type.startsWith('image/') || /\.(tif|tiff)$/i.test(x.name))) {
      const base = { arquivo: a, legenda: a.name.replace(/\.[^.]+$/, ''), aumento: cond.aumento, detector: cond.detector, escala: '' }
      if (/\.(tif|tiff)$/i.test(a.name)) {
        try {   // TIFF do microscópio: vira PNG para mostrar e já traz aumento, detector, kV e WD
          const lida = await lerImagemMev(a.name, await a.arrayBuffer())
          novas.push({ ...base, lida, url: URL.createObjectURL(new Blob([lida.dados as BlobPart], { type: lida.mime })),
            aumento: lida.aumento ?? base.aumento, detector: lida.detector ?? base.detector, escala: lida.escala ?? '' })
          continue
        } catch (e) { setErro(`${a.name}: não consegui abrir o TIFF (${mensagemErro(e)}); vai guardado como está`) }
      }
      novas.push({ ...base, url: URL.createObjectURL(a) })
    }
    setFotos((fs) => [...fs, ...novas])
  }

  const gravar = async () => {
    if (!espectros.length && !fotos.length) { setErro('Informe pelo menos um ponto de EDS ou uma micrografia'); return }
    const elementoRuim = eds.find((l) => l.elemento.trim() && !lerElemento(l.elemento.trim()))
    if (elementoRuim) { setErro(`"${elementoRuim.elemento}" não é um símbolo químico`); return }
    setGravando(true); setErro(null); setSucesso(null)
    try {
      const imagens: ImagemMev[] = await Promise.all(fotos.map(async (f) => (f.lida ? {
        ...f.lida, legenda: f.legenda.trim() || null, aumento: f.aumento.trim() || null, detector: f.detector.trim() || null, escala: f.escala.trim() || null,
        tensao_kv: f.lida.tensao_kv ?? nOuNull(cond.tensao_kv), distancia_trabalho_mm: f.lida.distancia_trabalho_mm ?? nOuNull(cond.wd),
      } : {
        nome: f.arquivo.name, mime: f.arquivo.type || 'image/tiff', dados: new Uint8Array(await f.arquivo.arrayBuffer()), legenda: f.legenda.trim() || null,
        exibivel: MIME_EXIBIVEL.test(f.arquivo.type), tipo_imagem: 'micrografia' as const, grupo: 1,
        aumento: f.aumento.trim() || null, detector: f.detector.trim() || null, tensao_kv: nOuNull(cond.tensao_kv), distancia_trabalho_mm: nOuNull(cond.wd), escala: f.escala.trim() || null,
      })))
      const r = await gravarMev(supabase, {
        ...destinoDoAlvo(alvo), momento: campos.momento, data_ensaio: campos.data_ensaio || null, responsavel: campos.responsavel.trim() || null,
        descricao: descricao.trim() || null, imagens: imagens.map((_, i) => i),
        resultado: {
          amostra: codigo, espectros, imagens, grupos: 1, problemas: [],
          condicoes: { aumento: cond.aumento.trim() || null, detector: cond.detector.trim() || null, tensao_kv: nOuNull(cond.tensao_kv),
            distancia_trabalho_mm: nOuNull(cond.wd), escala: null, equipamento: cond.equipamento.trim() || null, software: 'cadastro manual' },
        },
      })
      setSucesso(`MEV cadastrado em ${codigo}: ${r.n_espectros} ponto(s) de EDS, ${r.n_imagens} micrografia(s).`)
      setEds([vazia()]); setFotos([]); setDescricao(''); aoGravar()
    } catch (e) { setErro(mensagemErro(e)) } finally { setGravando(false) }
  }

  return (
    <Card titulo="Cadastrar MEV" subtitulo="EDS digitado ou colado do Excel e micrografias avulsas (sem relatório do AZtec)">
      <div className="flex flex-col gap-5">
        {erro && <Alert tipo="erro" mensagem={erro} onClose={() => setErro(null)} />}
        {sucesso && <Alert tipo="sucesso" mensagem={sucesso} onClose={() => setSucesso(null)} />}

        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <h3 className="m-0 text-[14px] font-bold text-[var(--color-blue-800)]">EDS</h3>
            <button type="button" className="btn btn-secondary btn-sm ml-auto" onClick={() => setColar('')}><ClipboardPaste size={13} /> Colar do Excel</button>
          </div>
          {colar != null && (
            <div className="mb-3 rounded-[10px] bg-[var(--color-neutral-100)] p-3">
              <Textarea label="Cole as linhas (Ponto | Elemento | % massa | σ | % atômico — ou só Elemento | % massa | % atômico)" rows={6} value={colar}
                onChange={(e) => setColar(e.target.value)} className="font-mono text-[12px]" />
              <div className="mt-2 flex gap-2"><Button size="sm" variant="blue" onClick={aplicarColado}>Usar estas linhas</Button><Button size="sm" variant="secondary" onClick={() => setColar(null)}>Cancelar</Button></div>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>Ponto</th><th>Tipo</th><th>Elemento</th><th>Linha</th><th className="text-right">% massa</th><th className="text-right">± σ</th><th className="text-right">% atômico</th><th /></tr></thead>
              <tbody>
                {eds.map((l, i) => (
                  <tr key={i}>
                    <td><input className="input !w-[120px] !py-1" value={l.ponto} aria-label="Ponto" onChange={(e) => mudar(i, { ponto: e.target.value })} /></td>
                    <td><select className="input !w-[100px] !py-1" value={l.tipo} aria-label="Tipo" onChange={(e) => mudar(i, { tipo: e.target.value as EspectroEds['tipo'] })}>
                      <option value="ponto">ponto</option><option value="área">área</option><option value="mapa">mapa</option><option value="espectro">espectro</option></select></td>
                    <td><input className="input !w-[70px] !py-1" value={l.elemento} placeholder="Ca" aria-label="Elemento" onChange={(e) => mudar(i, { elemento: e.target.value })} /></td>
                    <td><input className="input !w-[56px] !py-1" value={l.linha} placeholder="K" aria-label="Linha" onChange={(e) => mudar(i, { linha: e.target.value })} /></td>
                    <td className="text-right"><input className="input !w-[80px] !py-1 text-right" value={l.massa} aria-label="% massa" onChange={(e) => mudar(i, { massa: e.target.value })} /></td>
                    <td className="text-right"><input className="input !w-[70px] !py-1 text-right" value={l.sigma} aria-label="sigma" onChange={(e) => mudar(i, { sigma: e.target.value })} /></td>
                    <td className="text-right"><input className="input !w-[80px] !py-1 text-right" value={l.atomico} aria-label="% atômico" onChange={(e) => mudar(i, { atomico: e.target.value })} /></td>
                    <td><button type="button" className="btn-icone perigo" title="Tirar a linha" onClick={() => setEds((ls) => (ls.length > 1 ? ls.filter((_, k) => k !== i) : [vazia()]))}><Trash2 size={14} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEds((ls) => [...ls, vazia(ls.at(-1)?.ponto || 'Ponto 1')])}><Plus size={13} /> Elemento</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEds((ls) => [...ls, vazia(`Ponto ${new Set(ls.map((l) => l.ponto)).size + 1}`)])}><Plus size={13} /> Novo ponto</button>
          </div>
          {espectros.length > 0 && (
            <div className="mt-3 flex flex-col gap-1 text-[13px]">
              {espectros.map((e) => {
                const r = razaoMgCaMg(e.elementos)
                return (
                  <div key={e.rotulo} className="flex flex-wrap items-center gap-2">
                    <strong>{e.rotulo}</strong>
                    {e.total_massa != null && <span className={Math.abs(e.total_massa - 100) > 2 ? 'text-[var(--color-red-700)]' : 'text-[var(--color-neutral-600)]'}>Σ massa {fmt(e.total_massa, 1)}%</span>}
                    {r != null && <span>Mg/(Ca+Mg) = <strong>{fmt(r, 2)}</strong></span>}
                    {sugestaoMineral(e.elementos).map((d) => <span key={d} className="tag tag-blue">{d}</span>)}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div>
          <h3 className="m-0 mb-2 text-[14px] font-bold text-[var(--color-blue-800)]">Micrografias</h3>
          <AreaArquivos titulo="Arraste as micrografias aqui ou clique para escolher" aceita="image/*,.tif,.tiff"
            dica="PNG, JPEG ou o TIFF do microscópio (convertido para mostrar na tela; o original fica guardado)." aoEscolher={(a) => void adicionarFotos(a)} desabilitado={gravando} />
          {fotos.length > 0 && (
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {fotos.map((f, i) => {
                const m = (x: Partial<Foto>) => setFotos((fs) => fs.map((y, k) => (k === i ? { ...y, ...x } : y)))
                return (
                  <div key={f.url} className="rounded-[10px] border border-[var(--color-neutral-300)] p-2">
                    {f.lida || MIME_EXIBIVEL.test(f.arquivo.type) ? <img src={f.url} alt={f.legenda} className="mb-2 block aspect-[4/3] w-full rounded bg-black object-contain" />
                      : <div className="mb-2 flex aspect-[4/3] items-center justify-center rounded bg-[var(--color-neutral-100)] text-[12px] text-[var(--color-neutral-600)]">{f.arquivo.name} (não abre no navegador)</div>}
                    <div className="grid grid-cols-2 gap-2">
                      <Input label="Legenda" className="!py-1" value={f.legenda} onChange={(e) => m({ legenda: e.target.value })} />
                      <Input label="Aumento" className="!py-1" value={f.aumento} placeholder="500x" onChange={(e) => m({ aumento: e.target.value })} />
                      <Input label="Detector" className="!py-1" value={f.detector} placeholder="SE / BSE" onChange={(e) => m({ detector: e.target.value })} />
                      <Input label="Escala" className="!py-1" value={f.escala} placeholder="100 µm" onChange={(e) => m({ escala: e.target.value })} />
                    </div>
                    <button type="button" className="btn btn-secondary btn-sm mt-2" onClick={() => { URL.revokeObjectURL(f.url); setFotos((fs) => fs.filter((_, k) => k !== i)) }}><Trash2 size={13} /> Tirar</button>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Input label="Equipamento" value={cond.equipamento} onChange={(e) => setCond({ ...cond, equipamento: e.target.value })} />
          <Input label="Detector" value={cond.detector} placeholder="SE / BSE" onChange={(e) => setCond({ ...cond, detector: e.target.value })} />
          <Input label="Aumento" value={cond.aumento} placeholder="500x" onChange={(e) => setCond({ ...cond, aumento: e.target.value })} />
          <Input label="Tensão" unidade="kV" value={cond.tensao_kv} onChange={(e) => setCond({ ...cond, tensao_kv: e.target.value })} />
          <Input label="WD" unidade="mm" value={cond.wd} onChange={(e) => setCond({ ...cond, wd: e.target.value })} />
        </div>
        <LinhaCamposEnsaio valor={campos} aoMudar={setCampos} />
        <Textarea label="Descrição" value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="O que as micrografias mostram (textura, porosidade, cimentação…)" />
        <div><Button icon={<Save size={15} />} loading={gravando} onClick={() => void gravar()}>Cadastrar MEV em {codigo}</Button></div>
      </div>
    </Card>
  )
}
