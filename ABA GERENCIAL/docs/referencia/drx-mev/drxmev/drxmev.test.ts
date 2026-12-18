// DRX e MEV: leitura dos arquivos e gravação no banco. Só arquivos FICTÍCIOS (gerar_ficticios.py).
// A parte "no banco" roda só com PGPORTA_DRXMEV apontando para um PostgreSQL VAZIO com as migrações 001–025.
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { sbPg, semearUsuarios } from '../teste/sbPg'
import { lerDocumento, num } from './documento'
import { bancoDaFicha, braggD, braggDoisTheta, codigoNoNome, lerDrx, mineralPt } from './lerDrx'
import { aumentoPadrao, chaveAmostra, conferirDrxEds, lerCondicoes, lerElemento, lerMev, lerMevArquivos, massaParaAtomico, razaoMgCaMg, separarGrupos, sugestaoMineral } from './lerMev'
import { lambdaDoAnodo } from './lerDrx'
import { gravarDrx, gravarMev, salvarPontos, vincularAmostra } from './gravarDrxMev'

const ESP = JSON.parse(readFileSync(new URL('./ficticios/esperado.json', import.meta.url), 'utf8'))
const F = (n: string) => ({ nome: n, dados: new Uint8Array(readFileSync(new URL('./ficticios/' + n, import.meta.url))) })
const DRX_SOLTOS = ['XX901_drx_ficticio.xrdml', 'XX901_peak_list_ficticio.csv', 'XX901_pattern_list_ficticio.csv']

describe('utilidades', () => {
  it('números em formato brasileiro e americano', () => {
    expect([num('4,255'), num('1.234,5'), num('1,234.5'), num('5,1E-07'), num('—'), num('n.d.'), num(' 29.41 ')]).toEqual([4.255, 1234.5, 1234.5, 5.1e-7, null, null, 29.41])
  })
  it('lei de Bragg ida e volta', () => {
    expect(braggD(29.41, 1.5406)).toBeCloseTo(3.0346, 3)
    expect(braggDoisTheta(braggD(43.16, 1.5406), 1.5406)).toBeCloseTo(43.16, 10)
  })
  it('mineral, banco da ficha e código da amostra', () => {
    expect([mineralPt('Calcite', null), mineralPt('Dolomite', null), mineralPt('Quartz low', null), mineralPt('Calcite, magnesian', null)]).toEqual(['Calcita', 'Dolomita', 'Quartzo', 'Calcita magnesiana'])
    expect([mineralPt('Calcium Carbonate', 'Ca ( C O3 )'), mineralPt('X desconhecido', 'Ca Mg ( C O3 )2'), mineralPt('Composto Z', null)]).toEqual(['Calcita', 'Dolomita', 'Composto Z'])
    expect([bancoDaFicha('00-005-0000'), bancoDaFicha('96-900-0000'), bancoDaFicha('98-000-0000'), bancoDaFicha('ABC')]).toEqual(['ICDD', 'COD', 'ICSD', null])
    expect([codigoNoNome('ZZ150_DRX.xrdml'), codigoNoNome('ZZ144 - 100.xlsx'), codigoNoNome('relatorio.docx')]).toEqual(['ZZ150', 'ZZ144', null])
  })
  it('elementos e condições do MEV', () => {
    expect([lerElemento('Ca'), lerElemento('Ca K'), lerElemento('Calcium'), lerElemento('Oxigênio'), lerElemento('Total'), lerElemento('Xx')])
      .toEqual([{ elemento: 'Ca', linha: null }, { elemento: 'Ca', linha: 'K' }, { elemento: 'Ca', linha: null }, { elemento: 'O', linha: null }, null, null])
    expect([aumentoPadrao('x 500'), aumentoPadrao('2.00 kx'), aumentoPadrao('2,5kX'), aumentoPadrao('1000 X')]).toEqual(['500x', '2000x', '2500x', '1000x'])
    expect(lerCondicoes('Mag = 500x, EHT = 15.00 kV, WD = 10.2 mm, Detector = BSE, barra de 100 µm'))
      .toEqual({ aumento: '500x', detector: 'BSE', tensao_kv: 15, distancia_trabalho_mm: 10.2, escala: '100 µm' })
  })
})

