-- =============================================================================
-- 0033 (pacote lcpetro_drx_mev "026"): DRX e MEV sem precisar de amostra do banco + tipo de imagem do MEV
--
-- Nem toda amostra que vai ao DRX/MEV está no banco de amostras (ex.: rochas de afloramento comercial
-- compradas prontas, ou amostras de outro trabalho). Agora a análise pode ficar:
--   • VINCULADA: amostra_id preenchido (como antes); o projeto vem da amostra;
--   • SEM VÍNCULO: amostra_id vazio, com o nome da amostra como veio no relatório (amostra_rotulo) e o projeto
--     escolhido na tela (projeto_id). Quem vê/edita é quem vê/edita o projeto.
-- Depois, se a amostra entrar no banco, vincular_analise_amostra() liga a análise a ela (mesmo projeto).
--
-- Arquivos de análises sem vínculo ficam no Storage em projetos/<projeto_id>/<analise>/...
--
-- MEV: mev_imagens.tipo = micrografia | mapa_eds | grafico_eds, e o TIFF original (o navegador não mostra TIFF;
-- a imagem mostrada é um PNG convertido) fica guardado e ligado em arquivo_original_id.
--
-- Pode rodar de novo sem erro.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Colunas
-- -----------------------------------------------------------------------------
alter table public.analise_drx alter column amostra_id drop not null;
alter table public.analise_drx add column if not exists projeto_id uuid references public.projetos(id) on delete cascade;
alter table public.analise_drx add column if not exists amostra_rotulo text;

alter table public.analise_mev alter column amostra_id drop not null;
alter table public.analise_mev add column if not exists projeto_id uuid references public.projetos(id) on delete cascade;
alter table public.analise_mev add column if not exists amostra_rotulo text;

alter table public.curvas alter column amostra_id drop not null;
alter table public.curvas add column if not exists projeto_id uuid references public.projetos(id) on delete cascade;

alter table public.arquivos add column if not exists projeto_id uuid references public.projetos(id) on delete cascade;

alter table public.mev_imagens add column if not exists tipo text;
alter table public.mev_imagens add column if not exists arquivo_original_id bigint references public.arquivos(id) on delete set null;
alter table public.mev_imagens drop constraint if exists mev_imagens_tipo_check;
alter table public.mev_imagens add constraint mev_imagens_tipo_check check (tipo in ('micrografia', 'mapa_eds', 'grafico_eds'));

-- projeto das linhas que já existem (todas vinculadas)
update public.analise_drx set projeto_id = app.projeto_da_amostra(amostra_id) where projeto_id is null and amostra_id is not null;
update public.analise_mev set projeto_id = app.projeto_da_amostra(amostra_id) where projeto_id is null and amostra_id is not null;
update public.curvas      set projeto_id = app.projeto_da_amostra(amostra_id) where projeto_id is null and amostra_id is not null;
update public.mev_imagens set tipo = 'micrografia' where tipo is null;

-- a análise precisa de UM dos dois: amostra do banco, ou nome + projeto
alter table public.analise_drx drop constraint if exists analise_drx_amostra_ou_nome;
alter table public.analise_drx add constraint analise_drx_amostra_ou_nome
    check (amostra_id is not null or (projeto_id is not null and nullif(btrim(amostra_rotulo), '') is not null));
alter table public.analise_mev drop constraint if exists analise_mev_amostra_ou_nome;
alter table public.analise_mev add constraint analise_mev_amostra_ou_nome
    check (amostra_id is not null or (projeto_id is not null and nullif(btrim(amostra_rotulo), '') is not null));
alter table public.curvas drop constraint if exists curvas_amostra_ou_projeto;
alter table public.curvas add constraint curvas_amostra_ou_projeto check (amostra_id is not null or projeto_id is not null);

