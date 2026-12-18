// "Importar MEV": relatório do AZtec (Word, Excel ou PDF) + imagens (TIFF do microscópio, PNG, JPEG), vários de uma vez
// -> grupos -> gravar (gravarMev). Cada grupo vai para uma amostra do banco ou fica fora do banco (nome + projeto, migração 033).
import React, { useEffect, useMemo, useState } from 'react'
import { MapPin, Save, Trash2 } from 'lucide-react'
import { conferirDrxEds, lerMevArquivos, razaoMgCaMg, separarGrupos, sugestaoMineral, type ImagemMev, type ResultadoMev } from '../../drxmev/lerMev'
import { gravarMev } from '../../drxmev/gravarDrxMev'
import { destinoDoAlvo, excluirAnalise, nomeDoAlvo, type Alvo } from '../../drxmev/servico'
import { supabase } from '../../lib/supabase'
import { listarDrxDaAmostra, listarMevDaAmostra, type AnaliseMevV } from '../../visualizacao/servicos/drxmev'
import { useConsulta } from '../../visualizacao/hooks/useConsulta'
import { confirmar } from '../Confirmar'
import { Alert, Button, Card, Input, Textarea } from '../UI'
import { fmt, fmtData, mensagemErro, paraNumero } from '../../utils/formatacao'
import { MicrografiaComPontos } from '../../visualizacao/components/mev/MicrografiaComPontos'
import { TabelaPontosEds } from '../../visualizacao/components/mev/TabelaPontosEds'
import { AreaArquivos, CampoAlvo, dataParaInput, LinhaCamposEnsaio, ListaAvisos, type CamposEnsaio } from './comum'

interface Grupo { r: ResultadoMev; alvo: Alvo | null; gravar: boolean; marcadas: Set<number> }
type Condicoes = ResultadoMev['condicoes']

/** micrografias e mapas de EDS vêm marcados; gráficos do espectro (e logotipos) ficam de fora */
const marcadasPadrao = (r: ResultadoMev) => new Set(r.imagens.map((im, i) => (im.exibivel && im.tipo_imagem !== 'grafico_eds' ? i : -1)).filter((i) => i >= 0))
const EXT_IMAGEM = /\.(tiff?|png|jpe?g|bmp|gif)$/i
const TIPO_IMAGEM: Record<ImagemMev['tipo_imagem'], { rotulo: string; estilo: React.CSSProperties }> = {
  micrografia: { rotulo: 'micrografia', estilo: { background: 'var(--color-blue-50)', color: 'var(--color-blue-800)' } },
  mapa_eds: { rotulo: 'mapa de EDS', estilo: { background: '#efe7fb', color: '#5b2a9e' } },
  grafico_eds: { rotulo: 'gráfico do espectro', estilo: { background: 'var(--color-neutral-200)', color: 'var(--color-neutral-700)' } },
}
const numOuNull = (s: string) => { const v = paraNumero(s); return v == null || Number.isNaN(v) ? null : v }

