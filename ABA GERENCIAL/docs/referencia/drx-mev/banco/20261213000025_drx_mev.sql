-- =============================================================================
-- 025 — DRX (difração de raios X) e MEV (microscópio eletrônico de varredura + EDS)
--
-- DRX: hoje a identificação das fases é feita no X'Pert HighScore, comparando o difratograma com FICHAS
-- CRISTALOGRÁFICAS (cada mineral tem a sua: calcita, dolomita, quartzo…). O sistema NÃO refaz essa identificação:
-- ele guarda o que o HighScore entregou e deixa tudo consultável e comparável:
--   analise_drx            — condições da medida (ânodo, comprimento de onda, faixa de 2θ, passo, kV/mA…)
--   drx_fases              — fases identificadas: mineral, % semiquantitativo, código da ficha, score, fator de escala
--   drx_picos              — lista de picos (2θ, distância d, altura, largura, fase)
--   fichas_cristalograficas — catálogo das fichas usadas (código ICDD/COD, mineral, fórmula, sistema cristalino…),
--                            preenchido sozinho a cada importação e completável à mão
--   difratograma           — em curvas/curva_pontos (x = 2θ, y = contagens), como as outras curvas do sistema
-- MEV: relatórios em Word ou Excel com micrografias e tabelas de EDS (composição química por ponto/área):
--   analise_mev            — condições (equipamento, tensão, distância de trabalho, aumento, detector)
--   mev_eds                — composição por ponto/área: elemento, % em massa, erro, % atômico
--   mev_imagens            — micrografias (o arquivo fica no Storage; aqui ficam legenda, aumento, detector…)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Catálogo de fichas cristalográficas (compartilhado, como litologias e tensoativos)
-- -----------------------------------------------------------------------------
create table if not exists public.fichas_cristalograficas (
    id                 bigint generated always as identity primary key,
    ref_code           text not null unique,           -- código da ficha no HighScore, ex.: 00-005-0586, 96-900-0967
    banco              text check (banco in ('ICDD', 'COD', 'ICSD', 'AMCSD', 'outro')),
    mineral            text not null,                  -- nome em português (Calcita, Dolomita…)
    nome_original      text,                           -- como veio do HighScore (Calcite, Dolomite…)
    formula            text,
    sistema_cristalino text,
    grupo_espacial     text,
    a_angstrom numeric, b_angstrom numeric, c_angstrom numeric,
    alfa_graus numeric, beta_graus numeric, gama_graus numeric,
    rir                numeric,                        -- I/Ic (razão de intensidade de referência), usada na semiquantificação
    picos_referencia   jsonb,                          -- [{d, dois_theta, i_rel, hkl}] para sobrepor ao difratograma
    fonte              text,
    observacoes        text,
    criado_por         uuid default auth.uid() references public.perfis(id),
    criado_em          timestamptz not null default now(),
    atualizado_em      timestamptz not null default now()
);
comment on table public.fichas_cristalograficas is
    'Fichas cristalográficas usadas na identificação das fases (HighScore). picos_referencia: confira a licença do banco antes de copiar picos de fichas ICDD.';

-- -----------------------------------------------------------------------------
-- 2. DRX
-- -----------------------------------------------------------------------------
alter table public.analise_drx drop constraint if exists analise_drx_metodo_check;
alter table public.analise_drx add constraint analise_drx_metodo_check
    check (metodo in ('Rietveld', 'XRF', 'semiquantitativo', 'qualitativo'));
alter table public.analise_drx
    add column if not exists momento           text check (momento in ('antes', 'depois')),
    add column if not exists equipamento       text,
    add column if not exists software          text,
    add column if not exists banco_referencia  text,
    add column if not exists anodo             text,
    add column if not exists kalpha1_angstrom  numeric,
    add column if not exists kalpha2_angstrom  numeric,
    add column if not exists tensao_kv         numeric,
    add column if not exists corrente_ma       numeric,
    add column if not exists inicio_2theta     numeric,
    add column if not exists fim_2theta        numeric,
    add column if not exists passo_2theta      numeric,
    add column if not exists tempo_passo_s     numeric,
    add column if not exists tipo_varredura    text,
    add column if not exists arquivo_origem    text,
    add column if not exists parametros        jsonb;   -- tudo o mais que veio no arquivo (chave: valor)

