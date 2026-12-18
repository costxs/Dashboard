import React, { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Atom, ExternalLink, Gem, Layers, Link2, Microscope, X } from 'lucide-react'
import { CabecalhoPagina, Card } from '../components/UI'
import { SubAbas } from '../components/reatividade/rda/comum'
import { CampoAlvo, CampoAmostra, SeloSemVinculo } from '../components/drxmev/comum'
import { ImportarDrx } from '../components/drxmev/ImportarDrx'
import { CadastroDrx } from '../components/drxmev/CadastroDrx'
import { CadastroMev } from '../components/drxmev/CadastroMev'
import { ImportarMev } from '../components/drxmev/ImportarMev'
import { FichasCristalograficas } from '../components/drxmev/FichasCristalograficas'
import { ImportadorDrxMev } from './importador/ImportadorDrxMev'
import { DrxDaAmostra } from '../visualizacao/components/analises/DrxDaAmostra'
import { MevDaAmostra } from '../visualizacao/components/analises/MevDaAmostra'
import { useConsulta } from '../visualizacao/hooks/useConsulta'
import { chaveDoAlvo, listarDrxGeral, listarMevGeral, nomeDoAlvo, salvarPontosImagem, type Alvo, type AmostraCurta } from '../drxmev/servico'
import { vincularAmostra } from '../drxmev/gravarDrxMev'
import { supabase } from '../lib/supabase'
import { mensagemErro } from '../utils/formatacao'
import { fmt, fmtData } from '../utils/formatacao'

// DRX / MEV: quatro abas, como a Reatividade.
//   DRX  › Consultar análises | Cadastrar (digitar) | Importar arquivos
//   MEV  › Consultar análises | Cadastrar (digitar) | Importar arquivos
//   A análise vai para uma amostra do banco ou fica "fora do banco" (só o nome + o projeto; dá para vincular depois).
//   Lote (muitos arquivos, casados pelo código no nome)
//   Fichas cristalográficas (catálogo)
type Aba = 'drx' | 'mev' | 'lote' | 'fichas'
type Secao = 'consulta' | 'cadastrar' | 'importar'

const ABAS: { k: Aba; rotulo: string; icone: React.ElementType }[] = [
  { k: 'drx', rotulo: 'Difração de raios X (DRX)', icone: Atom },
  { k: 'mev', rotulo: 'Microscopia (MEV/EDS)', icone: Microscope },
  { k: 'lote', rotulo: 'Importar em lote', icone: Layers },
  { k: 'fichas', rotulo: 'Fichas cristalográficas', icone: Gem },
]
const SECOES: [Secao, string][] = [['consulta', 'Consultar análises'], ['cadastrar', 'Cadastrar (digitar)'], ['importar', 'Importar arquivos']]
const CHAVE = 'lcp.drxmev.aba'

