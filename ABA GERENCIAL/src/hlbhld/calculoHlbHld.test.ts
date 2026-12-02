// HLB e HLD — contas puras. Valores de HLB de tensoativos conhecidos vêm da literatura publicada.
import { describe, expect, it } from 'vitest'
import {
  alphaPadrao, classificarWinsor, eacnOtimo, fSalinidade, GRUPOS_DAVIES, hlbDavies, hlbGriffinEster,
  hlbGriffinEtoxilado, hlbGriffinMassa, hlbMistura, hld, proporcaoParaHlb, salinidadeDeMolaridade,
  salinidadeOtima, temperaturaOtima, validarHld, varreduraHld, type ParametrosHld,
} from './calculoHlbHld'

describe('HLB', () => {
  it('Griffin: fração de massa, etoxilado e éster', () => {
    expect(hlbGriffinMassa(40, 100)).toBe(8)                 // 20·0,4
    expect(hlbGriffinMassa(100, 100)).toBe(20)
    expect(hlbGriffinMassa(120, 100)).toBeNull()
    expect(hlbGriffinEtoxilado(70)).toBe(14)                 // 70/5 — típico de um etoxilado bem hidrofílico
    expect(hlbGriffinEster(45, 276)).toBeCloseTo(20 * (1 - 45 / 276), 10)  // ~ monoestearato de glicerol
  })

  it('Davies: HLB = 7 + Σ grupos', () => {
    // laurato de sódio C11H23-COONa: 1 (-COO-Na+) + 11 (-CH2-/-CH3)
    const r = hlbDavies([{ grupo: '-COO- Na+', n: 1 }, { grupo: '-CH2-', n: 10 }, { grupo: '-CH3', n: 1 }])
    expect(r.hlb).toBeCloseTo(7 + 19.1 + 11 * -0.475, 10)
    expect(r.problemas).toEqual([])
    expect(GRUPOS_DAVIES['-CH2-']).toBe(-0.475)
    const faltando = hlbDavies([{ grupo: 'grupo inventado', n: 1 }])
    expect(faltando.hlb).toBeNull()
    expect(faltando.problemas[0].severidade).toBe('ERRO')
    expect(hlbDavies([{ grupo: 'novo', n: 1, valor: 5 }]).hlb).toBe(12)   // grupo com valor informado
  })

  it('mistura: a Eq. 1 do artigo (média pesada) reproduz a tabela de HLBr', () => {
    // PAWS (PPG-5-Ceteth-20) HLB 16 e Sorbitan Oleate (S80) HLB 4,3 — valores de catálogo do fabricante.
    const PAWS = 16, S80 = 4.3
    // (% do blend de 10%: PAWS, S80) -> HLBr esperado
    const tabela: [number, number, number][] = [
      [9.15, 0.85, 15], [8.29, 1.71, 14], [7.44, 2.56, 13], [6.58, 3.42, 12],
      [5.73, 4.27, 11], [4.87, 5.13, 10], [4.02, 5.98, 9], [3.16, 6.84, 8], [2.31, 7.69, 7],
    ]
    for (const [paws, s80, hlbr] of tabela)
      expect(hlbMistura([{ hlb: PAWS, fracao: paws }, { hlb: S80, fracao: s80 }])).toBeCloseTo(hlbr, 1)
    expect(hlbMistura([{ hlb: 16, fracao: 0 }, { hlb: 4.3, fracao: 0 }])).toBeNull()
  })

  it('proporção para atingir um HLB alvo', () => {
    const r = proporcaoParaHlb(4.3, 16, 14)!                 // A = S80 (lipofílico), B = PAWS (hidrofílico)
    expect(r.fracaoB).toBeCloseTo(8.29 / 10, 3)             // casa com a tabela: 82,9% de PAWS
    expect(r.fracaoA).toBeCloseTo(1.71 / 10, 3)
    expect(r.problemas).toEqual([])
    expect(proporcaoParaHlb(4.3, 16, 18)!.problemas[0].severidade).toBe('AVISO')  // fora da faixa
    expect(proporcaoParaHlb(10, 10, 10)).toBeNull()
  })
})