-- com amostra, o projeto é sempre o da amostra (não dá para "mudar de projeto" por fora)
create or replace function public.tg_projeto_da_amostra()
returns trigger language plpgsql as $$
begin
    if new.amostra_id is not null then
        new.projeto_id := app.projeto_da_amostra(new.amostra_id);
    end if;
    return new;
end $$;

do $$
declare t text;
begin
    foreach t in array array['analise_drx', 'analise_mev', 'curvas'] loop
        execute format('drop trigger if exists %1$s_projeto on public.%1$s', t);
        execute format('create trigger %1$s_projeto before insert or update of amostra_id, projeto_id on public.%1$s
                        for each row execute function public.tg_projeto_da_amostra()', t);
    end loop;
end $$;

create index if not exists analise_drx_projeto_idx on public.analise_drx (projeto_id);
create index if not exists analise_mev_projeto_idx on public.analise_mev (projeto_id);

-- -----------------------------------------------------------------------------
-- 2. Acesso: pela amostra quando há; senão, pelo projeto
-- -----------------------------------------------------------------------------
create or replace function app.pode_ver_analise(a uuid, p uuid)
returns boolean language sql stable as $$
    select case when a is not null then coalesce(app.pode_ver_amostra(a), false)
                else p is not null and coalesce(app.pode_ver(p), false) end
$$;
create or replace function app.pode_editar_analise(a uuid, p uuid)
returns boolean language sql stable as $$
    select case when a is not null then coalesce(app.pode_editar_amostra(a), false)
                else p is not null and coalesce(app.pode_editar(p), false) end
$$;
grant execute on function app.pode_ver_analise(uuid, uuid), app.pode_editar_analise(uuid, uuid) to authenticated;

-- Políticas no formato otimizado da 024 (listas calculadas uma vez por consulta, (select ...)):
-- com amostra, a regra é exatamente a de antes; sem amostra, vale o projeto da análise.
do $$
declare t text;
begin
    foreach t in array array['analise_drx', 'analise_mev', 'curvas'] loop
        execute format('drop policy if exists %1$s_ler on public.%1$s', t);
        execute format('drop policy if exists %1$s_escrever on public.%1$s', t);
        execute format('create policy %1$s_ler on public.%1$s for select using (
                            (select app.eh_admin())
                            or amostra_id = any ((select app.amostras_visiveis_diretas())::uuid[])
                            or (amostra_id is null and projeto_id = any ((select app.projetos_visiveis())::uuid[])))', t);
        execute format('create policy %1$s_escrever on public.%1$s for all
                        using (amostra_id in (select a.id from public.amostras a where a.projeto_id = any ((select app.projetos_editaveis())::uuid[]))
                               or (amostra_id is null and projeto_id = any ((select app.projetos_editaveis())::uuid[])))
                        with check (amostra_id in (select a.id from public.amostras a where a.projeto_id = any ((select app.projetos_editaveis())::uuid[]))
                               or (amostra_id is null and projeto_id = any ((select app.projetos_editaveis())::uuid[])))', t);
    end loop;
end $$;

-- tabelas-filhas: a leitura já segue a análise-mãe (RLS dela); a escrita passa a aceitar análise sem amostra
do $$
declare r record;
begin
    for r in select * from (values ('drx_fases', 'analise_drx'), ('drx_picos', 'analise_drx'),
                                   ('mev_eds', 'analise_mev'), ('mev_imagens', 'analise_mev')) v(filha, mae) loop
        execute format('drop policy if exists %1$s_escrever on public.%1$s', r.filha);
        execute format('create policy %1$s_escrever on public.%1$s for all
                        using (analise_id in (select m.id from public.%2$s m where
                               m.amostra_id in (select a.id from public.amostras a where a.projeto_id = any ((select app.projetos_editaveis())::uuid[]))
                               or (m.amostra_id is null and m.projeto_id = any ((select app.projetos_editaveis())::uuid[]))))
                        with check (analise_id in (select m.id from public.%2$s m where
                               m.amostra_id in (select a.id from public.amostras a where a.projeto_id = any ((select app.projetos_editaveis())::uuid[]))
                               or (m.amostra_id is null and m.projeto_id = any ((select app.projetos_editaveis())::uuid[]))))', r.filha, r.mae);
    end loop;
end $$;

drop policy if exists curva_pontos_escrever on public.curva_pontos;
create policy curva_pontos_escrever on public.curva_pontos for all
    using (curva_id in (select c.id from public.curvas c where
           c.amostra_id in (select a.id from public.amostras a where a.projeto_id = any ((select app.projetos_editaveis())::uuid[]))
           or (c.amostra_id is null and c.projeto_id = any ((select app.projetos_editaveis())::uuid[]))))
    with check (curva_id in (select c.id from public.curvas c where
           c.amostra_id in (select a.id from public.amostras a where a.projeto_id = any ((select app.projetos_editaveis())::uuid[]))
           or (c.amostra_id is null and c.projeto_id = any ((select app.projetos_editaveis())::uuid[]))));

-- arquivos: de amostra, de projeto (análise sem vínculo) ou de publicação / gerais (editor)
drop policy if exists arquivos_ler on public.arquivos;
drop policy if exists arquivos_escrever on public.arquivos;
create policy arquivos_ler on public.arquivos for select
    using ((amostra_id is not null and amostra_id in (select a.id from public.amostras a where a.projeto_id = any ((select app.projetos_visiveis())::uuid[])))
        or (amostra_id is null and projeto_id is not null and projeto_id = any ((select app.projetos_visiveis())::uuid[]))
        or (id_referencia is not null and exists (
                select 1 from public.publicacoes p where p.id_referencia = arquivos.id_referencia)));
create policy arquivos_escrever on public.arquivos for all
    using ((amostra_id is not null and amostra_id in (select a.id from public.amostras a where a.projeto_id = any ((select app.projetos_editaveis())::uuid[])))
        or (amostra_id is null and projeto_id is not null and projeto_id = any ((select app.projetos_editaveis())::uuid[]))
        or (amostra_id is null and projeto_id is null and (select app.eh_editor())))
    with check ((amostra_id is not null and amostra_id in (select a.id from public.amostras a where a.projeto_id = any ((select app.projetos_editaveis())::uuid[])))
        or (amostra_id is null and projeto_id is not null and projeto_id = any ((select app.projetos_editaveis())::uuid[]))
        or (amostra_id is null and projeto_id is null and (select app.eh_editor())));

-- Storage: nova pasta projetos/<projeto_id>/...
create or replace function app.pode_ver_objeto(caminho text)
returns boolean language sql stable as $$
    select case (storage.foldername(caminho))[1]
        when 'amostras' then
            app.pode_ver_amostra(app.uuid_ou_nulo((storage.foldername(caminho))[2]))
        when 'projetos' then
            coalesce(app.pode_ver(app.uuid_ou_nulo((storage.foldername(caminho))[2])), false)
        when 'publicacoes' then
            exists (select 1 from public.publicacoes p
                    where p.id_referencia = (storage.foldername(caminho))[2])
        else false
    end
$$;

create or replace function app.pode_editar_objeto(caminho text)
returns boolean language sql stable as $$
    select case (storage.foldername(caminho))[1]
        when 'amostras' then
            app.pode_editar_amostra(app.uuid_ou_nulo((storage.foldername(caminho))[2]))
        when 'projetos' then
            coalesce(app.pode_editar(app.uuid_ou_nulo((storage.foldername(caminho))[2])), false)
        when 'publicacoes' then
            exists (select 1 from public.publicacoes p
                    where p.id_referencia = (storage.foldername(caminho))[2]
                      and case when p.projeto_id is null then app.eh_editor()
                               else app.pode_editar(p.projeto_id) end)
        else false
    end
$$;

-- -----------------------------------------------------------------------------
-- 3. Vincular depois: análise sem vínculo -> amostra do banco (do mesmo projeto)
-- -----------------------------------------------------------------------------
create or replace function public.vincular_analise_amostra(p_tabela text, p_id bigint, p_amostra uuid)
returns void language plpgsql security invoker set search_path = public as $$
declare
    v_proj uuid;
    v_n    int;
begin
    if p_tabela not in ('analise_drx', 'analise_mev') then
        raise exception 'tabela inválida: %', p_tabela;
    end if;
    execute format('select projeto_id from public.%I where id = $1', p_tabela) into v_proj using p_id;
    if v_proj is null then
        raise exception 'análise não encontrada (ou sem permissão)';
    end if;
    if app.projeto_da_amostra(p_amostra) is distinct from v_proj then
        raise exception 'a amostra é de outro projeto: só dá para vincular a uma amostra do mesmo projeto da análise';
    end if;
    execute format('update public.%I set amostra_id = $1 where id = $2', p_tabela) using p_amostra, p_id;
    get diagnostics v_n = row_count;
    if v_n = 0 then
        raise exception 'sem permissão para alterar esta análise';
    end if;
    update public.curvas   set amostra_id = p_amostra where analise_tabela = p_tabela and analise_id = p_id;
    update public.arquivos set amostra_id = p_amostra where analise_tabela = p_tabela and analise_id = p_id;
end $$;
grant execute on function public.vincular_analise_amostra(text, bigint, uuid) to authenticated;
revoke execute on function public.vincular_analise_amostra(text, bigint, uuid) from anon;

-- -----------------------------------------------------------------------------
-- 4. Views
-- -----------------------------------------------------------------------------
-- EDS com o nome da amostra mesmo sem vínculo (colunas antigas iguais; novas no fim)
create or replace view public.v_mev_eds
with (security_invoker = true) as
select m.amostra_id, coalesce(a.codigo, m.amostra_rotulo) as amostra, m.momento, e.analise_id, e.ponto, e.tipo_ponto,
       e.elemento, e.linha, e.pct_massa, e.sigma_pct_massa, e.pct_atomico,
       (m.amostra_id is not null) as vinculada, m.projeto_id
from public.mev_eds e
join public.analise_mev m on m.id = e.analise_id
left join public.amostras a on a.id = m.amostra_id;

-- todas as análises de DRX e MEV, vinculadas ou não (lista do gerencial e do dashboard)
create or replace view public.v_analises_drx_mev
with (security_invoker = true) as
select 'drx'::text as ensaio, d.id, d.amostra_id, coalesce(a.codigo, d.amostra_rotulo) as amostra,
       (d.amostra_id is not null) as vinculada, d.projeto_id, d.data_ensaio, d.momento,
       (select string_agg(f.mineral || coalesce(' ' || to_char(f.pct, 'FM990.0') || '%', ''), ' · ' order by f.pct desc nulls last)
          from public.drx_fases f where f.analise_id = d.id) as resumo,
       d.criado_em
from public.analise_drx d
left join public.amostras a on a.id = d.amostra_id
union all
select 'mev', m.id, m.amostra_id, coalesce(a.codigo, m.amostra_rotulo),
       (m.amostra_id is not null), m.projeto_id, m.data_ensaio, m.momento,
       concat_ws(' · ',
         (select count(distinct e.ponto) || case when count(distinct e.ponto) = 1 then ' ponto' else ' pontos' end || ' de EDS'
            from public.mev_eds e where e.analise_id = m.id having count(*) > 0),
         (select count(*) || case when count(*) = 1 then ' imagem' else ' imagens' end
            from public.mev_imagens i where i.analise_id = m.id having count(*) > 0)),
       m.criado_em
from public.analise_mev m
left join public.amostras a on a.id = m.amostra_id;

grant select on public.v_mev_eds, public.v_analises_drx_mev to authenticated;
revoke all on public.v_mev_eds, public.v_analises_drx_mev from anon;