export const DrxMevPage: React.FC = () => {
  const [params, setParams] = useSearchParams()
  const lembrada = (typeof localStorage !== 'undefined' ? localStorage.getItem(CHAVE) : null) as Aba | null
  const aba: Aba = (ABAS.some((a) => a.k === params.get('aba')) ? params.get('aba') : lembrada && ABAS.some((a) => a.k === lembrada) ? lembrada : 'drx') as Aba
  const secao: Secao = SECOES.some(([k]) => k === params.get('secao')) ? (params.get('secao') as Secao) : 'consulta'
  const [alvo, setAlvo] = useState<Alvo | null>(null)          // cadastro manual: escolhido antes
  const [fixa, setFixa] = useState<AmostraCurta | null>(null)   // importar: amostra vinda do botão "Importar" da consulta
  const [gravado, setGravado] = useState<Alvo | null>(null)     // importar: último destino gravado (para mostrar embaixo)
  const [versao, setVersao] = useState(0)

  useEffect(() => { try { localStorage.setItem(CHAVE, aba) } catch { /* sem localStorage */ } }, [aba])

  /** "Importar para esta amostra" a partir da consulta */
  const importarPara = (a: AmostraCurta) => { setFixa(a); setGravado(null); setParams({ aba, secao: 'importar' }) }
  const aoGravarImport = (a: Alvo) => { setGravado(a); setVersao((v) => v + 1) }
  const amostraDe = (a: Alvo | null) => (a?.tipo === 'amostra' ? a.amostra : null)
  const verGravado = amostraDe(gravado)

  return (
    <div className="space-y-6 animate-fade-in">
      <CabecalhoPagina
        selo="LC PETRO"
        titulo="DRX / MEV"
        subtitulo="Mineralogia por difração de raios X (X'Pert / HighScore) e microscopia eletrônica com EDS (AZtec): consulta de todas as análises, importação por amostra ou em lote e o catálogo de fichas cristalográficas."
      />

      <div className="flex flex-wrap gap-6 border-b border-[var(--color-neutral-300)]">
        {ABAS.map(({ k, rotulo, icone: Icone }) => (
          <button key={k} type="button" onClick={() => setParams({ aba: k })}
            className={`flex items-center gap-2 pb-3 text-[13px] font-semibold border-b-[3px] transition-colors cursor-pointer ${
              aba === k ? 'border-[var(--color-orange)] text-[var(--color-blue-800)]' : 'border-transparent text-[var(--color-neutral-600)] hover:text-[var(--color-blue)]'}`}>
            <Icone size={15} className={aba === k ? 'text-[var(--color-red)]' : 'text-[var(--color-neutral-400)]'} />
            {rotulo}
          </button>
        ))}
      </div>

      {(aba === 'drx' || aba === 'mev') && (
        <div className="space-y-6">
          <SubAbas abas={SECOES} ativa={secao} aoMudar={(s) => setParams({ aba, secao: s })} />
          {secao === 'consulta' && (aba === 'drx'
            ? <ConsultaDrx versao={versao} aoImportar={importarPara} />
            : <ConsultaMev versao={versao} aoImportar={importarPara} />)}

          {secao === 'cadastrar' && (
            <div className="space-y-6">
              <Card titulo="Amostra" subtitulo="Escolha a amostra do banco, ou marque &quot;fora do banco&quot; para gravar só com o nome e o projeto">
                <div className="max-w-[560px]"><CampoAlvo key={aba} valor={alvo} aoMudar={setAlvo} /></div>
              </Card>
              {alvo && (aba === 'drx'
                ? <CadastroDrx key={`c-${chaveDoAlvo(alvo)}`} alvo={alvo} aoGravar={() => setVersao((v) => v + 1)} />
                : <CadastroMev key={`c-${chaveDoAlvo(alvo)}`} alvo={alvo} aoGravar={() => setVersao((v) => v + 1)} />)}
              {amostraDe(alvo) && (aba === 'drx'
                ? <DrxDaAmostra key={`v-${amostraDe(alvo)!.id}-${versao}`} amostraId={amostraDe(alvo)!.id} />
                : <MevDaAmostra key={`v-${amostraDe(alvo)!.id}-${versao}`} amostraId={amostraDe(alvo)!.id} aoSalvarPontos={salvarPontosImagem} />)}
              {alvo?.tipo === 'fora' && versao > 0 && <p className="m-0 text-[13px] text-[var(--color-neutral-600)]">Análises fora do banco aparecem em "Consultar análises", com o selo <SeloSemVinculo />.</p>}
            </div>
          )}

          {secao === 'importar' && (
            <div className="space-y-6">
              {fixa && (
                <div className="aviso aviso-info flex items-center gap-2">Importando para a amostra <strong>{fixa.codigo}</strong>.
                  <button type="button" className="btn btn-secondary btn-sm ml-auto" onClick={() => setFixa(null)}><X size={13} /> Escolher pelo arquivo</button></div>
              )}
              {aba === 'drx'
                ? <ImportarDrx key={`i-${fixa?.id ?? 'livre'}`} amostraId={fixa?.id} codigo={fixa?.codigo} aoGravar={aoGravarImport} />
                : <ImportarMev key={`i-${fixa?.id ?? 'livre'}`} amostraId={fixa?.id} codigo={fixa?.codigo} aoGravar={aoGravarImport} />}
              {verGravado && (
                <div><h3 className="m-0 mb-3 text-[15px] font-bold text-[var(--color-blue-800)]">{verGravado.codigo}</h3>
                  {aba === 'drx'
                    ? <DrxDaAmostra key={`v-${verGravado.id}-${versao}`} amostraId={verGravado.id} />
                    : <MevDaAmostra key={`v-${verGravado.id}-${versao}`} amostraId={verGravado.id} aoSalvarPontos={salvarPontosImagem} />}</div>
              )}
              {gravado?.tipo === 'fora' && <p className="m-0 text-[13px] text-[var(--color-neutral-600)]">Gravado fora do banco como <strong>{nomeDoAlvo(gravado)}</strong>: veja em "Consultar análises".</p>}
            </div>
          )}
        </div>
      )}

      {aba === 'lote' && <ImportadorDrxMev arquivoInicial={null} aoTrocarTipo={() => undefined} aoOcupado={() => undefined} />}
      {aba === 'fichas' && <FichasCristalograficas />}
    </div>
  )
}

