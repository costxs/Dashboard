-- =============================================================================
-- 032 — DRX (difração de raios X) e MEV (microscópio eletrônico de varredura + EDS)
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
--
-- Veio do pacote lcpetro_drx_mev como "025"; renumerada para 032 (o banco já está na 031) e adaptada:
-- a v_amostras parte da definição ATUAL (027: mascaramento da 024, security_invoker = false, tipo_amostra,
-- amostra_mae_id/amostra_mae_codigo) e só ganha colunas no fim.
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
-- 5. v_amostras: definição atual (027) + no fim drx_fases, drx_calcita_pct, drx_dolomita_pct e n_micrografias
-- -----------------------------------------------------------------------------
create or replace view public.v_amostras
with (security_invoker = false) as
 SELECT a.id,
    a.codigo,
        CASE
            WHEN NOT perm.ver_sensivel AND a.tipo_origem = 'testemunho'::text THEN 'Rocha de Testemunho (reservado)'::text
            ELSE a.litologia
        END AS litologia,
    a.tipo_origem,
    a.status,
    a.finalidade,
    e.sigla AS empresa,
    e.id AS empresa_id,
    p.codigo AS projeto,
    a.projeto_id,
        CASE WHEN perm.ver_sensivel THEN a.afloramento_local ELSE NULL::text END AS afloramento_local,
        CASE WHEN perm.ver_sensivel THEN a.fornecedor ELSE NULL::text END AS fornecedor,
        CASE WHEN perm.ver_sensivel THEN a.bacia ELSE NULL::text END AS bacia,
        CASE WHEN perm.ver_sensivel THEN a.campo ELSE NULL::text END AS campo,
        CASE WHEN perm.ver_sensivel THEN a.poco ELSE NULL::text END AS poco,
        CASE WHEN perm.ver_sensivel THEN a.reservatorio ELSE NULL::text END AS reservatorio,
        CASE WHEN perm.ver_sensivel THEN a.profundidade_m ELSE NULL::numeric END AS profundidade_m,
    a.diametro_cm,
    a.comprimento_cm,
    a.massa_seca_g,
    a.permeabilidade_fabricante_md,
    pa.porosidade_pct,
    pa.permeabilidade_gas_md AS k_gas_md,
    pa.permeabilidade_liquido_md AS k_liquido_md,
        CASE WHEN perm.ver_sensivel THEN pa.pressao_confinamento_psi ELSE NULL::numeric END AS pressao_confinamento_psi,
    round((pi() * ((a.diametro_cm / 2::numeric) ^ 2::numeric)::double precision * a.comprimento_cm::double precision * pa.porosidade_pct::double precision / 100::double precision)::numeric, 3) AS volume_poroso_cm3,
        CASE WHEN perm.ver_sensivel THEN pd.permeabilidade_liquido_md ELSE NULL::numeric END AS k_liquido_depois_md,
        CASE WHEN perm.ver_sensivel THEN cf.pvbt ELSE NULL::numeric END AS pvbt,
        CASE WHEN perm.ver_sensivel THEN cf.breakthrough ELSE NULL::boolean END AS breakthrough,
        CASE WHEN perm.ver_sensivel THEN cf.razao_dp ELSE NULL::numeric END AS razao_dp,
    COALESCE(c_petro.n, 0::bigint) AS n_petrofisica,
    COALESCE(c_mct.n, 0::bigint) AS n_microct,
    COALESCE(c_cf.n, 0::bigint) AS n_coreflooding,
    COALESCE(c_reat.n, 0::bigint) AS n_reatividade,
    COALESCE(c_rda.n, 0::bigint) AS n_rda,
    COALESCE(c_drx.n, 0::bigint) AS n_drx,
    COALESCE(c_petr.n, 0::bigint) AS n_petrografia,
    COALESCE(c_mev.n, 0::bigint) AS n_mev,
    a.criado_em,
    a.atualizado_em,
    COALESCE(
        a.tipo_amostra,
        CASE
            WHEN a.finalidade ~~* '%rda%'::text THEN 'disco'::text
            WHEN a.finalidade ~~* '%core%'::text THEN 'plug'::text
            ELSE NULL::text
        END, pc.tipo_amostra,
        CASE
            WHEN a.comprimento_cm < 3::numeric THEN 'disco'::text
            WHEN a.comprimento_cm >= 3::numeric THEN 'plug'::text
            ELSE NULL::text
        END) AS tipo_amostra,
    "substring"(a.codigo, '^[A-Za-z]+'::text) AS prefixo,
    pc.significado AS significado_prefixo,
        CASE
            WHEN NOT perm.ver_sensivel THEN NULL::text
            ELSE COALESCE(fl.realizados, ( SELECT ((TRIM(BOTH FROM m.m[1]) || ' '::text) || TRIM(BOTH FROM m.m[2])) || ' (previsto)'::text
               FROM regexp_match(a.observacoes, 'Utiliza[cç][aã]o:[^\[]*?([A-Za-zÀ-ú][A-Za-zÀ-ú0-9 +]*?)\s*\[([^\]]+)\]'::text) m(m)))
        END AS fluidos,
    a.permeabilidade_fabricante_min_md,
    a.permeabilidade_fabricante_max_md,
    a.amostra_mae_id,
    mae.codigo AS amostra_mae_codigo,
    -- ---- novas (032): mineralogia pelo DRX mais recente (antes do ensaio) e nº de micrografias ----
    dx.fases_resumo AS drx_fases,
    dx.calcita_pct AS drx_calcita_pct,
    dx.dolomita_pct AS drx_dolomita_pct,
    COALESCE(c_img.n, 0::bigint) AS n_micrografias
   FROM amostras a
     JOIN projetos p ON p.id = a.projeto_id
     JOIN empresas e ON e.id = p.empresa_id
     LEFT JOIN amostras mae ON mae.id = a.amostra_mae_id
     LEFT JOIN prefixos_codigo pc ON pc.prefixo = upper("substring"(a.codigo, '^[A-Za-z]+'::text))
     CROSS JOIN LATERAL ( SELECT ( SELECT app.eh_servico_ou_postgres() AS eh_servico_ou_postgres) OR ( SELECT app.eh_admin() AS eh_admin) OR (a.projeto_id = ANY ((( SELECT app.projetos_visiveis() AS projetos_visiveis))::uuid[])) AS ver_sensivel) perm
     LEFT JOIN ( SELECT DISTINCT ON (analise_petrofisica.amostra_id) analise_petrofisica.amostra_id,
            analise_petrofisica.porosidade_pct,
            analise_petrofisica.permeabilidade_gas_md,
            analise_petrofisica.permeabilidade_liquido_md,
            analise_petrofisica.pressao_confinamento_psi
           FROM analise_petrofisica
          WHERE analise_petrofisica.momento = 'antes'::text
          ORDER BY analise_petrofisica.amostra_id, analise_petrofisica.data_ensaio DESC NULLS LAST, analise_petrofisica.id DESC) pa ON pa.amostra_id = a.id
     LEFT JOIN ( SELECT DISTINCT ON (analise_petrofisica.amostra_id) analise_petrofisica.amostra_id,
            analise_petrofisica.permeabilidade_liquido_md
           FROM analise_petrofisica
          WHERE analise_petrofisica.momento = 'depois'::text
          ORDER BY analise_petrofisica.amostra_id, analise_petrofisica.data_ensaio DESC NULLS LAST, analise_petrofisica.id DESC) pd ON pd.amostra_id = a.id
     LEFT JOIN ( SELECT DISTINCT ON (analise_coreflooding.amostra_id) analise_coreflooding.amostra_id,
            analise_coreflooding.pvbt,
            analise_coreflooding.breakthrough,
            analise_coreflooding.razao_dp
           FROM analise_coreflooding
          ORDER BY analise_coreflooding.amostra_id, analise_coreflooding.data_ensaio DESC NULLS LAST, analise_coreflooding.id DESC) cf ON cf.amostra_id = a.id
     LEFT JOIN ( SELECT analise_petrofisica.amostra_id, count(*) AS n
           FROM analise_petrofisica GROUP BY analise_petrofisica.amostra_id) c_petro ON c_petro.amostra_id = a.id
     LEFT JOIN ( SELECT analise_microct.amostra_id, count(*) AS n
           FROM analise_microct GROUP BY analise_microct.amostra_id) c_mct ON c_mct.amostra_id = a.id
     LEFT JOIN ( SELECT analise_coreflooding.amostra_id, count(*) AS n
           FROM analise_coreflooding GROUP BY analise_coreflooding.amostra_id) c_cf ON c_cf.amostra_id = a.id
     LEFT JOIN ( SELECT r.amostra_id, count(*) AS n
           FROM ( SELECT analise_reatividade_estatica.amostra_id, 'a'::text || analise_reatividade_estatica.id::text AS k
                   FROM analise_reatividade_estatica
                UNION
                 SELECT re.amostra_id, 'e'::text || re.ensaio_id::text
                   FROM v_reatividade_ensaios_amostra re) r
          GROUP BY r.amostra_id) c_reat ON c_reat.amostra_id = a.id
     LEFT JOIN ( SELECT analise_rda.amostra_id, count(*) AS n
           FROM analise_rda GROUP BY analise_rda.amostra_id) c_rda ON c_rda.amostra_id = a.id
     LEFT JOIN ( SELECT analise_drx.amostra_id, count(*) AS n
           FROM analise_drx GROUP BY analise_drx.amostra_id) c_drx ON c_drx.amostra_id = a.id
     LEFT JOIN ( SELECT analise_petrografia.amostra_id, count(*) AS n
           FROM analise_petrografia GROUP BY analise_petrografia.amostra_id) c_petr ON c_petr.amostra_id = a.id
     LEFT JOIN ( SELECT analise_mev.amostra_id, count(*) AS n
           FROM analise_mev GROUP BY analise_mev.amostra_id) c_mev ON c_mev.amostra_id = a.id
     LEFT JOIN ( SELECT u.amostra_id,
            string_agg(DISTINCT u.f, ' · '::text) AS realizados
           FROM ( SELECT c.amostra_id,
                    COALESCE(NULLIF(TRIM(BOTH FROM concat_ws(' '::text, c.acido, c.conc_valor::text, c.conc_unidade)), ''::text), s.nome_sistema) AS f
                   FROM analise_coreflooding c
                     LEFT JOIN sistemas_acidos s ON s.id_sistema = c.id_sistema
                UNION ALL
                 SELECT r.amostra_id, s.nome_sistema
                   FROM analise_rda r
                     JOIN sistemas_acidos s ON s.id_sistema = r.id_sistema
                UNION ALL
                 SELECT r.amostra_id, s.nome_sistema
                   FROM analise_reatividade_estatica r
                     JOIN sistemas_acidos s ON s.id_sistema = r.id_sistema
                UNION ALL
                 SELECT re.amostra_id, s.nome_sistema
                   FROM v_reatividade_ensaios_amostra re
                     JOIN reatividade_ensaios en ON en.id = re.ensaio_id
                     JOIN sistemas_acidos s ON s.id_sistema = en.id_sistema) u
          WHERE u.f IS NOT NULL
          GROUP BY u.amostra_id) fl ON fl.amostra_id = a.id
     LEFT JOIN LATERAL ( SELECT string_agg(f.mineral || COALESCE(' ' || round(f.pct, 1)::text || '%', ''), ' · ' ORDER BY f.pct DESC NULLS LAST) AS fases_resumo,
            sum(f.pct) FILTER (WHERE lower(f.mineral) LIKE 'calcita%') AS calcita_pct,
            sum(f.pct) FILTER (WHERE lower(f.mineral) LIKE 'dolomita%') AS dolomita_pct
           FROM drx_fases f
          WHERE f.analise_id = ( SELECT d.id FROM analise_drx d
                  WHERE d.amostra_id = a.id AND COALESCE(d.momento, 'antes') = 'antes'
                  ORDER BY d.data_ensaio DESC NULLS LAST, d.id DESC LIMIT 1)) dx ON true
     LEFT JOIN ( SELECT m.amostra_id, count(*) AS n
           FROM mev_imagens x JOIN analise_mev m ON m.id = x.analise_id
          GROUP BY m.amostra_id) c_img ON c_img.amostra_id = a.id
  WHERE ( SELECT app.eh_servico_ou_postgres() AS eh_servico_ou_postgres) OR ( SELECT app.eh_admin() AS eh_admin) OR ( SELECT app.membro_lcpetro() AS membro_lcpetro) OR (a.projeto_id = ANY ((( SELECT app.projetos_visiveis() AS projetos_visiveis))::uuid[]));

grant select on public.v_amostras to authenticated;

notify pgrst, 'reload schema';
