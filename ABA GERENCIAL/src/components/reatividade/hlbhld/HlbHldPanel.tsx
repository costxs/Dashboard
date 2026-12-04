// REATIVIDADE › HLB / HLD: caracterização de tensoativos para escolher a formulação água / óleo / tensoativo
// (o mesmo mundo dos diagramas ternários). Três seções sobre o mesmo catálogo de tensoativos:
//   Tensoativos (HLB por Griffin/Davies/catálogo + Cc) | HLB (blend → HLBr) | HLD (cenário → Winsor, ótimos, varredura)
// A ciência está em lcpetro_hlb_hld/ANALISE.md; as contas em src/hlbhld/calculoHlbHld.ts; migração 031.
import React, { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../../context/AuthContext'
import { listarProjetos } from '../../../servicos/api'
import { useContexto } from '../../../store/useContexto'
import type { Projeto } from '../../../tipos/banco'
import { mensagemErro } from '../../../utils/formatacao'
import { Alert } from '../../UI'
import { SubAbas } from '../rda/comum'
import { CatalogoTensoativos } from './CatalogoTensoativos'
import { CenarioHldSecao } from './CenarioHldSecao'
import { listarTensoativos, type TensoativoLinha } from './comum'
import { FormulacaoHlbSecao } from './FormulacaoHlbSecao'
import { SobreHlbHld } from './SobreHlbHld'

export type SecaoHlbHld = 'hlb' | 'hld' | 'tensoativos' | 'sobre'
export const SECOES_HLBHLD: [SecaoHlbHld, string][] = [['hlb', 'HLB · formulação'], ['hld', 'HLD · cenário'], ['tensoativos', 'Tensoativos'], ['sobre', 'Sobre']]

export const HlbHldPanel: React.FC<{ secao: SecaoHlbHld; aoMudarSecao: (s: SecaoHlbHld) => void }> = ({ secao, aoMudarSecao }) => {
  const { editor } = useAuth()
  const empresaId = useContexto((s) => s.empresaId)
  const projetoContexto = useContexto((s) => s.projetoId)
  const [tensoativos, setTensoativos] = useState<TensoativoLinha[]>([])
  const [projetos, setProjetos] = useState<Projeto[]>([])
  const [projetoId, setProjetoId] = useState(projetoContexto ?? '')
  const [erro, setErro] = useState<string | null>(null)

  const carregarTensoativos = useCallback(async () => {
    try { setTensoativos(await listarTensoativos()); setErro(null) } catch (e) { setErro(mensagemErro(e)) }
  }, [])

  useEffect(() => { void carregarTensoativos() }, [carregarTensoativos])
  useEffect(() => {
    void listarProjetos(empresaId ?? undefined, true).then((prjs) => {
      setProjetos(prjs)
      setProjetoId((atual) => projetoContexto ?? (atual && prjs.some((p) => p.id === atual) ? atual : prjs[0]?.id ?? ''))
    }).catch(() => setProjetos([]))
  }, [empresaId, projetoContexto])

  const comum = { tensoativos, projetos, projetoId, aoMudarProjeto: setProjetoId, editor }
  return (
    <div className="space-y-6">
      <SubAbas abas={SECOES_HLBHLD} ativa={secao} aoMudar={aoMudarSecao} />
      {erro && <Alert tipo="erro" mensagem={erro} />}
      {secao === 'hlb' && <FormulacaoHlbSecao {...comum} />}
      {secao === 'hld' && <CenarioHldSecao {...comum} />}
      {secao === 'sobre' && <SobreHlbHld />}
      {secao === 'tensoativos' && <CatalogoTensoativos tensoativos={tensoativos} aoMudar={carregarTensoativos} />}
    </div>
  )
}