describe('DRX — leitura', () => {
  it('xrdml + Peak List + Pattern List (arquivos soltos)', async () => {
    const r = await lerDrx(DRX_SOLTOS.map(F))
    expect(r.problemas).toEqual([])
    expect(r.parametros).toMatchObject({ amostra: 'XX901', data_medicao: '2026-03-10', anodo: 'Cu', kalpha1_angstrom: 1.540598, tensao_kv: 40, corrente_ma: 30,
      inicio_2theta: 5, passo_2theta: 0.0167, tempo_passo_s: 25, tipo_varredura: 'Continuous', software: "X'Pert HighScore" })
    expect(r.difratograma!.x).toHaveLength(ESP.drx.n_pontos)
    expect(r.picos).toHaveLength(ESP.drx.n_picos)
    expect(r.picos[0]).toMatchObject({ pos_2theta: 20.86, d_angstrom: 4.255, fase: 'Quartz' })
    expect(r.fases.map((f) => [f.mineral, f.ref_code, f.banco, f.semiquant_pct, f.formula])).toEqual([
      ['Calcita', '00-000-0001', 'ICDD', 85, 'Ca ( C O3 )'], ['Dolomita', '00-000-0002', 'ICDD', 12, 'Ca Mg ( C O3 )2'], ['Quartzo', '96-000-0003', 'COD', 3, 'Si O2']])
    expect(r.arquivos.map((a) => a.conteudo[0])).toEqual([`difratograma (${ESP.drx.n_pontos} pontos)`, `picos (${ESP.drx.n_picos})`, 'fases (3)'])
  })
  it('relatório do HighScore em Word', async () => {
    const r = await lerDrx([F('XX901_relatorio_highscore_ficticio.docx')])
    expect(r.parametros).toMatchObject({ amostra: 'XX901', data_medicao: '2026-03-10', kalpha1_angstrom: 1.5406, tensao_kv: 40, corrente_ma: 30,
      fim_2theta: 70, equipamento: 'Difratômetro Fictício X1', software: "X'Pert HighScore" })
    expect(r.parametros.extras).toMatchObject({ 'Dataset Name': 'XX901 teste' })
    expect(r.picos).toHaveLength(ESP.drx.n_picos)
    expect(r.fases).toHaveLength(3)
    expect(r.problemas.map((p) => p.campo)).toEqual(['difratograma'])   // sem o .xrdml, só avisa
  })
  it('confere d × 2θ, soma das fases e códigos de amostra diferentes', async () => {
    const csv = 'Pos. [°2Th.];d-spacing [Å];Height [cts]\n29,41;3,0346;1000\n43,16;2,5;200\n'   // 2,5 Å não bate com 43,16°
    const fases = 'Ref. Code;Compound Name;SemiQuant [%]\n00-000-0001;Calcite;70\n;Dolomite;20\n'
    const r = await lerDrx([{ nome: 'AB101.csv', dados: new TextEncoder().encode('Anode Material: Cu\n' + csv) }, { nome: 'CD202.csv', dados: new TextEncoder().encode(fases) }])
    const k = r.problemas.map((p) => `${p.severidade}:${p.campo}`)
    expect(k).toEqual(expect.arrayContaining(['AVISO:d_angstrom', 'AVISO:semiquant_pct', 'AVISO:ref_code', 'AVISO:amostra', 'AVISO:difratograma']))
    const semD = await lerDrx([{ nome: 'x.csv', dados: new TextEncoder().encode('K-Alpha1 [Å]: 1.5406\nPos. [°2Th.],Height [cts]\n29.41,1000\n') }])
    expect(semD.picos[0].d_angstrom).toBeCloseTo(3.0346, 3)
    expect(semD.problemas.map((p) => p.severidade + ':' + p.campo)).toContain('CORRIGIDO:d_angstrom')
    expect((await lerDrx([{ nome: 'x.doc', dados: new Uint8Array([1, 2, 3]) }])).problemas[0]).toMatchObject({ severidade: 'ERRO' })
  })
  it('tubo de cobalto: confere d pela λ do Co (pico da calcita perto de 34,3°)', async () => {
    expect([lambdaDoAnodo('Co'), lambdaDoAnodo('Cobalto'), lambdaDoAnodo('Cu'), lambdaDoAnodo('?')]).toEqual([1.788965, 1.788965, 1.540598, null])
    const r = await lerDrx([{ nome: 'AB1.csv', dados: new TextEncoder().encode('Anode Material: Co\nPos. [°2Th.];Height [cts]\n34,32;1000\n') }])
    expect(r.picos[0].d_angstrom).toBeCloseTo(3.035, 2)
  })
  it('difratograma em duas colunas (.xy com vírgula decimal)', async () => {
    const linhas = Array.from({ length: 80 }, (_, i) => `${(10 + i * 0.5).toFixed(2).replace('.', ',')}\t${100 + i}`).join('\n')
    const r = await lerDrx([{ nome: 'EF303.xy', dados: new TextEncoder().encode('2Theta\tCounts\n' + linhas) }])
    expect(r.difratograma!.x.slice(0, 2)).toEqual([10, 10.5])
    expect(r.difratograma!.y.at(-1)).toBe(179)
    expect(r.parametros.amostra).toBe('EF303')
  })
})