alter table public.drx_fases
    add column if not exists ref_code            text,
    add column if not exists id_ficha            bigint references public.fichas_cristalograficas(id) on delete set null,
    add column if not exists nome_original       text,
    add column if not exists formula             text,
    add column if not exists score               numeric,
    add column if not exists fator_escala        numeric,
    add column if not exists deslocamento_2theta numeric;
comment on column public.drx_fases.pct is '% semiquantitativo do HighScore (SemiQuant); vazio quando a análise é só qualitativa';

create table if not exists public.drx_picos (
    analise_id     bigint not null references public.analise_drx(id) on delete cascade,
    ordem          integer not null,
    pos_2theta     numeric not null,
    d_angstrom     numeric,
    altura_cts     numeric,
    fwhm_2theta    numeric,
    area           numeric,
    int_rel_pct    numeric,
    fase           text,                                -- "Matched by" do HighScore
    primary key (analise_id, ordem)
);

-- -----------------------------------------------------------------------------
-- 3. MEV / EDS
-- -----------------------------------------------------------------------------
alter table public.analise_mev
    add column if not exists equipamento           text,
    add column if not exists software              text,
    add column if not exists tensao_kv             numeric,
    add column if not exists distancia_trabalho_mm numeric,
    add column if not exists arquivo_origem        text,
    add column if not exists parametros            jsonb;

alter table public.mev_eds
    add column if not exists sigma_pct_massa numeric,
    add column if not exists linha           text,       -- série de raios X (K, L, M)
    add column if not exists tipo_ponto      text check (tipo_ponto in ('ponto', 'área', 'mapa', 'espectro'));

create table if not exists public.mev_imagens (
    id                    bigint generated always as identity primary key,
    analise_id            bigint not null references public.analise_mev(id) on delete cascade,
    arquivo_id            bigint not null references public.arquivos(id) on delete cascade,
    ordem                 integer not null default 0,
    legenda               text,
    aumento               text,                           -- '500x'
    detector              text,                           -- SE, BSE…
    tensao_kv             numeric,
    distancia_trabalho_mm numeric,
    escala                text,                           -- '100 µm'
    criado_em             timestamptz not null default now()
);
create index if not exists mev_imagens_analise_idx on public.mev_imagens (analise_id, ordem);

-- EDS com a amostra e a razão Mg/(Ca+Mg) por ponto (ajuda a separar calcita de dolomita)
create or replace view public.v_mev_eds
with (security_invoker = true) as
select m.amostra_id, a.codigo as amostra, m.momento, e.analise_id, e.ponto, e.tipo_ponto,
       e.elemento, e.linha, e.pct_massa, e.sigma_pct_massa, e.pct_atomico
from public.mev_eds e
join public.analise_mev m on m.id = e.analise_id
join public.amostras a on a.id = m.amostra_id;

-- -----------------------------------------------------------------------------
-- 4. Gatilhos e acesso
-- -----------------------------------------------------------------------------
drop trigger if exists fichas_cristalograficas_atualizado on public.fichas_cristalograficas;
create trigger fichas_cristalograficas_atualizado before update on public.fichas_cristalograficas
    for each row execute function public.tg_atualizado_em();
drop trigger if exists fichas_cristalograficas_historico on public.fichas_cristalograficas;
create trigger fichas_cristalograficas_historico after insert or update or delete on public.fichas_cristalograficas
    for each row execute function public.tg_historico('id');

alter table public.fichas_cristalograficas enable row level security;
alter table public.drx_picos   enable row level security;
alter table public.mev_imagens enable row level security;