export const ImportarMev: React.FC<{ amostraId?: string; codigo?: string; aoGravar: (alvo: Alvo) => void }> = ({ amostraId, codigo, aoGravar }) => {
  const alvoFixo: Alvo | null = useMemo(() => (amostraId ? { tipo: 'amostra', amostra: { id: amostraId, codigo: codigo ?? '', litologia: null, projeto: null } } : null), [amostraId, codigo])
  const [arquivos, setArquivos] = useState<File[]>([])
  const [base, setBase] = useState<ResultadoMev | null>(null)
  const [grupos, setGrupos] = useState<Grupo[]>([])
  const [condicoes, setCondicoes] = useState<Condicoes | null>(null)
  const [campos, setCampos] = useState<CamposEnsaio>({ momento: 'antes', data_ensaio: '', responsavel: '' })
  const [descricao, setDescricao] = useState('')
  const [lendo, setLendo] = useState(false)
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [sucesso, setSucesso] = useState<string | null>(null)
  const [fasesDrx, setFasesDrx] = useState<Map<string, { mineral: string; pct: number | null }[]>>(new Map())
  const lista = useConsulta(() => (amostraId ? listarMevDaAmostra(amostraId) : Promise.resolve([])), [amostraId])

  /** lê tudo junto (Excel/Word/PDF + imagens); novos arquivos se somam aos que já estavam */
  const ler = async (novos: File[]) => {
    if (!novos.length) return
    const todos = [...arquivos, ...novos.filter((n) => !arquivos.some((a) => a.name === n.name && a.size === n.size))]
    setArquivos(todos); setErro(null); setSucesso(null); setLendo(true)
    try {
      const r = await lerMevArquivos(await Promise.all(todos.map(async (f) => ({ nome: f.name, dados: await f.arrayBuffer() }))))
      const partes = r.grupos > 1 ? separarGrupos(r) : [r]
      setBase(r); setCondicoes(r.condicoes)
      setCampos((c) => ({ ...c, data_ensaio: c.data_ensaio || dataParaInput(r.condicoes.data) }))
      setGrupos(partes.map((g, i) => ({ r: g, alvo: i === 0 ? alvoFixo : null, gravar: true, marcadas: marcadasPadrao(g) })))
    } catch (e) {
      setErro(`Não consegui ler os arquivos: ${mensagemErro(e)}`); setBase(null); setGrupos([])
    } finally { setLendo(false) }
  }
  const limpar = () => { setArquivos([]); setBase(null); setGrupos([]); setCondicoes(null); setDescricao('') }

  // fases do DRX "antes" mais recente de cada amostra escolhida (para conferir com o EDS)
  const idsAmostras = [...new Set(grupos.map((g) => (g.alvo?.tipo === 'amostra' ? g.alvo.amostra.id : null)).filter((x): x is string => !!x))].join(',')
  useEffect(() => {
    let vivo = true
    const ids = idsAmostras ? idsAmostras.split(',') : []
    void Promise.all(ids.map(async (id) => {
      const drx = await listarDrxDaAmostra(id).catch(() => [])
      const antes = drx.find((a) => (a.momento ?? 'antes') === 'antes')
      return [id, antes ? antes.fases.map((f) => ({ mineral: f.mineral, pct: f.pct })) : []] as const
    })).then((pares) => { if (vivo) setFasesDrx(new Map(pares)) })
    return () => { vivo = false }
  }, [idsAmostras])

  const mudarGrupo = (i: number, m: Partial<Grupo>) => setGrupos((gs) => gs.map((g, k) => (k === i ? { ...g, ...m } : g)))
  const mudarImagem = (gi: number, ii: number, m: Partial<ImagemMev>) => setGrupos((gs) => gs.map((g, k) => (k !== gi ? g
    : { ...g, r: { ...g.r, imagens: g.r.imagens.map((im, j) => (j === ii ? { ...im, ...m } : im)) } })))
  // trocar o rótulo de um espectro leva junto o ponto já marcado na foto
  const mudarRotulo = (gi: number, ei: number, rotulo: string) => setGrupos((gs) => gs.map((g, k) => {
    if (k !== gi) return g
    const antigo = g.r.espectros[ei]?.rotulo
    return { ...g, r: { ...g.r, espectros: g.r.espectros.map((e, j) => (j === ei ? { ...e, rotulo } : e)),
      imagens: g.r.imagens.map((im) => (im.pontos?.length ? { ...im, pontos: im.pontos.map((q) => (q.ponto === antigo ? { ...q, ponto: rotulo } : q)) } : im)) } }
  }))

  const aGravar = grupos.filter((g) => g.gravar && g.alvo)
  const temErro = !!base?.problemas.some((p) => p.severidade === 'ERRO')

  const gravar = async () => {
    if (!arquivos.length || !condicoes || !aGravar.length) return
    // relatórios (Excel/Word/PDF) vão como originais; as imagens TIFF originais já vão junto de cada imagem
    const originais = arquivos.filter((f) => !EXT_IMAGEM.test(f.name)).map((f) => ({ nome: f.name, dados: f, mime: f.type || undefined }))
    setGravando(true); setErro(null); setSucesso(null)
    const feitos: string[] = []
    try {
      for (const g of aGravar) {
        const res = await gravarMev(supabase, {
          ...destinoDoAlvo(g.alvo!), resultado: { ...g.r, condicoes }, momento: campos.momento, data_ensaio: campos.data_ensaio || null,
          responsavel: campos.responsavel.trim() || null, descricao: descricao.trim() || null,
          imagens: [...g.marcadas].sort((a, b) => a - b), originais,
        })
        feitos.push(`${nomeDoAlvo(g.alvo!)}${g.alvo!.tipo === 'fora' ? ' (fora do banco)' : ''} (${res.n_espectros} ponto${res.n_espectros === 1 ? '' : 's'}, ${res.n_imagens} image${res.n_imagens === 1 ? 'm' : 'ns'})`)
      }
      setSucesso(`MEV gravado em ${feitos.length} amostra${feitos.length > 1 ? 's' : ''}: ${feitos.join(', ')}.`)
      const ultimo = aGravar[aGravar.length - 1].alvo!
      limpar(); lista.recarregar(); aoGravar(ultimo)
    } catch (e) {
      setErro(`${mensagemErro(e)}${feitos.length ? ` (já gravados: ${feitos.join(', ')})` : ''}`)
    } finally { setGravando(false) }
  }

  const excluir = async (a: AnaliseMevV) => {
    if (!(await confirmar(`Excluir o MEV de ${fmtData(a.data_ensaio)} (${a.momento ?? 'sem momento'})? Saem também o EDS, as micrografias e o relatório enviado.`,
      { titulo: 'Excluir MEV', textoSim: 'Excluir' }))) return
    try { await excluirAnalise('analise_mev', a.id); lista.recarregar(); if (alvoFixo) aoGravar(alvoFixo) } catch (e) { setErro(mensagemErro(e)) }
  }

  return (
    <Card titulo="Importar MEV" subtitulo="Relatório do AZtec (Excel, Word ou PDF) com o EDS e as imagens do microscópio (TIFF, PNG, JPEG), tudo de uma vez">
      <div className="flex flex-col gap-5">
        {erro && <Alert tipo="erro" mensagem={erro} onClose={() => setErro(null)} />}
        {sucesso && <Alert tipo="sucesso" mensagem={sucesso} onClose={() => setSucesso(null)} />}

        <AreaArquivos titulo="Arraste os arquivos do MEV aqui ou clique para escolher" aceita=".xlsx,.xls,.docx,.pdf,.tif,.tiff,.png,.jpg,.jpeg"
          dica="Ex.: o Excel do EDS + a micrografia TIFF + o mapa de EDS TIFF. Com várias micrografias no relatório, cada uma vira um grupo e pode ir para uma amostra diferente."
          aoEscolher={(f) => void ler(f)} desabilitado={lendo || gravando} />
        {lendo && <p className="m-0 text-[13px] text-[var(--color-neutral-600)]">Lendo os arquivos…</p>}

        {base && condicoes && (
          <>
            <p className="m-0 text-[13px]"><strong>{arquivos.map((a) => a.name).join(', ')}</strong>
              <button type="button" className="btn-icone ml-1 align-middle" title="Tirar todos os arquivos" onClick={limpar}><Trash2 size={13} /></button> · {grupos.length} grupo{grupos.length > 1 ? 's' : ''} · {base.espectros.length} espectro{base.espectros.length === 1 ? '' : 's'} · {base.imagens.length} imagen{base.imagens.length === 1 ? 'm' : 's'}
              {base.amostra && <> · amostra no relatório: <strong>{base.amostra}</strong></>}</p>
            {grupos.length > 1 && (
              <div className="aviso aviso-info">O relatório tem {grupos.length} grupos (micrografia + pontos). O nome da amostra fica dentro da imagem e não dá para ler: escolha a amostra de cada grupo.</div>
            )}
            <ListaAvisos avisos={base.problemas} />

            {grupos.map((g, gi) => (
              <CartaoGrupo key={`${arquivos.length}-${gi}`} g={g} indice={gi} total={grupos.length} sugestao={alvoFixo ? null : g.r.amostra ?? base.amostra}
                fasesDrx={g.alvo?.tipo === 'amostra' ? fasesDrx.get(g.alvo.amostra.id) ?? [] : []}
                aoMudar={(m) => mudarGrupo(gi, m)} aoMudarImagem={(ii, m) => mudarImagem(gi, ii, m)} aoMudarRotulo={(ei, t) => mudarRotulo(gi, ei, t)} />
            ))}

            <div>
              <h3 className="m-0 mb-2 text-[14px] font-bold text-[var(--color-blue-800)]">Condições gerais</h3>
              <div className="grid grid-cols-2 gap-4 md:grid-cols-6">
                <Input label="Equipamento" value={condicoes.equipamento ?? ''} onChange={(e) => setCondicoes({ ...condicoes, equipamento: e.target.value || null })} />
                <Input label="Software" value={condicoes.software ?? ''} onChange={(e) => setCondicoes({ ...condicoes, software: e.target.value || null })} />
                <Input label="Aumento" value={condicoes.aumento ?? ''} onChange={(e) => setCondicoes({ ...condicoes, aumento: e.target.value || null })} />
                <Input label="Detector" value={condicoes.detector ?? ''} onChange={(e) => setCondicoes({ ...condicoes, detector: e.target.value || null })} />
                <Input label="Tensão" unidade="kV" defaultValue={condicoes.tensao_kv == null ? '' : String(condicoes.tensao_kv).replace('.', ',')}
                  onBlur={(e) => setCondicoes({ ...condicoes, tensao_kv: numOuNull(e.target.value) })} />
                <Input label="WD" unidade="mm" defaultValue={condicoes.distancia_trabalho_mm == null ? '' : String(condicoes.distancia_trabalho_mm).replace('.', ',')}
                  onBlur={(e) => setCondicoes({ ...condicoes, distancia_trabalho_mm: numOuNull(e.target.value) })} />
              </div>
            </div>
            <LinhaCamposEnsaio valor={campos} aoMudar={setCampos} />
            <Textarea label="Descrição" value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="O que as micrografias mostram (textura, porosidade, cimentação…)" />

            <div className="flex flex-wrap items-center gap-2">
              <Button icon={<Save size={15} />} loading={gravando} disabled={temErro || !aGravar.length} onClick={() => void gravar()}>
                Gravar MEV{aGravar.length > 1 ? ` em ${aGravar.length} amostras` : !alvoFixo && aGravar[0]?.alvo ? ` em ${nomeDoAlvo(aGravar[0].alvo)}` : ''}
              </Button>
              <Button variant="secondary" onClick={limpar} disabled={gravando}>Descartar</Button>
              {!aGravar.length && <span className="text-[13px] text-[var(--color-neutral-600)]">Escolha a amostra de pelo menos um grupo (ou marque "fora do banco").</span>}
            </div>
          </>
        )}

        {!!lista.dados?.length && (
          <div>
            <h3 className="m-0 mb-2 text-[14px] font-bold text-[var(--color-blue-800)]">Análises de MEV desta amostra</h3>
            <div className="flex flex-col gap-2">
              {lista.dados.map((a) => (
                <div key={a.id} className="flex items-center gap-3 rounded-[10px] border border-[var(--color-neutral-300)] p-2">
                  <div className="flex gap-1">
                    {a.imagens.slice(0, 4).map((im) => im.url
                      ? <img key={im.id} src={im.url} alt={im.legenda ?? 'micrografia'} className="h-[48px] w-[64px] rounded bg-black object-contain" loading="lazy" />
                      : <div key={im.id} className="h-[48px] w-[64px] rounded bg-[var(--color-neutral-200)]" />)}
                  </div>
                  <div className="text-[13px]">
                    <strong>{fmtData(a.data_ensaio)}</strong> · {a.momento ?? 'sem momento'} · {[...new Set(a.eds.map((e) => e.ponto))].length} pontos de EDS · {a.imagens.length} micrografia{a.imagens.length === 1 ? '' : 's'}
                    {a.arquivo_origem && <div className="text-[12px] text-[var(--color-neutral-600)]">{a.arquivo_origem}</div>}
                  </div>
                  <button type="button" className="btn-icone perigo ml-auto" title="Excluir este MEV" onClick={() => void excluir(a)}><Trash2 size={15} /></button>
                </div>
              ))}
            </div>
          </div>
        )}
        {lista.erro && <Alert tipo="erro" mensagem={lista.erro} />}
      </div>
    </Card>
  )
}