describe('MEV — leitura', () => {
  it('relatório em Word: micrografias com legenda, EDS longo e largo juntos', async () => {
    const f = F('XX902_mev_relatorio_ficticio.docx')
    const r = await lerMev(f.nome, f.dados)
    expect(r.amostra).toBe('XX902')
    expect(r.condicoes).toMatchObject({ aumento: '500x', detector: 'BSE', tensao_kv: 15, distancia_trabalho_mm: 10.2, equipamento: 'Microscópio Fictício MEV-1000', software: 'Oxford AZtec' })
    expect(r.imagens.map((i) => [i.mime, i.aumento, i.detector, i.escala, i.exibivel])).toEqual([['image/png', '500x', 'BSE', '100 µm', true], ['image/jpeg', '2000x', 'SE', '20 µm', true]])
    expect(r.imagens[0].legenda).toMatch(/^Figura 1/)
    expect(r.espectros.map((e) => e.rotulo)).toEqual(['Spectrum 1', 'Spectrum 2', 'Spectrum 3'])
    for (const e of r.espectros) {
      const esp = ESP.mev[e.rotulo]
      for (const x of e.elementos) {
        expect(x.pct_massa).toBeCloseTo(esp.massa[x.elemento], 2)
        expect(x.pct_atomico!).toBeCloseTo(esp.atomico[x.elemento], 1)
      }
    }
    expect(r.espectros[0].elementos[0]).toMatchObject({ elemento: 'C', linha: 'K', sigma_pct_massa: 0.21 })
    expect(r.problemas.map((p) => `${p.severidade}:${p.campo}`)).toEqual(['CORRIGIDO:pct_atomico', 'AVISO:elemento'])  // Spectrum 3 só veio em % massa; aviso do carbono
  })
  it('planilha em português (Ponto | Elemento | % Massa | % Atômico) com imagem colada', async () => {
    const f = F('XX902_mev_eds_ficticio.xlsx')
    const r = await lerMev(f.nome, f.dados)
    expect(r.amostra).toBe('XX902')
    expect(r.espectros.map((e) => [e.rotulo, e.tipo, e.elementos.length, e.total_massa])).toEqual([['Ponto 1', 'ponto', 3, 100], ['Ponto 2', 'ponto', 4, 100]])
    expect(r.imagens).toHaveLength(1)
  })
  it('avisos: soma longe de 100, recobrimento de ouro e arquivo sem tabela', async () => {
    const t = 'Elemento;% Massa\nCa;30\nO;40\nAu;5\n'
    const r = await lerMev('GH404.csv', new TextEncoder().encode(t))
    expect(r.espectros).toHaveLength(1)
    expect(r.problemas.map((p) => p.mensagem)).toEqual(expect.arrayContaining([expect.stringMatching(/soma 75/), expect.stringMatching(/Au.*recobrimento/), expect.stringMatching(/calculado/)]))
    const vazio = await lerMev('nada.csv', new TextEncoder().encode('a;b\n1;2\n'))
    expect(vazio.problemas[0].campo).toBe('eds')
  })
  it('dicas de mineral e conferência DRX × EDS', () => {
    const calc = [{ elemento: 'Ca', linha: null, pct_massa: 40.1, sigma_pct_massa: null, pct_atomico: null }, { elemento: 'O', linha: null, pct_massa: 47.9, sigma_pct_massa: null, pct_atomico: null }]
    const dolo = [{ elemento: 'Ca', linha: null, pct_massa: null, sigma_pct_massa: null, pct_atomico: 10 }, { elemento: 'Mg', linha: null, pct_massa: null, sigma_pct_massa: null, pct_atomico: 10 }]
    expect(razaoMgCaMg(calc)).toBe(0)
    expect(razaoMgCaMg(dolo)).toBe(0.5)
    expect(sugestaoMineral(dolo)).toEqual(['Ca ≈ Mg: dolomita'])
    expect(massaParaAtomico(calc).get('Ca')).toBeCloseTo(25.05, 1)   // só Ca e O informados
    const espDolo = [{ rotulo: 'p1', tipo: 'ponto' as const, total_massa: null, grupo: 1, elementos: dolo }]
    expect(conferirDrxEds([{ mineral: 'Calcita', pct: 95 }, { mineral: 'Dolomita', pct: 5 }], espDolo).map((a) => a.campo)).toEqual(['dolomita', 'calcita'])
    expect(conferirDrxEds([{ mineral: 'Dolomita', pct: 90 }], espDolo)).toEqual([])
  })
  for (const arq of ['XX903_mev_aztec_ficticio.pdf', 'XX903_mev_aztec_ficticio.docx']) {
    it(`relatório no estilo AZtec (${arq.split('.').pop()}): dois grupos, número do ponto acima da tabela, gráfico do espectro separado da micrografia`, async () => {
      const f = F(arq)
      const r = await lerMev(f.nome, f.dados)
      expect(r.grupos).toBe(2)
      expect(r.espectros.map((e) => `${e.grupo}:${e.rotulo}`)).toEqual(['1:Espectro 1', '1:Espectro 2', '1:Espectro 3', '2:Espectro 1', '2:Espectro 2'])
      const az = ESP.aztec as Record<string, Record<string, { massa: Record<string, number>; atomico: Record<string, number> }>>
      r.espectros.forEach((e) => {
        const esp = az[e.grupo === 1 ? 'XX903' : 'XX904'][e.rotulo.replace('Espectro ', '')]
        for (const x of e.elementos) { expect(x.pct_massa).toBeCloseTo(esp.massa[x.elemento], 2); expect(x.pct_atomico!).toBeCloseTo(esp.atomico[x.elemento], 1); expect(x).toMatchObject({ linha: 'K', sigma_pct_massa: 0.2 }) }
      })
      // logotipo (repetido em toda página) some; micrografias em cinza abrem os grupos; gráficos coloridos ficam marcados
      expect(r.imagens.map((im) => `${im.grupo}:${im.tipo_imagem}`)).toEqual(['1:micrografia', '1:grafico_eds', '1:grafico_eds', '1:grafico_eds', '2:micrografia', '2:grafico_eds', '2:grafico_eds'])
      expect(r.problemas.map((p) => p.campo)).toContain('grupos')
      expect(sugestaoMineral(r.espectros[0].elementos)).toEqual(['Ca ≈ Mg: dolomita'])
      expect(sugestaoMineral(r.espectros[4].elementos)).toContain('Ca + P: fosfato de cálcio (apatita, ex.: fragmento de osso ou concha fosfática)')
      const partes = separarGrupos(r)
      expect(partes.map((x) => [x.espectros.length, x.imagens.length, x.problemas.some((p) => p.campo === 'grupos')])).toEqual([[3, 4, false], [2, 3, false]])
    }, 60000)
  }
  it('Excel do AZtec em português: dimensão da aba errada, logotipo no rodapé, colunas "Wt%" e "Concentração Aparente"', async () => {
    const f = F('XX905_mev_eds_aztec_ficticio.xlsx')
    const r = await lerMev(f.nome, f.dados)
    expect(r.amostra).toBe('XX905')
    expect(r.espectros).toHaveLength(1)
    const e = r.espectros[0]
    for (const x of e.elementos) {
      expect(x.pct_massa).toBeCloseTo(ESP.aztec_xlsx.massa[x.elemento], 2)            // Wt%, e não a "Concentração Aparente"
      expect(x.pct_atomico!).toBeCloseTo(ESP.aztec_xlsx.atomico[x.elemento], 1)        // calculado
      expect(x).toMatchObject({ linha: 'K', sigma_pct_massa: 0.2 })                    // "Série K"
    }
    expect(r.imagens.map((im) => im.tipo_imagem)).toEqual(['grafico_eds'])              // logotipo do rodapé fica de fora
  })
  it('vários arquivos: Excel + TIFF do microscópio (condições lidas do arquivo) + TIFF do mapa de EDS', async () => {
    const r = await lerMevArquivos(['XX905_mev_eds_aztec_ficticio.xlsx', 'XX905_mev_micrografia_ficticia.tif', 'XX905_mev_mapa_eds_ficticio.tiff'].map(F))
    expect(r.espectros).toHaveLength(1)
    expect(r.imagens.map((im) => [im.tipo_imagem, im.mime, im.original?.mime ?? null])).toEqual([
      ['grafico_eds', 'image/png', null], ['micrografia', 'image/png', 'image/tiff'], ['mapa_eds', 'image/png', 'image/tiff']])
    expect(r.imagens[1]).toMatchObject({ aumento: '2000x', detector: 'BSE', tensao_kv: 15, distancia_trabalho_mm: 10, pixel_nm: 100,
      escala: 'campo de 40,0 µm (100 nm/pixel)', data: '2026-01-01', equipamento: 'FABRICANTE FICTICIO MICROSCOPIO FICTICIO' })
    expect(r.imagens[1].dados.subarray(1, 4)).toEqual(new TextEncoder().encode('PNG'))
    expect(r.condicoes).toMatchObject({ aumento: '2000x', detector: 'BSE', tensao_kv: 15, data: '2026-01-01' })
    expect([chaveAmostra('AB-012'), chaveAmostra('ab 012')]).toEqual(['AB012', 'AB012'])
  })
  it('lerDocumento: .doc antigo dá erro claro', async () => {
    await expect(lerDocumento('velho.doc', new Uint8Array([0]))).rejects.toThrow(/salve como .docx/)
  })
})

