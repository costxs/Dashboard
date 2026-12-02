-- =============================================================================
-- 031 — HLB e HLD dos tensoativos (nova sub-aba da Reatividade)
--
-- Caracterização de tensoativos para escolher a formulação (água / óleo / tensoativo), o mesmo mundo dos
-- diagramas ternários. Três tabelas:
--   tensoativos     — catálogo compartilhado: HLB (Griffin/Davies/catálogo) e Cc (curvatura, para o HLD).
--                     É o valor reutilizável: cadastra uma vez e usa no HLB e no HLD.
--   hlb_formulacoes — por projeto: um blend de tensoativos e o HLBr resultante (média pesada, Eq. 1 do artigo).
--   hld_cenarios    — por projeto: um cálculo de HLD (tensoativo + óleo + sal + temperatura) e a varredura salva.
-- As contas ficam no app (calculoHlbHld.ts); o banco guarda as entradas e os resultados.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Catálogo de tensoativos (compartilhado, como litologias)
-- -----------------------------------------------------------------------------
create table if not exists public.tensoativos (
    id            bigint generated always as identity primary key,
    nome          text not null unique check (length(nome) between 1 and 200),
    abreviacao    text,
    tipo          text not null default 'nao_ionico' check (tipo in ('ionico', 'nao_ionico', 'outro')),
    hlb           numeric,
    hlb_metodo    text check (hlb_metodo in ('griffin', 'davies', 'mistura', 'catalogo')),
    grupos_davies jsonb,                 -- [{grupo, n}] quando o HLB veio de Davies
    cc            numeric,               -- curvatura característica (para o HLD); mais positivo = mais lipofílico
    k_eacn        numeric,               -- coeficiente do EACN quando difere de 0,16 (ex.: estendido ≈ 0,06)
    massa_molar_g_mol numeric,
    fonte         text,                  -- "catálogo do fabricante", "Davies", artigo…
    observacoes   text,
    criado_por    uuid default auth.uid() references public.perfis(id),
    criado_em     timestamptz not null default now(),
    atualizado_em timestamptz not null default now()
);
comment on table public.tensoativos is 'Catálogo de tensoativos: HLB e Cc para os cálculos de HLB (mistura) e HLD.';

-- -----------------------------------------------------------------------------
-- 2. Formulações HLB (blend de tensoativos por projeto)
-- -----------------------------------------------------------------------------
create table if not exists public.hlb_formulacoes (
    id            bigint generated always as identity primary key,
    projeto_id    uuid not null references public.projetos(id),
    nome          text not null,
    oleo          text,                  -- óleo da formulação (ex.: óleo de tucumã + PIP)
    hlb_requerido numeric,               -- HLB requerido do óleo (alvo), quando conhecido
    itens         jsonb not null default '[]'::jsonb,  -- [{id_tensoativo|nome, hlb, fracao}]
    hlbr_calculado numeric,
    observacoes   text,
    criado_por    uuid default auth.uid() references public.perfis(id),
    criado_em     timestamptz not null default now(),
    atualizado_em timestamptz not null default now(),
    unique (projeto_id, nome)
);

-- -----------------------------------------------------------------------------
-- 3. Cenários HLD (tensoativo + óleo + sal + temperatura, por projeto)
-- -----------------------------------------------------------------------------
create table if not exists public.hld_cenarios (
    id            bigint generated always as identity primary key,
    projeto_id    uuid not null references public.projetos(id),
    nome          text not null,
    id_tensoativo bigint references public.tensoativos(id) on delete set null,
    tipo          text not null check (tipo in ('ionico', 'nao_ionico', 'outro')),
    cc            numeric,
    k             numeric,
    alpha         numeric,
    eacn          numeric,
    oleo          text,
    salinidade_g_100ml numeric,
    salinidade_tensoativo_g_100ml numeric,
    temperatura_c numeric,
    b_etoxilado   numeric,
    hld           numeric,
    winsor        text check (winsor in ('I', 'II', 'III')),
    salinidade_otima numeric,
    eacn_otimo    numeric,
    temperatura_otima numeric,
    variavel_varredura text check (variavel_varredura in ('salinidade_g_100ml', 'temperatura_c', 'eacn', 'cc')),
    varredura     jsonb,                 -- {pontos:[{x,hld,winsor}], cruzamento}
    observacoes   text,
    criado_por    uuid default auth.uid() references public.perfis(id),
    criado_em     timestamptz not null default now(),
    atualizado_em timestamptz not null default now(),
    unique (projeto_id, nome)
);

