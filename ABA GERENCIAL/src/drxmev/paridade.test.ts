// A visualização (dashboard) tem uma cópia das regras do EDS e da leitura de dados; aqui elas são conferidas com o original.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { conferirDrxEds, lerMev, razaoMgCaMg, sugestaoMineral, type ElementoEds } from './lerMev'
import { lerDrx } from './lerDrx'
import * as copia from '../visualizacao/utils/eds'
import { reduzirMinMax, resolvedorDeFase, doisThetaDeD } from '../visualizacao/components/charts/GraficoDifratograma'
import { braggDoisTheta } from './lerDrx'
import { chaveCodigo, lerPicosColados } from './servico'
import { dataParaInput } from '../components/drxmev/comum'

const F = (n: string) => new Uint8Array(readFileSync(new URL('./ficticios/' + n, import.meta.url)))

const CASOS: ElementoEds[][] = [
  [{ elemento: 'C', linha: 'K', pct_massa: 12, sigma_pct_massa: null, pct_atomico: 20 }, { elemento: 'O', linha: 'K', pct_massa: 48, sigma_pct_massa: null, pct_atomico: 60 }, { elemento: 'Ca', linha: 'K', pct_massa: 40, sigma_pct_massa: null, pct_atomico: 20 }],
  [{ elemento: 'Mg', linha: 'K', pct_massa: 13.1, sigma_pct_massa: null, pct_atomico: null }, { elemento: 'Ca', linha: 'K', pct_massa: 21.9, sigma_pct_massa: null, pct_atomico: null }, { elemento: 'O', linha: 'K', pct_massa: 52, sigma_pct_massa: null, pct_atomico: null }],
  [{ elemento: 'Si', linha: 'K', pct_massa: 36, sigma_pct_massa: null, pct_atomico: 20 }, { elemento: 'Al', linha: 'K', pct_massa: 4, sigma_pct_massa: null, pct_atomico: 2 }, { elemento: 'Fe', linha: 'K', pct_massa: 5, sigma_pct_massa: null, pct_atomico: 1.5 }, { elemento: 'S', linha: 'K', pct_massa: 5, sigma_pct_massa: null, pct_atomico: 2 }],
  [{ elemento: 'Ba', linha: 'L', pct_massa: 50, sigma_pct_massa: null, pct_atomico: 1 }, { elemento: 'S', linha: 'K', pct_massa: 12, sigma_pct_massa: null, pct_atomico: 1 }, { elemento: 'Na', linha: 'K', pct_massa: 3, sigma_pct_massa: null, pct_atomico: 2 }, { elemento: 'Cl', linha: 'K', pct_massa: 4, sigma_pct_massa: null, pct_atomico: 2 }],
]

describe('paridade das regras do EDS (gerencial × dashboard)', () => {
  it('razão Mg/(Ca+Mg) e dicas de mineral iguais', () => {
    for (const els of CASOS) {
      expect(copia.razaoMgCaMg(els)).toEqual(razaoMgCaMg(els))
      expect(copia.sugestaoMineral(els)).toEqual(sugestaoMineral(els))
    }
  })
  it('conferência DRX × EDS: mesmos avisos (só muda o separador decimal)', () => {
    const fases = [[{ mineral: 'Calcita', pct: 95 }], [{ mineral: 'Dolomita', pct: 80 }], [{ mineral: 'Calcita', pct: 100 }], [{ mineral: 'Dolomita', pct: 5 }]]
    for (const f of fases) for (const els of CASOS) {
      const esp = [{ rotulo: 'x', tipo: 'ponto' as const, elementos: els, total_massa: null, grupo: 1 }]
      const orig = conferirDrxEds(f, esp).map((a) => a.mensagem.replace(/(\d)\.(\d)/g, '$1,$2'))
      expect(copia.conferirDrxEds(f, esp)).toEqual(orig)
    }
  })
  it('relatório fictício do AZtec: dicas iguais nos dois lados', async () => {
    const r = await lerMev('XX903_mev_aztec_ficticio.docx', F('XX903_mev_aztec_ficticio.docx'))
    expect(r.espectros.length).toBeGreaterThan(0)
    for (const e of r.espectros) expect(copia.sugestaoMineral(e.elementos)).toEqual(sugestaoMineral(e.elementos))
  })
})

describe('peças das telas', () => {
  it('redução mín./máx. mantém o pico e fica perto do alvo', async () => {
    const r = await lerDrx([{ nome: 'XX901_drx_ficticio.xrdml', dados: F('XX901_drx_ficticio.xrdml') }])
    const { x, y } = r.difratograma!
    const red = reduzirMinMax(x, y, 2000)
    expect(red.length).toBeLessThanOrEqual(2002)
    expect(Math.max(...red.map((p) => p.y))).toBe(Math.max(...y))
  })
  it('pico do HighScore ("Calcite") vira a fase em português', () => {
    const f = resolvedorDeFase([{ mineral: 'Calcita', nome_original: 'Calcite', ref_code: '00-000-0001' }, { mineral: 'Quartzo', nome_original: 'Quartz', ref_code: '96-000-0003' }])
    expect(f('Calcite')).toBe('Calcita')
    expect(f('96-000-0003')).toBe('Quartzo')
    expect(f('Quartz; Calcite')).toBe('Quartzo')
    expect(f('Halite')).toBeNull()
  })
  it('2θ pela lei de Bragg igual à do leitor', () => {
    expect(doisThetaDeD(3.035, 1.789)).toBeCloseTo(braggDoisTheta(3.035, 1.789), 10)
    expect(doisThetaDeD(0.5, 1.789)).toBeNull()
  })
  it('picos de referência colados do Excel', () => {
    expect(lerPicosColados('d\t2θ\tI\thkl\n3,035\t34,35\t100\t1 0 4\n2,285\t\t18\t1 1 0')).toEqual([
      { d: 3.035, dois_theta: 34.35, i_rel: 100, hkl: '1 0 4' },
      { d: 2.285, dois_theta: null, i_rel: 18, hkl: '1 1 0' },
    ])
    expect(lerPicosColados('3.035 34.35 100 1 0 4')).toEqual([{ d: 3.035, dois_theta: 34.35, i_rel: 100, hkl: '1 0 4' }])
  })
  it('código da amostra sem hífen e data para o input', () => {
    expect(chaveCodigo('pdz-3')).toBe('PDZ3')
    expect(dataParaInput('2024-03-05T10:22:00')).toBe('2024-03-05')
    expect(dataParaInput('5/3/2024')).toBe('2024-03-05')
    expect(dataParaInput(null)).toBe('')
  })
})
