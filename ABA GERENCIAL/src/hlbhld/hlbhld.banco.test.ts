// HLB/HLD no banco (regras de acesso valendo). Usuários e dados fictícios.
// Roda só com PGPORTA_HLB apontando para um PostgreSQL VAZIO com as migrações 001–031.
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { sbPg, semearUsuarios } from '../teste/sbPg'
import { hld, salinidadeOtima } from './calculoHlbHld'
import { salvarCenarioHld, salvarFormulacaoHlb, salvarTensoativo } from './gravarHlbHld'

const PORTA = Number(process.env.PGPORTA_HLB)

describe.skipIf(!PORTA)('HLB/HLD no banco', () => {
  let pool: pg.Pool, adm: string, leitor: string, prj: string
  const q = async (s: string, p: unknown[] = []) => (await pool.query(s, p)).rows
  beforeAll(async () => {
    pool = new pg.Pool({ host: '/tmp', port: PORTA, user: 'postgres', database: 'lcpetro' })
    ;({ adm, leitor } = await semearUsuarios(pool))
    const emp = (await q(`insert into empresas (sigla, nome) values ('TESTE', 'Empresa Teste') returning id`))[0].id
    prj = (await q(`insert into projetos (empresa_id, codigo, nome) values ($1, 'TESTE-HLB', 'Projeto Teste') returning id`, [emp]))[0].id
  })
  afterAll(async () => { await pool.end() })

  it('a semente trouxe os tensoativos comuns', async () => {
    const t = await q(`select nome, tipo, hlb from tensoativos order by hlb desc`)
    expect(t.find((x) => x.nome.includes('Span 80'))).toMatchObject({ tipo: 'outro', hlb: '4.3' })
    expect(t.length).toBeGreaterThanOrEqual(6)
  })

  it('catálogo de tensoativos: editor grava, leitor não', async () => {
    const id = await salvarTensoativo(sbPg(pool, adm), { nome: 'Tensoativo Fictício X', tipo: 'ionico', hlb: 40, hlb_metodo: 'davies', cc: -2.3, fonte: 'teste' })
    expect(id).toBeGreaterThan(0)
    await salvarTensoativo(sbPg(pool, adm), { id, cc: -2.1 })
    expect((await q(`select cc from tensoativos where id = $1`, [id]))[0].cc).toBe('-2.1')
    await expect(salvarTensoativo(sbPg(pool, leitor), { nome: 'Invasor', tipo: 'outro' })).rejects.toThrow(/sem permissão/)
    await expect(salvarTensoativo(sbPg(pool, adm), { nome: 'Tensoativo Fictício X', tipo: 'ionico' })).rejects.toThrow(/já existe/)
  })

  it('formulação HLB: grava o HLBr do blend e atualiza pelo nome', async () => {
    const r = await salvarFormulacaoHlb(sbPg(pool, adm), {
      projeto_id: prj, nome: 'Tucumã + PIP', oleo: 'óleo fictício + PIP', hlb_requerido: 14,
      itens: [{ nome: 'PAWS', hlb: 16, fracao: 8.29 }, { nome: 'S80', hlb: 4.3, fracao: 1.71 }],
    })
    expect(r.hlbr).toBeCloseTo(14, 1)
    const [f] = await q(`select hlbr_calculado, hlb_requerido, jsonb_array_length(itens) n from hlb_formulacoes where id = $1`, [r.id])
    expect(Number(f.hlbr_calculado)).toBeCloseTo(14, 1)
    expect(f.n).toBe(2)
    // mesmo nome = atualiza
    const r2 = await salvarFormulacaoHlb(sbPg(pool, adm), { projeto_id: prj, nome: 'Tucumã + PIP', itens: [{ hlb: 10, fracao: 1 }] })
    expect(r2.id).toBe(r.id)
    expect((await q(`select count(*)::int n from hlb_formulacoes`))[0].n).toBe(1)
    await expect(salvarFormulacaoHlb(sbPg(pool, leitor), { projeto_id: prj, nome: 'X', itens: [{ hlb: 1, fracao: 1 }] })).rejects.toThrow(/sem permissão/)
    await expect(salvarFormulacaoHlb(sbPg(pool, adm), { projeto_id: prj, nome: 'Vazia', itens: [] })).rejects.toThrow(/pelo menos um/)
  })

  it('cenário HLD: grava HLD, Winsor, ótimos e varredura', async () => {
    const tid = (await q(`select id from tensoativos where nome like '%Span 80%'`))[0].id
    const parametros = { tipo: 'ionico' as const, cc: -2, eacn: 8, salinidade_g_100ml: 3, temperatura_c: 25 }
    const { id, resultado } = await salvarCenarioHld(sbPg(pool, adm), {
      projeto_id: prj, nome: 'SDS fictício em decano', id_tensoativo: tid, oleo: 'decano',
      parametros, varredura: { variavel: 'salinidade_g_100ml', de: 0.1, ate: 60, passos: 200 },
    })
    expect(resultado.winsor).toBe('I')
    const [c] = await q(`select hld, winsor, salinidade_otima, k, alpha, jsonb_array_length(varredura->'pontos') n, (varredura->>'cruzamento')::numeric cruz from hld_cenarios where id = $1`, [id])
    expect(Number(c.hld)).toBeCloseTo(hld(parametros).hld, 6)
    expect(c.winsor).toBe('I')
    expect(Number(c.k)).toBe(0.16)
    expect(Number(c.alpha)).toBe(0.01)
    expect(Number(c.salinidade_otima)).toBeCloseTo(salinidadeOtima(parametros)!, 4)
    expect(Number(c.cruz)).toBeCloseTo(salinidadeOtima(parametros)!, 4)
    expect(c.n).toBe(201)
    await expect(salvarCenarioHld(sbPg(pool, leitor), { projeto_id: prj, nome: 'x', parametros })).rejects.toThrow(/sem permissão/)
  })

  it('apagar um cenário vai para o histórico', async () => {
    const [{ id }] = await q(`select id from hld_cenarios limit 1`)
    await q(`delete from hld_cenarios where id = $1`, [id])
    expect((await q(`select count(*)::int n from historico where tabela = 'hld_cenarios' and operacao = 'DELETE'`))[0].n).toBeGreaterThanOrEqual(1)
  })
})