type Filtro = 'todas' | 'vinculadas' | 'sem'
interface LinhaBase { id: number; amostra_id: string | null; codigo: string; projeto_id: string | null; vinculada: boolean }

/** Linha clicável: abre embaixo a análise (todas as da amostra, se vinculada; só ela, se fora do banco). */
function useAberta() {
  const [aberta, setAberta] = useState<LinhaBase | null>(null)
  return { aberta, alternar: (a: LinhaBase) => setAberta((x) => (x?.id === a.id ? null : a)) }
}
const ativa = (aberta: LinhaBase | null, l: LinhaBase) => (aberta ? (aberta.vinculada ? aberta.amostra_id === l.amostra_id : aberta.id === l.id) : false)

const FiltroVinculo: React.FC<{ valor: Filtro; aoMudar: (f: Filtro) => void }> = ({ valor, aoMudar }) => (
  <select className="input !w-[150px] !py-1.5" value={valor} onChange={(e) => aoMudar(e.target.value as Filtro)} aria-label="Vínculo com o banco de amostras">
    <option value="todas">todas</option><option value="vinculadas">vinculadas</option><option value="sem">sem vínculo</option>
  </select>
)
const passaFiltro = (f: Filtro, l: LinhaBase) => f === 'todas' || (f === 'vinculadas') === l.vinculada

/** "Vincular a amostra…": busca amostras do MESMO projeto da análise e liga (vincular_analise_amostra). */
const Vincular: React.FC<{ ensaio: 'drx' | 'mev'; linha: LinhaBase; aoVincular: () => void }> = ({ ensaio, linha, aoVincular }) => {
  const [aberto, setAberto] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [indo, setIndo] = useState(false)
  if (!aberto) return <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAberto(true)}><Link2 size={13} /> Vincular a amostra…</button>
  const escolher = async (a: AmostraCurta | null) => {
    if (!a) return
    setIndo(true); setErro(null)
    try { await vincularAmostra(supabase, ensaio, linha.id, a.id); setAberto(false); aoVincular() }
    catch (e) { const m = mensagemErro(e); setErro(/outro projeto/i.test(m) ? 'Essa amostra é de outro projeto: só dá para vincular a uma amostra do mesmo projeto da análise.' : m) }
    finally { setIndo(false) }
  }
  return (
    <div className="inline-flex min-w-[260px] flex-col gap-1 text-left align-top">
      <div className="flex items-end gap-1">
        <div className="flex-1"><CampoAmostra rotulo="Amostra do mesmo projeto" valor={null} termoInicial={linha.codigo} projetoId={linha.projeto_id} aoEscolher={(a) => void escolher(a)} /></div>
        <button type="button" className="btn-icone mb-1" title="Cancelar" onClick={() => { setAberto(false); setErro(null) }}><X size={14} /></button>
      </div>
      {indo && <span className="text-[12px] text-[var(--color-neutral-600)]">Vinculando…</span>}
      {erro && <div className="aviso aviso-erro">{erro}</div>}
    </div>
  )
}