const CartaoGrupo: React.FC<{
  g: Grupo; indice: number; total: number; fasesDrx: { mineral: string; pct: number | null }[]; sugestao: string | null
  aoMudar: (m: Partial<Grupo>) => void; aoMudarImagem: (i: number, m: Partial<ImagemMev>) => void; aoMudarRotulo: (i: number, t: string) => void
}> = ({ g, indice, total, fasesDrx, sugestao, aoMudar, aoMudarImagem, aoMudarRotulo }) => {
  const urls = useMemo(() => g.r.imagens.map((im) => (im.exibivel ? URL.createObjectURL(new Blob([im.dados as BlobPart], { type: im.mime })) : null)), [g.r.imagens])
  useEffect(() => () => urls.forEach((u) => u && URL.revokeObjectURL(u)), [urls])
  const avisosDrx = g.alvo?.tipo === 'amostra' && fasesDrx.length ? conferirDrxEds(fasesDrx, g.r.espectros) : []
  const alternar = (i: number, sim: boolean) => { const m = new Set(g.marcadas); if (sim) m.add(i); else m.delete(i); aoMudar({ marcadas: m }) }
  // pontos de EDS na foto (migração 034): micrografias e mapas marcados para gravar, quando o grupo tem espectros
  const marcaveis = g.r.espectros.length ? g.r.imagens.map((im, i) => (urls[i] && g.marcadas.has(i) && im.tipo_imagem !== 'grafico_eds' ? i : -1)).filter((i) => i >= 0) : []
  const [fotoPontos, setFotoPontos] = useState<number | null>(null)
  const [ativo, setAtivo] = useState<string | null>(null)
  const fotoAberta = fotoPontos != null && marcaveis.includes(fotoPontos) ? fotoPontos : marcaveis[0] ?? null
  const rotulos = new Set(g.r.espectros.map((e) => e.rotulo))
  const nMarcados = (i: number) => (g.r.imagens[i].pontos ?? []).filter((q) => rotulos.has(q.ponto)).length

  return (
    <div className={`rounded-[12px] border p-4 ${g.gravar ? 'border-[var(--color-blue-200)]' : 'border-dashed border-[var(--color-neutral-300)] opacity-70'}`}>
      <div className="mb-3 grid grid-cols-1 items-start gap-3 md:grid-cols-[1fr_minmax(280px,440px)_auto]">
        <h3 className="m-0 text-[15px] font-bold text-[var(--color-blue-800)]">{total > 1 ? `Grupo ${indice + 1}` : 'Conteúdo do relatório'}
          <span className="ml-2 text-[12px] font-normal text-[var(--color-neutral-600)]">{g.r.espectros.length} espectro{g.r.espectros.length === 1 ? '' : 's'} · {g.r.imagens.length} imagen{g.r.imagens.length === 1 ? 'm' : 's'}</span></h3>
        <CampoAlvo valor={g.alvo} sugestao={sugestao} aoMudar={(a) => aoMudar({ alvo: a, gravar: !!a || g.gravar })} />
        <label className="flex items-center gap-2 pt-7 text-[13px]">
          <input type="checkbox" checked={g.gravar} onChange={(e) => aoMudar({ gravar: e.target.checked })} /> gravar este grupo
        </label>
      </div>
      {g.gravar && !g.alvo && <p className="-mt-1 mb-3 text-[12px] text-[var(--color-neutral-600)]">Escolha a amostra (ou "fora do banco") para este grupo ser gravado.</p>}

      {g.r.imagens.length > 0 && (
        <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {g.r.imagens.map((im, i) => (
            <div key={i} className="rounded-[10px] border border-[var(--color-neutral-300)] p-2">
              {urls[i] ? <img src={urls[i]!} alt={im.legenda ?? im.nome} className="mb-2 block aspect-[4/3] w-full rounded bg-black object-contain" />
                : <div className="mb-2 flex aspect-[4/3] items-center justify-center rounded bg-[var(--color-neutral-100)] p-3 text-center text-[12px] text-[var(--color-neutral-600)]">
                  Formato que o navegador não mostra ({im.mime}): salve como PNG/JPEG.</div>}
              <div className="mb-2 flex flex-wrap items-center gap-2 text-[13px]">
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={g.marcadas.has(i)} onChange={(e) => alternar(i, e.target.checked)} /> gravar</label>
                <span className="tag" style={TIPO_IMAGEM[im.tipo_imagem].estilo}>{TIPO_IMAGEM[im.tipo_imagem].rotulo}</span>
                {im.original && <span className="text-[11px] text-[var(--color-neutral-600)]">TIFF original será guardado</span>}
                {!im.exibivel && <span className="tag tag-accent">salve como PNG/JPEG</span>}
                {marcaveis.includes(i) && (
                  <button type="button" className={`ml-auto inline-flex items-center gap-1 text-[12px] ${fotoAberta === i ? 'font-semibold text-[var(--color-blue-800)]' : 'text-[var(--color-neutral-600)]'}`}
                    onClick={() => setFotoPontos(i)} title="Marcar os pontos de EDS nesta foto">
                    <MapPin size={13} /> pontos {nMarcados(i)}/{g.r.espectros.length}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Input label="Legenda" value={im.legenda ?? ''} onChange={(e) => aoMudarImagem(i, { legenda: e.target.value || null })} className="!py-1" />
                <Input label="Aumento" value={im.aumento ?? ''} onChange={(e) => aoMudarImagem(i, { aumento: e.target.value || null })} className="!py-1" />
                <Input label="Detector" value={im.detector ?? ''} onChange={(e) => aoMudarImagem(i, { detector: e.target.value || null })} className="!py-1" />
                <Input label="Escala" value={im.escala ?? ''} onChange={(e) => aoMudarImagem(i, { escala: e.target.value || null })} className="!py-1" />
                <Input label="Tensão" unidade="kV" className="!py-1" defaultValue={im.tensao_kv == null ? '' : String(im.tensao_kv).replace('.', ',')}
                  onBlur={(e) => aoMudarImagem(i, { tensao_kv: numOuNull(e.target.value) })} />
                <Input label="WD" unidade="mm" className="!py-1" defaultValue={im.distancia_trabalho_mm == null ? '' : String(im.distancia_trabalho_mm).replace('.', ',')}
                  onBlur={(e) => aoMudarImagem(i, { distancia_trabalho_mm: numOuNull(e.target.value) })} />
              </div>
            </div>
          ))}
        </div>
      )}

      {fotoAberta != null && (
        <div className="mb-4 rounded-[10px] border border-[var(--color-blue-200)] p-3">
          <div className="mb-2 flex flex-wrap items-baseline gap-2">
            <h4 className="m-0 text-[14px] font-bold text-[var(--color-blue-800)]">Pontos de EDS na foto</h4>
            <span className="text-[13px]">{g.r.imagens[fotoAberta].legenda ?? g.r.imagens[fotoAberta].nome}</span>
            <span className="text-[12px] text-[var(--color-neutral-600)]">
              {nMarcados(fotoAberta)} de {g.r.espectros.length} pontos marcados · opcional: dá para gravar sem marcar todos
            </span>
          </div>
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_330px]">
            <MicrografiaComPontos key={fotoAberta} src={urls[fotoAberta]!} alt={g.r.imagens[fotoAberta].legenda ?? g.r.imagens[fotoAberta].nome}
              pontos={g.r.imagens[fotoAberta].pontos ?? []} espectros={g.r.espectros} editavel
              onChange={(p) => aoMudarImagem(fotoAberta, { pontos: p })} ativo={ativo} onAtivo={setAtivo} />
            <TabelaPontosEds espectros={g.r.espectros} ativo={ativo} onAtivo={setAtivo}
              marcados={new Set((g.r.imagens[fotoAberta].pontos ?? []).map((q) => q.ponto))} />
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {g.r.espectros.map((e, ei) => {
          const razao = razaoMgCaMg(e.elementos)
          return (
            <div key={ei} className="rounded-[10px] bg-[var(--color-neutral-100)] p-3">
              <div className="mb-2 flex items-center gap-2">
                <input className="input !w-[180px] !py-1" value={e.rotulo} aria-label="Rótulo do espectro" onChange={(ev) => aoMudarRotulo(ei, ev.target.value)} />
                <span className="tag tag-neutral">{e.tipo}</span>
                {razao != null && <span className="ml-auto text-[12px]">Mg/(Ca+Mg) = <strong>{fmt(razao, 2)}</strong></span>}
              </div>
              <table className="table">
                <thead><tr><th>Elemento</th><th>Linha</th><th className="text-right">% massa</th><th className="text-right">± σ</th><th className="text-right">% atômico</th></tr></thead>
                <tbody>
                  {e.elementos.map((x, k) => (
                    <tr key={k}><td className="font-medium">{x.elemento}</td><td>{x.linha ?? '—'}</td>
                      <td className="text-right tabular-nums">{fmt(x.pct_massa, 2)}</td><td className="text-right tabular-nums">{fmt(x.sigma_pct_massa, 2)}</td>
                      <td className="text-right tabular-nums">{fmt(x.pct_atomico, 2)}</td></tr>
                  ))}
                  {e.total_massa != null && <tr><td colSpan={2} className="font-semibold">Total</td><td className="text-right font-semibold tabular-nums">{fmt(e.total_massa, 2)}</td><td colSpan={2} /></tr>}
                </tbody>
              </table>
              <div className="mt-2 flex flex-wrap gap-1.5">{sugestaoMineral(e.elementos).map((d) => <span key={d} className="tag tag-blue">{d}</span>)}</div>
            </div>
          )
        })}
      </div>
      {avisosDrx.length > 0 && (
        <div className="mt-3 flex flex-col gap-1.5">
          {avisosDrx.map((a, i) => <div key={i} className="aviso aviso-info"><strong>Conferir com o DRX:</strong> {a.mensagem}</div>)}
        </div>
      )}
    </div>
  )
}
