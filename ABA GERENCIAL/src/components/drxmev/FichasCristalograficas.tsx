// Catálogos › "Fichas cristalográficas": as fichas que o HighScore usou nos DRX importados, completáveis à mão.
import React, { useState } from 'react'
import { FileUp, Gem, Pencil, Plus, Save } from 'lucide-react'
import { criarFicha, lerPicosColados, listarFichas, salvarFicha, type FichaLinha } from '../../drxmev/servico'
import { bancoDoTexto } from '../../drxmev/lerFichas'
import { ImportarFichas } from './ImportarFichas'
import { useConsulta } from '../../visualizacao/hooks/useConsulta'
import { Alert, Button, Card, Input, Modal, Select, Textarea } from '../UI'
import { fmt, mensagemErro, paraNumero } from '../../utils/formatacao'

type Ficha = FichaLinha & { n_analises: number }
const FICHA_VAZIA: Ficha = {
  id: 0, ref_code: '', banco: null, mineral: '', nome_original: null, formula: null, sistema_cristalino: null, grupo_espacial: null,
  a_angstrom: null, b_angstrom: null, c_angstrom: null, alfa_graus: null, beta_graus: null, gama_graus: null,
  rir: null, picos_referencia: null, fonte: null, observacoes: null, n_analises: 0,
}
const NUMERICOS = [
  ['a_angstrom', 'a', 'Å'], ['b_angstrom', 'b', 'Å'], ['c_angstrom', 'c', 'Å'],
  ['alfa_graus', 'α', '°'], ['beta_graus', 'β', '°'], ['gama_graus', 'γ', '°'], ['rir', 'RIR (I/Ic)', ''],
] as const
type CampoNum = (typeof NUMERICOS)[number][0]
const SISTEMAS = ['cúbico', 'tetragonal', 'ortorrômbico', 'hexagonal', 'trigonal (romboédrico)', 'monoclínico', 'triclínico']
const BANCOS = ['ICDD', 'COD', 'ICSD', 'AMCSD', 'outro']

const picosParaTexto = (p: FichaLinha['picos_referencia']) =>
  (p ?? []).map((x) => [x.d, x.dois_theta, x.i_rel].map((v) => (v == null ? '' : String(v).replace('.', ','))).concat(x.hkl ?? '').join('\t')).join('\n')