const Acoes: React.FC<{ ensaio: 'drx' | 'mev'; l: LinhaBase; aoImportar: (a: AmostraCurta) => void; aoVincular: () => void }> = ({ ensaio, l, aoImportar, aoVincular }) => {
  const navigate = useNavigate()
  return (
    <td className="whitespace-nowrap text-right" onClick={(e) => e.stopPropagation()}>
      {l.vinculada && l.amostra_id ? (
        <>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => aoImportar({ id: l.amostra_id!, codigo: l.codigo, litologia: null, projeto: null })}>Importar</button>
          <button type="button" className="btn-icone ml-1" title="Abrir a ficha da amostra" onClick={() => navigate(`/amostras/${l.amostra_id}?aba=${ensaio}`)}><ExternalLink size={14} /></button>
        </>
      ) : <Vincular ensaio={ensaio} linha={l} aoVincular={aoVincular} />}
    </td>
  )
}
const CelulaAmostra: React.FC<{ l: LinhaBase }> = ({ l }) => (
  <td className="font-heading font-extrabold text-[var(--color-red)]">{l.codigo}{!l.vinculada && <SeloSemVinculo />}</td>
)

const ConsultaDrx: React.FC<{ versao: number; aoImportar: (a: AmostraCurta) => void }> = ({ versao, aoImportar }) => {
  const lista = useConsulta(() => listarDrxGeral(), [versao])
  const [filtro, setFiltro] = useState('')
  const [vinculo, setVinculo] = useState<Filtro>('todas')
  const { aberta, alternar } = useAberta()
  const linhas = (lista.dados ?? []).filter((l) => passaFiltro(vinculo, l)
    && (!filtro.trim() || `${l.codigo} ${l.fases.map((f) => f.mineral).join(' ')}`.toLowerCase().includes(filtro.trim().toLowerCase())))

  return (
    <div className="space-y-6">
      <Card titulo="Análises de DRX" subtitulo={lista.dados ? `${lista.dados.length} análise(s) · clique numa linha para ver o difratograma` : 'Carregando…'}
        icone={<Atom size={18} />}
        acoes={<div className="flex gap-2"><FiltroVinculo valor={vinculo} aoMudar={setVinculo} />
          <input className="input !w-[240px] !py-1.5" placeholder="Filtrar por amostra ou mineral" value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Filtrar" /></div>}>
        {lista.erro ? <div className="aviso aviso-erro">{lista.erro}</div>
          : !linhas.length ? <p className="m-0 py-6 text-center text-[13px] text-[var(--color-neutral-500)]">
            {lista.carregando ? 'Carregando…' : lista.dados?.length ? 'Nenhuma análise com esse filtro.' : 'Nenhuma análise de DRX ainda. Use "Cadastrar (digitar)", "Importar arquivos" ou a aba "Importar em lote".'}</p>
          : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead><tr><th>Amostra</th><th>Data</th><th>Momento</th><th>Método</th><th>Fases</th><th /></tr></thead>
                <tbody>
                  {linhas.map((l) => (
                    <tr key={l.id} className={`lcp-row cursor-pointer ${ativa(aberta, l) ? 'bg-[var(--color-blue-50)]' : ''}`} onClick={() => alternar(l)}>
                      <CelulaAmostra l={l} />
                      <td>{fmtData(l.data_ensaio)}</td><td>{l.momento ?? '—'}</td><td>{l.metodo ?? '—'}</td>
                      <td className="text-[13px]">{l.fases.map((f) => (f.pct != null ? `${f.mineral} ${fmt(f.pct, 1)}%` : f.mineral)).join(' · ') || '—'}</td>
                      <Acoes ensaio="drx" l={l} aoImportar={aoImportar} aoVincular={lista.recarregar} />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </Card>
      {aberta && <div><h3 className="m-0 mb-3 text-[15px] font-bold text-[var(--color-blue-800)]">{aberta.codigo}{!aberta.vinculada && <SeloSemVinculo />}</h3>
        {aberta.vinculada && aberta.amostra_id
          ? <DrxDaAmostra key={`a-${aberta.amostra_id}-${versao}`} amostraId={aberta.amostra_id} />
          : <DrxDaAmostra key={`i-${aberta.id}-${versao}`} analiseId={aberta.id} />}</div>}
    </div>
  )
}

const ConsultaMev: React.FC<{ versao: number; aoImportar: (a: AmostraCurta) => void }> = ({ versao, aoImportar }) => {
  const lista = useConsulta(() => listarMevGeral(), [versao])
  const [filtro, setFiltro] = useState('')
  const [vinculo, setVinculo] = useState<Filtro>('todas')
  const { aberta, alternar } = useAberta()
  const linhas = (lista.dados ?? []).filter((l) => passaFiltro(vinculo, l) && (!filtro.trim() || l.codigo.toLowerCase().includes(filtro.trim().toLowerCase())))

  return (
    <div className="space-y-6">
      <Card titulo="Análises de MEV/EDS" subtitulo={lista.dados ? `${lista.dados.length} análise(s) · clique numa linha para ver as imagens e o EDS` : 'Carregando…'}
        icone={<Microscope size={18} />}
        acoes={<div className="flex gap-2"><FiltroVinculo valor={vinculo} aoMudar={setVinculo} />
          <input className="input !w-[240px] !py-1.5" placeholder="Filtrar por amostra" value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Filtrar" /></div>}>
        {lista.erro ? <div className="aviso aviso-erro">{lista.erro}</div>
          : !linhas.length ? <p className="m-0 py-6 text-center text-[13px] text-[var(--color-neutral-500)]">
            {lista.carregando ? 'Carregando…' : lista.dados?.length ? 'Nenhuma análise com esse filtro.' : 'Nenhuma análise de MEV ainda. Use "Cadastrar (digitar)", "Importar arquivos" ou a aba "Importar em lote".'}</p>
          : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead><tr><th>Amostra</th><th>Data</th><th>Momento</th><th>Aumento</th><th className="text-right">Pontos de EDS</th><th className="text-right">Imagens</th><th>Arquivo</th><th /></tr></thead>
                <tbody>
                  {linhas.map((l) => (
                    <tr key={l.id} className={`lcp-row cursor-pointer ${ativa(aberta, l) ? 'bg-[var(--color-blue-50)]' : ''}`} onClick={() => alternar(l)}>
                      <CelulaAmostra l={l} />
                      <td>{fmtData(l.data_ensaio)}</td><td>{l.momento ?? '—'}</td><td>{l.aumento ?? '—'}</td>
                      <td className="text-right tabular-nums">{l.n_pontos}</td><td className="text-right tabular-nums">{l.n_imagens}</td>
                      <td className="text-[12px] text-[var(--color-neutral-600)]">{l.arquivo_origem ?? '—'}</td>
                      <Acoes ensaio="mev" l={l} aoImportar={aoImportar} aoVincular={lista.recarregar} />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </Card>
      {aberta && <div><h3 className="m-0 mb-3 text-[15px] font-bold text-[var(--color-blue-800)]">{aberta.codigo}{!aberta.vinculada && <SeloSemVinculo />}</h3>
        {aberta.vinculada && aberta.amostra_id
          ? <MevDaAmostra key={`a-${aberta.amostra_id}-${versao}`} amostraId={aberta.amostra_id} aoSalvarPontos={salvarPontosImagem} />
          : <MevDaAmostra key={`i-${aberta.id}-${versao}`} analiseId={aberta.id} aoSalvarPontos={salvarPontosImagem} />}</div>}
    </div>
  )
}
