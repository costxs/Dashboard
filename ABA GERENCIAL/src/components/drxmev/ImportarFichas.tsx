// Importar fichas cristalográficas de arquivos CIF (COD, ICSD, AMCSD, Materials Project) ou de planilha (CSV/Excel).
import React, { useState } from 'react'
import { Save } from 'lucide-react'
import { lerArquivosFichas, type BancoFicha, type FichaNova } from '../../drxmev/lerFichas'
import { fichasExistentes, gravarFichasImportadas } from '../../drxmev/servico'
import { Alert, Button, Modal } from '../UI'
import { fmt, mensagemErro } from '../../utils/formatacao'
import { AreaArquivos, lerArquivo } from './comum'

const BANCOS: BancoFicha[] = ['ICDD', 'COD', 'ICSD', 'AMCSD', 'outro']
type Linha = FichaNova & { marcada: boolean; existe: boolean }

export const ImportarFichas: React.FC<{ aoFechar: () => void; aoGravar: (mensagem: string) => void }> = ({ aoFechar, aoGravar }) => {
  const [linhas, setLinhas] = useState<Linha[]>([])
  const [problemas, setProblemas] = useState<string[]>([])
  const [lendo, setLendo] = useState(false)
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const ler = async (arquivos: File[]) => {
    setLendo(true); setErro(null)
    try {
      const r = await lerArquivosFichas(await Promise.all(arquivos.map(lerArquivo)))
      const ja = await fichasExistentes(r.fichas.map((f) => f.ref_code))
      setLinhas((atuais) => {
        const codigos = new Set(atuais.map((l) => l.ref_code))
        return [...atuais, ...r.fichas.filter((f) => !codigos.has(f.ref_code)).map((f) => ({ ...f, marcada: true, existe: ja.has(f.ref_code) }))]
      })
      setProblemas((p) => [...p, ...r.problemas])
    } catch (e) { setErro(mensagemErro(e)) } finally { setLendo(false) }
  }
  const mudar = (i: number, m: Partial<Linha>) => setLinhas((ls) => ls.map((l, k) => (k === i ? { ...l, ...m } : l)))
  const marcadas = linhas.filter((l) => l.marcada && l.ref_code.trim() && l.mineral.trim())

  const gravar = async () => {
    setGravando(true); setErro(null)
    try {
      const r = await gravarFichasImportadas(marcadas.map(({ marcada: _m, existe: _e, origem: _o, ...f }) => ({ ...f, ref_code: f.ref_code.trim(), mineral: f.mineral.trim() })))
      aoGravar(`Fichas importadas: ${r.novas} nova(s)${r.completadas ? `, ${r.completadas} já existente(s) completada(s) nos campos vazios` : ''}${r.iguais ? `, ${r.iguais} sem nada a acrescentar` : ''}.`)
    } catch (e) { setErro(mensagemErro(e)) } finally { setGravando(false) }
  }

  return (
    <Modal isOpen onClose={aoFechar} titulo="Importar fichas cristalográficas"
      subtitulo="Arquivos CIF (COD, ICSD, AMCSD, Materials Project) ou planilha com a coluna do código da ficha" maxWidth="max-w-6xl">
      <div className="flex max-h-[75vh] flex-col gap-4 overflow-y-auto pr-1">
        {erro && <Alert tipo="erro" mensagem={erro} onClose={() => setErro(null)} />}
        <AreaArquivos titulo="Arraste os arquivos aqui ou clique para escolher" aceita=".cif,.csv,.txt,.xlsx,.xls" desabilitado={lendo || gravando}
          dica={<>CIF: lê mineral, fórmula, célula (a, b, c, α, β, γ), grupo espacial e sistema cristalino. Planilha: colunas <em>código</em>, banco, mineral, fórmula, sistema, grupo espacial, a, b, c, α, β, γ, RIR, fonte.</>}
          aoEscolher={(f) => void ler(f)} />
        {lendo && <p className="m-0 text-[13px] text-[var(--color-neutral-600)]">Lendo…</p>}
        {problemas.length > 0 && (
          <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[13px]">
            {problemas.map((p, i) => <li key={i}><span className="tag tag-orange mr-2">AVISO</span>{p}</li>)}
          </ul>
        )}
        {linhas.length > 0 && (
          <>
            <div className="aviso aviso-info">
              Confira o <strong>código</strong>: ele precisa ser igual ao "Ref. code" que o HighScore mostra, para os DRX importados se ligarem à ficha.
              Do CIF, o código vem do número do COD/ICSD no formato do HighScore (ex.: COD 9000966 → 96-900-0966). Fichas que já existem só ganham os campos que estão vazios.
            </div>
            <div className="overflow-x-auto">
              <table className="table">
                <thead><tr><th className="w-[32px]" /><th>Código</th><th>Banco</th><th>Mineral</th><th>Fórmula</th><th>Sistema</th><th>Grupo</th><th>a · b · c (Å)</th><th>α · β · γ (°)</th><th>Situação</th></tr></thead>
                <tbody>
                  {linhas.map((l, i) => (
                    <tr key={`${l.origem}-${i}`} className={l.marcada ? '' : 'opacity-50'}>
                      <td><input type="checkbox" checked={l.marcada} aria-label={`Importar ${l.ref_code}`} onChange={(e) => mudar(i, { marcada: e.target.checked })} /></td>
                      <td><input className="input !w-[140px] !py-1 font-mono text-[12px]" value={l.ref_code} aria-label="Código" onChange={(e) => mudar(i, { ref_code: e.target.value, existe: false })} /></td>
                      <td>
                        <select className="input !w-[92px] !py-1" value={l.banco ?? ''} aria-label="Banco" onChange={(e) => mudar(i, { banco: (e.target.value || null) as BancoFicha | null })}>
                          <option value="">—</option>{BANCOS.map((b) => <option key={b} value={b}>{b}</option>)}
                        </select>
                      </td>
                      <td><input className="input !w-[140px] !py-1" value={l.mineral} aria-label="Mineral" onChange={(e) => mudar(i, { mineral: e.target.value })} /></td>
                      <td className="text-[12px]">{l.formula ?? '—'}</td>
                      <td className="text-[12px]">{l.sistema_cristalino ?? '—'}</td>
                      <td className="text-[12px]">{l.grupo_espacial ?? '—'}</td>
                      <td className="whitespace-nowrap text-[12px] tabular-nums">{[l.a_angstrom, l.b_angstrom, l.c_angstrom].map((v) => fmt(v, 4)).join(' · ')}</td>
                      <td className="whitespace-nowrap text-[12px] tabular-nums">{[l.alfa_graus, l.beta_graus, l.gama_graus].map((v) => fmt(v, 2)).join(' · ')}</td>
                      <td className="text-[12px]">{l.existe ? <span className="tag tag-neutral">já existe</span> : <span className="tag tag-blue">nova</span>}
                        <div className="text-[11px] text-[var(--color-neutral-500)]">{l.origem}</div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {linhas.some((l) => l.banco === 'ICDD' && l.marcada) && <div className="aviso aviso-info">Fichas do ICDD: confira a licença antes de copiar dados do PDF-4+.</div>}
          </>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={aoFechar} disabled={gravando}>Cancelar</Button>
          <Button icon={<Save size={15} />} loading={gravando} disabled={!marcadas.length} onClick={() => void gravar()}>Importar {marcadas.length || ''} ficha(s)</Button>
        </div>
      </div>
    </Modal>
  )
}
