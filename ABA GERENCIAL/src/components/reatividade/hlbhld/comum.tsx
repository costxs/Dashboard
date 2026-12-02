// Peças comuns da sub-aba HLB / HLD (Reatividade): leitura do catálogo de tensoativos, rótulos e o selo de Winsor.
// As contas ficam em src/hlbhld/calculoHlbHld.ts; a gravação em src/hlbhld/gravarHlbHld.ts (migração 031).
import React from 'react'
import { supabase } from '../../../lib/supabase'
import type { TipoTensoativo, Winsor } from '../../../hlbhld/calculoHlbHld'
import type { Tensoativo } from '../../../hlbhld/gravarHlbHld'

export type TensoativoLinha = Required<Pick<Tensoativo, 'id' | 'nome' | 'tipo'>> & Tensoativo

export async function listarTensoativos(): Promise<TensoativoLinha[]> {
  const { data, error } = await supabase.from('tensoativos').select('*').order('nome')
  if (error) throw new Error(`Não foi possível ler o catálogo de tensoativos: ${error.message}. A migração 031 já foi aplicada?`)
  return (data ?? []) as TensoativoLinha[]
}

export const ROTULO_TIPO: Record<TipoTensoativo, string> = {
  ionico: 'Iônico',
  nao_ionico: 'Não-iônico (etoxilado)',
  outro: 'Outro (Span, APG…)',
}

export const ROTULO_METODO: Record<string, string> = {
  griffin: 'Griffin',
  davies: 'Davies',
  mistura: 'Mistura',
  catalogo: 'Catálogo',
}

/** Número com vírgula e casas fixas (HLD e Cc com 2). */
export function fixo(v: number | null | undefined, casas = 2): string {
  if (v == null || !Number.isFinite(v)) return '—'
  return v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })
}

export const COR_WINSOR: Record<Winsor, string> = { I: '#2a78d6', III: '#1a9e5c', II: '#eb6834' }
const TEXTO_WINSOR: Record<Winsor, string> = { I: 'Winsor I · O/A', III: 'Winsor III · ótimo', II: 'Winsor II · A/O' }

export const SeloWinsor: React.FC<{ winsor: Winsor | null | undefined; grande?: boolean }> = ({ winsor, grande }) =>
  winsor ? (
    <span
      className={`inline-block rounded-full font-bold text-white ${grande ? 'px-3 py-1 text-[13px]' : 'px-2.5 py-0.5 text-[12px]'}`}
      style={{ background: COR_WINSOR[winsor] }}
    >
      {TEXTO_WINSOR[winsor]}
    </span>
  ) : (
    <span className="text-[var(--color-neutral-500)]">—</span>
  )
