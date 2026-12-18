import { describe, expect, it } from 'vitest'
import { lerArquivosFichas, lerCif, lerTabelaFichas, sistemaPeloGrupo } from './lerFichas'
import { lerEdsColado } from '../components/drxmev/CadastroMev'

const CIF_COD = `#------------------------------------------------------------------------------
data_9000966
loop_
_publ_author_name
'Graf, D. L.'
_publ_section_title
;
 Crystallographic tables for the rhombohedral carbonates
;
_journal_name_full               'American Mineralogist'
_journal_year                    1961
_chemical_formula_sum            'C Ca O3'
_chemical_name_mineral           Calcite
_space_group_IT_number           167
_symmetry_space_group_name_H-M   'R -3 c :H'
_cell_angle_alpha                90
_cell_angle_beta                 90
_cell_angle_gamma                120
_cell_length_a                   4.9900(2)
_cell_length_b                   4.99
_cell_length_c                   17.0615(5)
_cod_database_code               9000966
loop_
_atom_site_label
_atom_site_fract_x
Ca 0.00000
C 0.00000
`

describe('fichas: CIF', () => {
  it('lê célula, grupo, sistema, mineral e código no formato do HighScore', () => {
    const [f] = lerCif('calcite.cif', CIF_COD)
    expect(f.ref_code).toBe('96-900-0966')
    expect(f.banco).toBe('COD')
    expect(f.mineral).toBe('Calcita')
    expect(f.nome_original).toBe('Calcite')
    expect(f.formula).toBe('C Ca O3')
    expect(f.grupo_espacial).toBe('R -3 c :H')
    expect(f.sistema_cristalino).toBe('trigonal (romboédrico)')
    expect(f.a_angstrom).toBe(4.99)
    expect(f.c_angstrom).toBe(17.0615)
    expect(f.gama_graus).toBe(120)
    expect(f.observacoes).toBe('Crystallographic tables for the rhombohedral carbonates')
    expect(f.fonte).toBe('COD · American Mineralogist · 1961')
  })
  it('ICSD e vários blocos no mesmo arquivo', () => {
    const t = 'data_a\n_database_code_ICSD 12345\n_chemical_name_mineral Quartz\n_chemical_formula_sum \'O2 Si\'\n_space_group_IT_number 154\n' +
      'data_b\n_database_code_ICSD 40112\n_chemical_name_mineral Dolomite\n'
    const fs = lerCif('x.cif', t)
    expect(fs.map((f) => f.ref_code)).toEqual(['98-001-2345', '98-004-0112'])
    expect(fs.map((f) => f.mineral)).toEqual(['Quartzo', 'Dolomita'])
    expect(fs[0].sistema_cristalino).toBe('trigonal (romboédrico)')
  })
  it('sistema pelo número do grupo', () => {
    expect(sistemaPeloGrupo(2)).toBe('triclínico')
    expect(sistemaPeloGrupo(225)).toBe('cúbico')
    expect(sistemaPeloGrupo(300)).toBeNull()
  })
})

describe('fichas: planilha', () => {
  it('acha o cabeçalho e lê números com vírgula', () => {
    const fs = lerTabelaFichas('fichas.xlsx', [
      ['Catálogo de fichas'],
      ['Código', 'Mineral', 'Fórmula', 'Sistema', 'a', 'c', 'RIR'],
      ['00-005-0586', 'Calcita', 'CaCO3', 'trigonal', '4,989', '17,062', '2,0'],
      ['', 'linha sem código'],
      ['96-900-0967', 'Dolomita', null, null, null, null, null],
    ])
    expect(fs).toHaveLength(2)
    expect(fs[0]).toMatchObject({ ref_code: '00-005-0586', banco: 'ICDD', mineral: 'Calcita', a_angstrom: 4.989, c_angstrom: 17.062, rir: 2 })
    expect(fs[1]).toMatchObject({ ref_code: '96-900-0967', banco: 'COD', mineral: 'Dolomita' })
  })
  it('código repetido entre arquivos fica só uma vez', async () => {
    const cif = new TextEncoder().encode(CIF_COD)
    const r = await lerArquivosFichas([{ nome: 'a.cif', dados: cif }, { nome: 'b.cif', dados: cif }])
    expect(r.fichas).toHaveLength(1)
    expect(r.problemas[0]).toMatch(/repetido/)
  })
})

describe('MEV: EDS colado do Excel', () => {
  it('com ponto, sigma e atômico', () => {
    const l = lerEdsColado('Ponto\tElemento\t% massa\tσ\t% atômico\nSpectrum 1\tCa K\t40,1\t0,3\t20,04\nSpectrum 1\tO\t47,9\t0,4\t59,96', 'Ponto 1')
    expect(l).toEqual([
      { ponto: 'Spectrum 1', tipo: 'ponto', elemento: 'Ca', linha: 'K', massa: '40,1', sigma: '0,3', atomico: '20,04' },
      { ponto: 'Spectrum 1', tipo: 'ponto', elemento: 'O', linha: '', massa: '47,9', sigma: '0,4', atomico: '59,96' },
    ])
  })
  it('só elemento, massa e atômico vão para o ponto atual', () => {
    const l = lerEdsColado('Mg;13,1;9,95\nlixo sem número', 'Ponto 2')
    expect(l).toEqual([{ ponto: 'Ponto 2', tipo: 'ponto', elemento: 'Mg', linha: '', massa: '13,1', sigma: '', atomico: '9,95' }])
  })
})