const PORTA = Number(process.env.PGPORTA_DRXMEV)
describe.skipIf(!PORTA)('no banco', () => {
  let pool: pg.Pool, adm: string, leitor: string, am1: string, am2: string, prj: string, prj2: string, am3: string
  const q = async (s: string, p: unknown[] = []) => (await pool.query(s, p)).rows
  beforeAll(async () => {
    pool = new pg.Pool({ host: '/tmp', port: PORTA, user: 'postgres', database: 'lcpetro' })
    ;({ adm, leitor } = await semearUsuarios(pool))
    await q(`insert into litologias (nome) values ('Calcário Teste') on conflict do nothing`)
    const emp = (await q(`insert into empresas (sigla, nome) values ('TESTE', 'Empresa Teste') returning id`))[0].id
    prj = (await q(`insert into projetos (empresa_id, codigo, nome) values ($1, 'TESTE-DRX', 'Projeto Teste') returning id`, [emp]))[0].id
    prj2 = (await q(`insert into projetos (empresa_id, codigo, nome) values ($1, 'TESTE-OUTRO', 'Outro projeto') returning id`, [emp]))[0].id
    am1 = (await q(`insert into amostras (codigo, projeto_id, litologia, tipo_origem) values ('XX901', $1, 'Calcário Teste', 'afloramento') returning id`, [prj]))[0].id
    am2 = (await q(`insert into amostras (codigo, projeto_id, litologia, tipo_origem) values ('XX902', $1, 'Calcário Teste', 'afloramento') returning id`, [prj]))[0].id
    am3 = (await q(`insert into amostras (codigo, projeto_id, litologia, tipo_origem) values ('XX906', $1, 'Calcário Teste', 'afloramento') returning id`, [prj2]))[0].id
  })
  afterAll(async () => { await pool.end() })

  it('DRX: grava fases, picos, difratograma, fichas e o arquivo original; v_amostras mostra a mineralogia', async () => {
    const r = await lerDrx(DRX_SOLTOS.map(F))
    const g = await gravarDrx(sbPg(pool, adm), { amostra_id: am1, resultado: r, momento: 'antes', originais: [{ nome: DRX_SOLTOS[0], dados: F(DRX_SOLTOS[0]).dados, mime: 'application/xml' }] })
    expect(g).toMatchObject({ fichas_novas: 3, n_pontos: ESP.drx.n_pontos })
    const [a] = await q(`select metodo, momento, anodo, kalpha1_angstrom, tensao_kv, passo_2theta, banco_referencia, software from analise_drx where id = $1`, [g.analise_id])
    expect(a).toEqual({ metodo: 'semiquantitativo', momento: 'antes', anodo: 'Cu', kalpha1_angstrom: '1.540598', tensao_kv: '40', passo_2theta: '0.0167', banco_referencia: 'ICDD + COD', software: "X'Pert HighScore" })
    expect(await q(`select f.mineral, f.pct, c.banco, c.mineral as ficha from drx_fases f join fichas_cristalograficas c on c.id = f.id_ficha order by f.pct desc`))
      .toEqual([{ mineral: 'Calcita', pct: '85', banco: 'ICDD', ficha: 'Calcita' }, { mineral: 'Dolomita', pct: '12', banco: 'ICDD', ficha: 'Dolomita' }, { mineral: 'Quartzo', pct: '3', banco: 'COD', ficha: 'Quartzo' }])
    expect((await q(`select count(*)::int n from drx_picos`))[0].n).toBe(ESP.drx.n_picos)
    expect((await q(`select count(*)::int n from curva_pontos`))[0].n).toBe(ESP.drx.n_pontos)
    expect((await q(`select tipo, caminho from arquivos`))[0]).toMatchObject({ tipo: 'drx-original' })
    expect(await q(`select drx_fases, drx_calcita_pct, drx_dolomita_pct from v_amostras where codigo = 'XX901'`))
      .toEqual([{ drx_fases: 'Calcita 85.0% · Dolomita 12.0% · Quartzo 3.0%', drx_calcita_pct: '85', drx_dolomita_pct: '12' }])
    // 2ª importação reaproveita as fichas (e mantém o que alguém completou à mão)
    await q(`update fichas_cristalograficas set sistema_cristalino = 'trigonal' where ref_code = '00-000-0001'`)
    expect((await gravarDrx(sbPg(pool, adm), { amostra_id: am1, resultado: r, momento: 'depois' })).fichas_novas).toBe(0)
    expect((await q(`select sistema_cristalino from fichas_cristalograficas where ref_code = '00-000-0001'`))[0].sistema_cristalino).toBe('trigonal')
    expect((await q(`select drx_calcita_pct from v_amostras where codigo = 'XX901'`))[0].drx_calcita_pct).toBe('85')   // continua o "antes"
  })

  it('DRX: leitor não grava e falha no meio não deixa nada pela metade', async () => {
    const r = await lerDrx(DRX_SOLTOS.map(F))
    await expect(gravarDrx(sbPg(pool, leitor), { amostra_id: am1, resultado: r })).rejects.toThrow(/sem permissão/)
    const antes = (await q(`select count(*)::int n from analise_drx`))[0].n
    const ruim = { ...r, picos: [{ ...r.picos[0], pos_2theta: null as unknown as number }] }   // pico inválido: falha depois das fases
    await expect(gravarDrx(sbPg(pool, adm), { amostra_id: am1, resultado: ruim })).rejects.toThrow(/drx_picos/)
    expect((await q(`select count(*)::int n from analise_drx`))[0].n).toBe(antes)
    expect((await q(`select count(*)::int n from curvas where analise_tabela = 'analise_drx'`))[0].n).toBe(2)
  })

  it('MEV: grava EDS, micrografias no Storage com legenda e o Word original', async () => {
    const f = F('XX902_mev_relatorio_ficticio.docx')
    const r = await lerMev(f.nome, f.dados)
    const g = await gravarMev(sbPg(pool, adm), { amostra_id: am2, resultado: r, momento: 'antes', original: { nome: f.nome, dados: f.dados } })
    expect(g).toMatchObject({ n_espectros: 3, n_imagens: 2 })
    const [m] = await q(`select aumento, detector, tensao_kv, distancia_trabalho_mm, software from analise_mev where id = $1`, [g.analise_id])
    expect(m).toEqual({ aumento: '500x', detector: 'BSE', tensao_kv: '15', distancia_trabalho_mm: '10.2', software: 'Oxford AZtec' })
    expect((await q(`select count(*)::int n from v_mev_eds where amostra = 'XX902'`))[0].n).toBe(12)
    expect(await q(`select i.ordem, i.aumento, i.escala, a.tipo, a.caminho like 'amostras/' || $1 || '/mev/%' as caminho_ok
                      from mev_imagens i join arquivos a on a.id = i.arquivo_id order by i.ordem`, [am2]))
      .toEqual([{ ordem: 0, aumento: '500x', escala: '100 µm', tipo: 'micrografia', caminho_ok: true }, { ordem: 1, aumento: '2000x', escala: '20 µm', tipo: 'micrografia', caminho_ok: true }])
    expect((await q(`select count(*)::int n from storage.objects where name like '%/mev/%'`))[0].n).toBe(3)
    expect((await q(`select n_micrografias from v_amostras where codigo = 'XX902'`))[0].n_micrografias).toBe('2')
  })

  it('MEV: leitor bloqueado; falha no envio de imagem desfaz tudo (inclusive o Storage)', async () => {
    const f = F('XX902_mev_eds_ficticio.xlsx')
    const r = await lerMev(f.nome, f.dados)
    await expect(gravarMev(sbPg(pool, leitor), { amostra_id: am2, resultado: r })).rejects.toThrow(/sem permissão/)
    const antes = { mev: (await q(`select count(*)::int n from analise_mev`))[0].n, obj: (await q(`select count(*)::int n from storage.objects`))[0].n }
    // mesmo nome de imagem duas vezes -> o 2º envio bate no caminho único e falha
    const dup = { ...r, imagens: [r.imagens[0], r.imagens[0]] }
    await q(`create or replace function public.tg_teste_falha() returns trigger language plpgsql as $$ begin if new.ordem = 1 then raise exception 'falha de teste'; end if; return new; end $$`)
    await q(`create trigger teste_falha before insert on public.mev_imagens for each row execute function public.tg_teste_falha()`)
    try {
      await expect(gravarMev(sbPg(pool, adm), { amostra_id: am2, resultado: dup, imagens: [0, 1] })).rejects.toThrow(/mev_imagens/)
    } finally { await q(`drop trigger teste_falha on public.mev_imagens; drop function public.tg_teste_falha()`) }
    expect((await q(`select count(*)::int n from analise_mev`))[0].n).toBe(antes.mev)
    expect((await q(`select count(*)::int n from storage.objects`))[0].n).toBe(antes.obj)
  })

  it('sem vínculo com o banco: grava pelo nome da amostra + projeto, no Storage do projeto; vincula depois', async () => {
    const arqs = ['XX905_mev_eds_aztec_ficticio.xlsx', 'XX905_mev_micrografia_ficticia.tif', 'XX905_mev_mapa_eds_ficticio.tiff'].map(F)
    const r = await lerMevArquivos(arqs)
    await expect(gravarMev(sbPg(pool, adm), { resultado: r })).rejects.toThrow(/Escolha uma amostra/)
    await expect(gravarMev(sbPg(pool, leitor), { projeto_id: prj, amostra_rotulo: 'ZZ-905', resultado: r })).rejects.toThrow(/sem permissão/)
    const g = await gravarMev(sbPg(pool, adm), { projeto_id: prj, amostra_rotulo: 'ZZ-905', resultado: r, originais: [{ nome: arqs[0].nome, dados: arqs[0].dados }] })
    expect(g).toMatchObject({ n_espectros: 1, n_imagens: 2 })                       // micrografia + mapa; o gráfico fica de fora
    expect(await q(`select amostra_id, projeto_id = $2 as projeto_ok, amostra_rotulo, aumento, detector, data_ensaio::text from analise_mev where id = $1`, [g.analise_id, prj]))
      .toEqual([{ amostra_id: null, projeto_ok: true, amostra_rotulo: 'ZZ-905', aumento: '2000x', detector: 'BSE', data_ensaio: '2026-01-01' }])
    expect(await q(`select i.tipo, a.tipo as arq, a.caminho like 'projetos/' || $2 || '/mev/%' as caminho_ok, o.nome_original as original
                      from mev_imagens i join arquivos a on a.id = i.arquivo_id left join arquivos o on o.id = i.arquivo_original_id
                     where i.analise_id = $1 order by i.ordem`, [g.analise_id, prj]))
      .toEqual([{ tipo: 'micrografia', arq: 'micrografia', caminho_ok: true, original: 'XX905_mev_micrografia_ficticia.tif' },
                { tipo: 'mapa_eds', arq: 'mapa_eds', caminho_ok: true, original: 'XX905_mev_mapa_eds_ficticio.tiff' }])
    expect((await q(`select count(*)::int n from storage.objects where name like 'projetos/%'`))[0].n).toBe(5)   // 2 PNG + 2 TIFF + Excel
    expect(await q(`select amostra, vinculada, resumo from v_analises_drx_mev where ensaio = 'mev' and id = $1`, [g.analise_id]))
      .toEqual([{ amostra: 'ZZ-905', vinculada: false, resumo: '1 ponto de EDS · 2 imagens' }])
    expect((await q(`select distinct amostra, vinculada from v_mev_eds where analise_id = $1`, [g.analise_id]))).toEqual([{ amostra: 'ZZ-905', vinculada: false }])
    // vincular: só a amostra do mesmo projeto; leva junto os arquivos
    await expect(vincularAmostra(sbPg(pool, adm), 'mev', g.analise_id, am3)).rejects.toThrow(/outro projeto/)
    await vincularAmostra(sbPg(pool, adm), 'mev', g.analise_id, am1)
    expect(await q(`select amostra, vinculada from v_analises_drx_mev where ensaio = 'mev' and id = $1`, [g.analise_id])).toEqual([{ amostra: 'XX901', vinculada: true }])
    expect((await q(`select count(*)::int n from arquivos where analise_tabela = 'analise_mev' and analise_id = $1 and amostra_id = $2`, [g.analise_id, am1]))[0].n).toBe(5)
  })

  it('DRX sem vínculo: difratograma e arquivos pelo projeto', async () => {
    const r = await lerDrx(DRX_SOLTOS.map(F))
    const g = await gravarDrx(sbPg(pool, adm), { projeto_id: prj, amostra_rotulo: 'Calcário Fictício', resultado: r, originais: [{ nome: DRX_SOLTOS[0], dados: F(DRX_SOLTOS[0]).dados }] })
    expect(await q(`select amostra_id, amostra_rotulo from analise_drx where id = $1`, [g.analise_id])).toEqual([{ amostra_id: null, amostra_rotulo: 'Calcário Fictício' }])
    expect((await q(`select count(*)::int n from curvas where analise_tabela = 'analise_drx' and analise_id = $1 and amostra_id is null and projeto_id = $2`, [g.analise_id, prj]))[0].n).toBe(1)
    expect((await q(`select resumo from v_analises_drx_mev where ensaio = 'drx' and id = $1`, [g.analise_id]))[0].resumo).toBe('Calcita 85.0% · Dolomita 12.0% · Quartzo 3.0%')
    await expect(gravarDrx(sbPg(pool, leitor), { projeto_id: prj, amostra_rotulo: 'Calcário Fictício', resultado: r })).rejects.toThrow(/sem permissão/)
  })

  it('pontos de EDS na micrografia: grava junto, a view traz a composição, dá para remarcar', async () => {
    const f = F('XX903_mev_aztec_ficticio.docx')
    const [g1] = separarGrupos(await lerMev(f.nome, f.dados))
    const micro = g1.imagens.findIndex((im) => im.tipo_imagem === 'micrografia')
    g1.imagens[micro] = { ...g1.imagens[micro], pontos: [{ ponto: 'Espectro 1', x: 0.2, y: 0.3 }, { ponto: 'Espectro 2', x: 0.5, y: 0.5 }, { ponto: 'Espectro 3', x: 0.1, y: 0.1, largura: 0.2, altura: 0.1 }] }
    await expect(gravarMev(sbPg(pool, adm), { amostra_id: am2, resultado: { ...g1, imagens: [{ ...g1.imagens[micro], pontos: [{ ponto: 'Espectro 1', x: 1.4, y: 0 }] }] } }))
      .rejects.toThrow(/fora da imagem/)
    const g = await gravarMev(sbPg(pool, adm), { amostra_id: am2, resultado: g1, imagens: [micro] })
    const pts = await q(`select ponto, x, y, largura, elementos from v_mev_pontos where analise_id = $1 order by ponto`, [g.analise_id])
    expect(pts.map((p) => [p.ponto, p.x, p.y, p.largura])).toEqual([['Espectro 1', 0.2, 0.3, null], ['Espectro 2', 0.5, 0.5, null], ['Espectro 3', 0.1, 0.1, 0.2]])
    expect(pts[0].elementos.map((e: { elemento: string }) => e.elemento)).toEqual(['O', 'C', 'Ca', 'Mg'])   // do maior % atômico ao menor
    const [{ id: imagem_id }] = await q(`select id from mev_imagens where analise_id = $1`, [g.analise_id])
    await expect(salvarPontos(sbPg(pool, leitor), Number(imagem_id), [{ ponto: 'Espectro 1', x: 0.9, y: 0.9 }])).rejects.toThrow(/sem permissão/)
    await salvarPontos(sbPg(pool, adm), Number(imagem_id), [{ ponto: 'Espectro 1', x: 0.9, y: 0.9 }])
    expect(await q(`select ponto, x from mev_pontos_imagem where imagem_id = $1`, [imagem_id])).toEqual([{ ponto: 'Espectro 1', x: 0.9 }])
    await expect(salvarPontos(sbPg(pool, adm), Number(imagem_id), [{ ponto: 'Espectro 1', x: 0.1, y: 0.1 }, { ponto: 'Espectro 1', x: 0.2, y: 0.2 }])).rejects.toThrow(/duas vezes/)
  })
})