drop policy if exists fichas_ler on public.fichas_cristalograficas;
drop policy if exists fichas_escrever on public.fichas_cristalograficas;
create policy fichas_ler on public.fichas_cristalograficas for select using (app.logado());
create policy fichas_escrever on public.fichas_cristalograficas for all using (app.eh_editor()) with check (app.eh_editor());

drop policy if exists drx_picos_ler on public.drx_picos;
drop policy if exists drx_picos_escrever on public.drx_picos;
create policy drx_picos_ler on public.drx_picos for select
    using (exists (select 1 from public.analise_drx a where a.id = analise_id));
create policy drx_picos_escrever on public.drx_picos for all
    using (exists (select 1 from public.analise_drx a where a.id = analise_id and app.pode_editar_amostra(a.amostra_id)))
    with check (exists (select 1 from public.analise_drx a where a.id = analise_id and app.pode_editar_amostra(a.amostra_id)));

drop policy if exists mev_imagens_ler on public.mev_imagens;
drop policy if exists mev_imagens_escrever on public.mev_imagens;
create policy mev_imagens_ler on public.mev_imagens for select
    using (exists (select 1 from public.analise_mev a where a.id = analise_id));
create policy mev_imagens_escrever on public.mev_imagens for all
    using (exists (select 1 from public.analise_mev a where a.id = analise_id and app.pode_editar_amostra(a.amostra_id)))
    with check (exists (select 1 from public.analise_mev a where a.id = analise_id and app.pode_editar_amostra(a.amostra_id)));

grant select, insert, update, delete on public.fichas_cristalograficas, public.drx_picos, public.mev_imagens to authenticated;
grant select on public.v_mev_eds to authenticated;
revoke all on public.fichas_cristalograficas, public.drx_picos, public.mev_imagens, public.v_mev_eds from anon;

-- -----------------------------------------------------------------------------
-- 5. v_amostras: mesmas colunas; novas no fim (mineralogia pelo DRX e nº de micrografias)
-- -----------------------------------------------------------------------------
create or replace view public.v_amostras
with (security_invoker = true) as
select
    a.id, a.codigo, a.litologia, a.tipo_origem, a.status, a.finalidade,
    e.sigla                         as empresa,
    e.id                            as empresa_id,
    p.codigo                        as projeto,
    a.projeto_id,
    a.afloramento_local, a.fornecedor, a.bacia, a.campo, a.poco, a.reservatorio, a.profundidade_m,
    a.diametro_cm, a.comprimento_cm, a.massa_seca_g, a.permeabilidade_fabricante_md,
    pa.porosidade_pct,
    pa.permeabilidade_gas_md        as k_gas_md,
    pa.permeabilidade_liquido_md    as k_liquido_md,
    pa.pressao_confinamento_psi,
    round((pi() * (a.diametro_cm / 2) ^ 2 * a.comprimento_cm * pa.porosidade_pct / 100)::numeric, 3)
                                    as volume_poroso_cm3,
    pd.permeabilidade_liquido_md    as k_liquido_depois_md,
    cf.pvbt, cf.breakthrough, cf.razao_dp,
    (select count(*) from public.analise_petrofisica x where x.amostra_id = a.id) as n_petrofisica,
    (select count(*) from public.analise_microct x where x.amostra_id = a.id)     as n_microct,
    (select count(*) from public.analise_coreflooding x where x.amostra_id = a.id) as n_coreflooding,
    (select count(*) from public.analise_reatividade_estatica x where x.amostra_id = a.id) as n_reatividade,
    (select count(*) from public.analise_rda x where x.amostra_id = a.id)         as n_rda,
    (select count(*) from public.analise_drx x where x.amostra_id = a.id)         as n_drx,
    (select count(*) from public.analise_petrografia x where x.amostra_id = a.id) as n_petrografia,
    (select count(*) from public.analise_mev x where x.amostra_id = a.id)         as n_mev,
    a.criado_em, a.atualizado_em,
    coalesce(
        a.formato,
        case when a.finalidade ilike '%rda%' then 'disco'
             when a.finalidade ilike '%core%' then 'plug'
             when a.finalidade ilike '%est_tica%' then 'miniplug' end,
        pc.tipo_amostra,
        case when a.comprimento_cm < 3 then 'disco' when a.comprimento_cm >= 3 then 'plug' end
    )                               as tipo_amostra,
    substring(a.codigo from '^[A-Za-z]+') as prefixo,
    pc.significado                  as significado_prefixo,
    coalesce(fl.realizados,
             (select trim(m[1]) || ' ' || trim(m[2]) || ' (previsto)'
              from regexp_match(a.observacoes, 'Utiliza[cç][aã]o:[^\[]*?([A-Za-zÀ-ú][A-Za-zÀ-ú0-9 +]*?)\s*\[([^\]]+)\]') m)
    )                               as fluidos,
    a.permeabilidade_fabricante_min_md,
    a.permeabilidade_fabricante_max_md,
    -- ---- novas (023) ----
    a.formato,
    a.amostra_origem_id,
    (select o.codigo from public.amostras o where o.id = a.amostra_origem_id) as amostra_origem,
    -- ---- novas (025): mineralogia pelo DRX mais recente (antes do ensaio) ----
    dx.fases_resumo                 as drx_fases,
    dx.calcita_pct                  as drx_calcita_pct,
    dx.dolomita_pct                 as drx_dolomita_pct,
    (select count(*) from public.mev_imagens x join public.analise_mev m on m.id = x.analise_id where m.amostra_id = a.id) as n_micrografias