-- -----------------------------------------------------------------------------
-- 4. Gatilhos (atualizado_em e histórico; as tabelas são novas, então ligo na mão)
-- -----------------------------------------------------------------------------
do $$ declare t text; begin
  foreach t in array array['tensoativos', 'hlb_formulacoes', 'hld_cenarios'] loop
    execute format('drop trigger if exists %1$s_atualizado on public.%1$s', t);
    execute format('create trigger %1$s_atualizado before update on public.%1$s for each row execute function public.tg_atualizado_em()', t);
    execute format('drop trigger if exists %1$s_historico on public.%1$s', t);
    execute format('create trigger %1$s_historico after insert or update or delete on public.%1$s for each row execute function public.tg_historico(''id'')', t);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- 5. Acesso
-- -----------------------------------------------------------------------------
alter table public.tensoativos     enable row level security;
alter table public.hlb_formulacoes enable row level security;
alter table public.hld_cenarios    enable row level security;

drop policy if exists tensoativos_ler on public.tensoativos;
drop policy if exists tensoativos_escrever on public.tensoativos;
create policy tensoativos_ler on public.tensoativos for select using (app.logado());
create policy tensoativos_escrever on public.tensoativos for all using (app.eh_editor()) with check (app.eh_editor());

do $$ declare t text; begin
  foreach t in array array['hlb_formulacoes', 'hld_cenarios'] loop
    execute format('drop policy if exists %1$s_ler on public.%1$s', t);
    execute format('drop policy if exists %1$s_escrever on public.%1$s', t);
    execute format('create policy %1$s_ler on public.%1$s for select using (app.pode_ver(projeto_id))', t);
    execute format('create policy %1$s_escrever on public.%1$s for all using (app.pode_editar(projeto_id)) with check (app.pode_editar(projeto_id))', t);
  end loop;
end $$;

grant select, insert, update, delete on public.tensoativos, public.hlb_formulacoes, public.hld_cenarios to authenticated;
revoke all on public.tensoativos, public.hlb_formulacoes, public.hld_cenarios from anon;

-- -----------------------------------------------------------------------------
-- 6. Semente: tensoativos comuns do laboratório (HLB de catálogo do fabricante; Cc típico da literatura)
--    Valores de Cc são aproximados — ajuste conforme os seus ensaios.
-- -----------------------------------------------------------------------------
insert into public.tensoativos (nome, abreviacao, tipo, hlb, hlb_metodo, cc, fonte) values
    ('Polysorbate 20 (Tween 20)',  'T20',  'nao_ionico', 16.7, 'catalogo', -1.0, 'catálogo do fabricante'),
    ('Polysorbate 40 (Tween 40)',  'T40',  'nao_ionico', 15.6, 'catalogo', -0.8, 'catálogo do fabricante'),
    ('Polysorbate 60 (Tween 60)',  'T60',  'nao_ionico', 14.9, 'catalogo', -0.6, 'catálogo do fabricante'),
    ('Polysorbate 80 (Tween 80)',  'T80',  'nao_ionico', 15.0, 'catalogo', -0.5, 'catálogo do fabricante'),
    ('Sorbitan oleate (Span 80)',  'S80',  'outro',       4.3, 'catalogo',  1.5, 'catálogo do fabricante'),
    ('Sorbitan trioleate (Span 85)','S85', 'outro',       1.8, 'catalogo',  2.5, 'catálogo do fabricante')
on conflict (nome) do nothing;

notify pgrst, 'reload schema';