export const FichasCristalograficas: React.FC = () => {
  const lista = useConsulta(() => listarFichas(), [])
  const [editando, setEditando] = useState<Ficha | null>(null)
  const [filtro, setFiltro] = useState('')
  const [ok, setOk] = useState<string | null>(null)
  const [importando, setImportando] = useState(false)
  const fichas = (lista.dados ?? []).filter((f) => !filtro.trim() || `${f.ref_code} ${f.mineral} ${f.formula ?? ''}`.toLowerCase().includes(filtro.trim().toLowerCase()))

  return (
    <Card titulo="Fichas cristalográficas" subtitulo="Criadas sozinhas a cada DRX importado; complete sistema cristalino, célula, RIR e picos de referência"
      icone={<Gem size={18} />}
      acoes={<>
        <input className="input !w-[220px] !py-1.5" placeholder="Filtrar por código ou mineral" value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Filtrar fichas" />
        <Button size="sm" variant="secondary" icon={<FileUp size={14} />} onClick={() => setImportando(true)}>Importar fichas</Button>
        <Button size="sm" variant="blue" icon={<Plus size={14} />} onClick={() => setEditando(FICHA_VAZIA)}>Nova ficha</Button>
      </>}>
      {ok && <div className="mb-3"><Alert tipo="sucesso" mensagem={ok} onClose={() => setOk(null)} /></div>}
      {lista.erro ? <Alert tipo="erro" mensagem={`Não consegui ler as fichas (a migração 032 já foi aplicada?): ${lista.erro}`} />
        : lista.carregando && !lista.dados ? <p className="m-0 text-[13px] text-[var(--color-neutral-600)]">Carregando…</p>
        : !fichas.length ? <p className="m-0 py-4 text-center text-[13px] text-[var(--color-neutral-500)]">{lista.dados?.length ? 'Nenhuma ficha com esse filtro.' : 'Nenhuma ficha ainda: crie uma em "Nova ficha", importe arquivos CIF ou planilha em "Importar fichas", ou importe um DRX com fases.'}</p>
        : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>Código</th><th>Banco</th><th>Mineral</th><th>Fórmula</th><th>Sistema cristalino</th><th className="text-right">Picos ref.</th><th className="text-right">Análises</th><th /></tr></thead>
              <tbody>
                {fichas.map((f) => (
                  <tr key={f.id}>
                    <td className="font-mono text-[12px]">{f.ref_code}</td><td>{f.banco ?? '—'}</td><td className="font-medium">{f.mineral}</td>
                    <td className="text-[12px]">{f.formula ?? '—'}</td><td>{f.sistema_cristalino ?? '—'}</td>
                    <td className="text-right tabular-nums">{f.picos_referencia?.length ?? 0}</td>
                    <td className="text-right tabular-nums">{f.n_analises}</td>
                    <td className="text-right"><button type="button" className="btn-icone" title="Editar ficha" onClick={() => setEditando(f)}><Pencil size={14} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      {editando && (
        <EditarFicha ficha={editando} aoFechar={() => setEditando(null)}
          aoSalvar={(ref) => { setOk(`Ficha ${ref} salva.`); setEditando(null); lista.recarregar() }} />
      )}
      {importando && <ImportarFichas aoFechar={() => setImportando(false)} aoGravar={(msg) => { setOk(msg); setImportando(false); lista.recarregar() }} />}
    </Card>
  )
}

const EditarFicha: React.FC<{ ficha: Ficha; aoFechar: () => void; aoSalvar: (ref: string) => void }> = ({ ficha, aoFechar, aoSalvar }) => {
  const nova = ficha.id === 0
  const [ref, setRef] = useState(ficha.ref_code)
  const [f, setF] = useState({
    mineral: ficha.mineral, banco: ficha.banco ?? '', formula: ficha.formula ?? '', sistema_cristalino: ficha.sistema_cristalino ?? '',
    grupo_espacial: ficha.grupo_espacial ?? '', fonte: ficha.fonte ?? '', observacoes: ficha.observacoes ?? '',
  })
  const [nums, setNums] = useState<Record<CampoNum, string>>(() =>
    Object.fromEntries(NUMERICOS.map(([k]) => [k, ficha[k] == null ? '' : String(ficha[k]).replace('.', ',')])) as Record<CampoNum, string>)
  const [picosTexto, setPicosTexto] = useState(picosParaTexto(ficha.picos_referencia))
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const picos = lerPicosColados(picosTexto)
  const ehIcdd = (f.banco || ficha.banco) === 'ICDD'

  const salvar = async () => {
    const valores: Partial<Record<CampoNum, number | null>> = {}
    for (const [k, rotulo] of NUMERICOS) {
      const v = paraNumero(nums[k])
      if (v != null && Number.isNaN(v)) { setErro(`${rotulo}: número inválido`); return }
      valores[k] = v
    }
    if (nova && !ref.trim()) { setErro('Informe o código da ficha (ex.: 96-900-0967 ou 00-005-0586)'); return }
    if (!f.mineral.trim()) { setErro('Informe o mineral'); return }
    setSalvando(true); setErro(null)
    try {
      const campos = {
        mineral: f.mineral.trim(), banco: f.banco || null, formula: f.formula.trim() || null, sistema_cristalino: f.sistema_cristalino || null,
        grupo_espacial: f.grupo_espacial.trim() || null, fonte: f.fonte.trim() || null, observacoes: f.observacoes.trim() || null,
        rir: null, a_angstrom: null, b_angstrom: null, c_angstrom: null, alfa_graus: null, beta_graus: null, gama_graus: null,
        ...valores, picos_referencia: picos.length ? picos : null,
      }
      if (nova) await criarFicha({ ...campos, ref_code: ref.trim(), nome_original: null })
      else await salvarFicha(ficha.id, campos)
      aoSalvar(nova ? ref.trim() : ficha.ref_code)
    } catch (e) { setErro(mensagemErro(e)) } finally { setSalvando(false) }
  }

  return (
    <Modal isOpen onClose={aoFechar} titulo={nova ? 'Nova ficha cristalográfica' : `Ficha ${ficha.ref_code}`}
      subtitulo={nova ? 'Use o mesmo código que o HighScore mostra (Ref. code), para os DRX importados se ligarem a ela' : `${ficha.nome_original ?? ficha.mineral} · usada em ${ficha.n_analises} análise${ficha.n_analises === 1 ? '' : 's'}`} maxWidth="max-w-3xl">
      <div className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto pr-1">
        {erro && <Alert tipo="erro" mensagem={erro} onClose={() => setErro(null)} />}
        {nova && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <Input label="Código da ficha" obrigatorio value={ref} placeholder="96-900-0967"
              onChange={(e) => { setRef(e.target.value); if (!f.banco) setF((x) => ({ ...x, banco: bancoDoTexto(null, e.target.value.trim()) ?? '' })) }} />
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <Input label="Mineral" obrigatorio value={f.mineral} onChange={(e) => setF({ ...f, mineral: e.target.value })} />
          <Select label="Banco" value={f.banco} onChange={(e) => setF({ ...f, banco: e.target.value })}>
            <option value="">—</option>{BANCOS.map((b) => <option key={b} value={b}>{b}</option>)}
          </Select>
          <Input label="Fórmula" value={f.formula} onChange={(e) => setF({ ...f, formula: e.target.value })} />
          <Select label="Sistema cristalino" value={f.sistema_cristalino} onChange={(e) => setF({ ...f, sistema_cristalino: e.target.value })}>
            <option value="">—</option>{[...new Set([...SISTEMAS, f.sistema_cristalino].filter(Boolean))].map((s) => <option key={s} value={s}>{s}</option>)}
          </Select>
          <Input label="Grupo espacial" value={f.grupo_espacial} placeholder="ex.: R-3c" onChange={(e) => setF({ ...f, grupo_espacial: e.target.value })} />
          <Input label="Fonte" value={f.fonte} onChange={(e) => setF({ ...f, fonte: e.target.value })} />
        </div>
        <div className="grid grid-cols-3 gap-3 md:grid-cols-7">
          {NUMERICOS.map(([k, rotulo, unidade]) => (
            <Input key={k} label={rotulo} unidade={unidade || undefined} value={nums[k]} onChange={(e) => setNums({ ...nums, [k]: e.target.value })} />
          ))}
        </div>
        <div>
          {ehIcdd && <div className="aviso aviso-info mb-2">Confira a licença do ICDD antes de copiar picos de referência.</div>}
          <Textarea label="Picos de referência" rows={6} value={picosTexto} onChange={(e) => setPicosTexto(e.target.value)}
            placeholder={'Cole do Excel: d (Å) | 2θ (°) | I rel. (%) | hkl\n3,035\t34,35\t100\t1 0 4'} className="font-mono text-[12px]" />
          <p className="m-0 mt-1 text-[12px] text-[var(--color-neutral-600)]">
            {picos.length} pico{picos.length === 1 ? '' : 's'} reconhecido{picos.length === 1 ? '' : 's'}
            {picos.length > 0 && ` (maior I rel.: ${fmt(Math.max(...picos.map((p) => p.i_rel ?? 0)), 0)}%)`}. Sem 2θ, o dashboard calcula pela lei de Bragg com o λ da análise.
          </p>
        </div>
        <Textarea label="Observações" value={f.observacoes} onChange={(e) => setF({ ...f, observacoes: e.target.value })} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={aoFechar}>Cancelar</Button>
          <Button icon={<Save size={15} />} loading={salvando} onClick={() => void salvar()}>Salvar ficha</Button>
        </div>
      </div>
    </Modal>
  )
}