from public.amostras a
join public.projetos p  on p.id = a.projeto_id
join public.empresas e  on e.id = p.empresa_id
left join public.prefixos_codigo pc on pc.prefixo = upper(substring(a.codigo from '^[A-Za-z]+'))
left join lateral (select * from public.analise_petrofisica x
                   where x.amostra_id = a.id and x.momento = 'antes'
                   order by x.data_ensaio desc nulls last, x.id desc limit 1) pa on true
left join lateral (select * from public.analise_petrofisica x
                   where x.amostra_id = a.id and x.momento = 'depois'
                   order by x.data_ensaio desc nulls last, x.id desc limit 1) pd on true
left join lateral (select * from public.analise_coreflooding x
                   where x.amostra_id = a.id
                   order by x.data_ensaio desc nulls last, x.id desc limit 1) cf on true
left join lateral (
    select string_agg(distinct f, ' · ') as realizados
    from (
        select coalesce(nullif(trim(concat_ws(' ', c.acido, c.conc_valor::text, c.conc_unidade)), ''), s.nome_sistema) as f
        from public.analise_coreflooding c left join public.sistemas_acidos s on s.id_sistema = c.id_sistema
        where c.amostra_id = a.id
        union all
        select s.nome_sistema from public.analise_rda r join public.sistemas_acidos s on s.id_sistema = r.id_sistema
        where r.amostra_id = a.id
        union all
        select s.nome_sistema from public.analise_reatividade_estatica r join public.sistemas_acidos s on s.id_sistema = r.id_sistema
        where r.amostra_id = a.id
    ) u where f is not null
) fl on true
left join lateral (
    select string_agg(f.mineral || coalesce(' ' || round(f.pct, 1)::text || '%', ''), ' · ' order by f.pct desc nulls last) as fases_resumo,
           sum(f.pct) filter (where lower(f.mineral) like 'calcita%')  as calcita_pct,
           sum(f.pct) filter (where lower(f.mineral) like 'dolomita%') as dolomita_pct
      from public.drx_fases f
     where f.analise_id = (select d.id from public.analise_drx d
                            where d.amostra_id = a.id and coalesce(d.momento, 'antes') = 'antes'
                            order by d.data_ensaio desc nulls last, d.id desc limit 1)
) dx on true;

grant select on public.v_amostras to authenticated;

notify pgrst, 'reload schema';