describe('HLD', () => {
  const base: ParametrosHld = { tipo: 'ionico', cc: -2, eacn: 8, salinidade_g_100ml: 3, temperatura_c: 25 }

  it('decompõe os termos e classifica Winsor', () => {
    const r = hld(base)
    expect(r.termos.fS).toBeCloseTo(Math.log(3), 10)
    expect(r.termos.kEacn).toBeCloseTo(0.16 * 8, 10)
    expect(r.termos.temperatura).toBe(0)
    expect(r.hld).toBeCloseTo(Math.log(3) - 1.28 - 2, 10)
    expect(r.winsor).toBe('I')                               // HLD < 0: óleo em água
    expect(classificarWinsor(0)).toBe('III')
    expect(hld({ ...base, salinidade_g_100ml: 40 }).winsor).toBe('II')  // muito sal -> A/O
  })

  it('salinidade, EACN e temperatura ótimos zeram o HLD', () => {
    const s = salinidadeOtima(base)!
    expect(hld({ ...base, salinidade_g_100ml: s }).hld).toBeCloseTo(0, 9)
    const e = eacnOtimo(base)
    expect(hld({ ...base, eacn: e }).hld).toBeCloseTo(0, 9)
    const t = temperaturaOtima(base)!
    expect(hld({ ...base, temperatura_c: t }).hld).toBeCloseTo(0, 9)
  })

  it('não-iônico (etoxilado): salinidade linear e HLD sobe com a temperatura', () => {
    const p: ParametrosHld = { tipo: 'nao_ionico', cc: 0.5, eacn: 10, salinidade_g_100ml: 2, temperatura_c: 25 }
    expect(fSalinidade(p)).toBeCloseTo(0.13 * 2, 10)
    expect(alphaPadrao('nao_ionico')).toBe(-0.06)
    expect(hld({ ...p, temperatura_c: 35 }).hld).toBeGreaterThan(hld(p).hld)   // +0,06 por °C
    expect(hld({ ...p, temperatura_c: 35 }).hld - hld(p).hld).toBeCloseTo(0.6, 10)
    expect(salinidadeOtima(p)).toBeCloseTo((0.16 * 10 - 0.06 * 0 - 0.5) / 0.13, 9)
  })

  it('"outro" (Span/APG): sem salinidade e, com α=0, sem efeito de temperatura', () => {
    const p: ParametrosHld = { tipo: 'outro', cc: -1, eacn: 6, salinidade_g_100ml: 5, temperatura_c: 60 }
    expect(fSalinidade(p)).toBe(0)
    expect(hld(p).hld).toBeCloseTo(-0.16 * 6 - 1, 10)        // não muda com S nem com T
    expect(salinidadeOtima(p)).toBeNull()
    expect(temperaturaOtima(p)).toBeNull()
  })

  it('varredura acha o cruzamento HLD = 0', () => {
    const v = varreduraHld(base, 'salinidade_g_100ml', 0.1, 60, 200)
    expect(v.cruzamento).toBeCloseTo(salinidadeOtima(base)!, 6)
    const antes = v.pontos.find((pt) => pt.x < v.cruzamento!)!
    const depois = v.pontos.find((pt) => pt.x > v.cruzamento!)!
    expect(antes.winsor).toBe('I')
    expect(depois.winsor).toBe('II')
    const vt = varreduraHld({ tipo: 'nao_ionico', cc: 0.5, eacn: 10, salinidade_g_100ml: 2, temperatura_c: 25 }, 'temperatura_c', 10, 90, 160)
    expect(vt.cruzamento).toBeCloseTo(temperaturaOtima({ tipo: 'nao_ionico', cc: 0.5, eacn: 10, salinidade_g_100ml: 2, temperatura_c: 25 })!, 6)
  })

  it('utilidades e validação', () => {
    expect(salinidadeDeMolaridade(1)).toBeCloseTo(5.844, 3)
    expect(validarHld({ ...base, salinidade_g_100ml: 0, salinidade_tensoativo_g_100ml: 0 })[0].severidade).toBe('ERRO')
    expect(validarHld({ ...base, cc: -9 }).some((a) => a.campo === 'cc')).toBe(true)
    expect(validarHld(base)).toEqual([])
  })
})
