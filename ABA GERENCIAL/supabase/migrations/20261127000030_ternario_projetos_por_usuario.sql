-- =============================================================================
-- 030 — Diagrama ternário: cada usuário vê só os projetos liberados para ele
--
-- Antes (022) o espaço era todo compartilhado: quem tinha o módulo 'ternario' via todos os projetos.
-- Agora um projeto do ternário aparece para:
--   * o administrador (vê e altera tudo);
--   * quem criou o projeto (o projeto "é dele");
--   * quem o administrador liberou NAQUELE projeto (ternario_projetos_acesso);
--   * quem tem "todos os projetos" marcado no módulo (modulos_acesso.todos_projetos), ex.: o orientador.
-- O papel continua o do módulo: editor altera os projetos que vê; leitor só vê.
-- Pode ser rodada de novo.
-- =============================================================================

alter table public.modulos_acesso
    add column if not exists todos_projetos boolean not null default false;
comment on column public.modulos_acesso.todos_projetos is
    'ternário: vê todos os projetos (ex.: orientador). Falso = só os que criou e os liberados em ternario_projetos_acesso.';

create table if not exists public.ternario_projetos_acesso (
    projeto_id    bigint not null references public.ternario_projetos(id) on delete cascade,
    usuario_id    uuid not null references public.perfis(id) on delete cascade,
    concedido_por uuid default auth.uid() references public.perfis(id),
    concedido_em  timestamptz not null default now(),
    primary key (projeto_id, usuario_id)
);
create index if not exists ternario_projetos_acesso_usuario_idx on public.ternario_projetos_acesso (usuario_id);
comment on table public.ternario_projetos_acesso is 'Projetos do diagrama ternário liberados para cada usuário (além dos que ele criou).';

-- -----------------------------------------------------------------------------
-- Regras (security definer: leem as tabelas sem cair na própria RLS)
-- -----------------------------------------------------------------------------
create or replace function app.ternario_ver_projeto(p_projeto bigint)
returns boolean language sql stable security definer set search_path = public as $$
    select app.eh_admin()
        or (app.papel_no_modulo('ternario') is not null and (
               exists (select 1 from public.ternario_projetos p where p.id = p_projeto and p.criado_por = app.usuario_atual())
            or exists (select 1 from public.modulos_acesso m where m.usuario_id = app.usuario_atual() and m.modulo = 'ternario' and m.todos_projetos)
            or exists (select 1 from public.ternario_projetos_acesso a where a.projeto_id = p_projeto and a.usuario_id = app.usuario_atual())))
$$;

create or replace function app.ternario_editar_projeto(p_projeto bigint)
returns boolean language sql stable security definer set search_path = public as $$
    select app.eh_admin() or (app.papel_no_modulo('ternario') = 'editor' and app.ternario_ver_projeto(p_projeto))
$$;

-- projetos: ver/alterar pelos liberados; criar = editor do módulo (o projeto fica sendo dele)
drop policy if exists ternario_projetos_ler on public.ternario_projetos;
drop policy if exists ternario_projetos_escrever on public.ternario_projetos;
drop policy if exists ternario_projetos_criar on public.ternario_projetos;
drop policy if exists ternario_projetos_alterar on public.ternario_projetos;
drop policy if exists ternario_projetos_excluir on public.ternario_projetos;
-- "dono" testado na própria linha: o INSERT … RETURNING do aplicativo lê o projeto recém-criado,
-- que a função (outro instantâneo) ainda não enxerga
create policy ternario_projetos_ler on public.ternario_projetos for select
    using ((criado_por = app.usuario_atual() and app.papel_no_modulo('ternario') is not null) or app.ternario_ver_projeto(id));
create policy ternario_projetos_criar on public.ternario_projetos for insert
    with check (app.eh_admin() or (app.papel_no_modulo('ternario') = 'editor' and criado_por = app.usuario_atual()));
create policy ternario_projetos_alterar on public.ternario_projetos for update
    using (app.ternario_editar_projeto(id))
    with check (app.eh_admin() or (app.papel_no_modulo('ternario') = 'editor' and (criado_por = app.usuario_atual() or app.ternario_ver_projeto(id))));
create policy ternario_projetos_excluir on public.ternario_projetos for delete
    using (app.ternario_editar_projeto(id));

-- diagramas: seguem o projeto (inclusive ao mover de um projeto para outro)
drop policy if exists ternario_diagramas_ler on public.ternario_diagramas;
drop policy if exists ternario_diagramas_escrever on public.ternario_diagramas;
create policy ternario_diagramas_ler on public.ternario_diagramas for select
    using (app.ternario_ver_projeto(projeto_id));
create policy ternario_diagramas_escrever on public.ternario_diagramas for all
    using (app.ternario_editar_projeto(projeto_id)) with check (app.ternario_editar_projeto(projeto_id));

-- liberações por projeto: o usuário vê as dele; só o administrador muda
alter table public.ternario_projetos_acesso enable row level security;
drop policy if exists ternario_projetos_acesso_ler on public.ternario_projetos_acesso;
drop policy if exists ternario_projetos_acesso_admin on public.ternario_projetos_acesso;
create policy ternario_projetos_acesso_ler on public.ternario_projetos_acesso for select
    using (app.eh_admin() or usuario_id = app.usuario_atual());
create policy ternario_projetos_acesso_admin on public.ternario_projetos_acesso for all
    using (app.eh_admin()) with check (app.eh_admin());

-- -----------------------------------------------------------------------------
-- O administrador define, de uma vez, os projetos de um usuário
-- -----------------------------------------------------------------------------
create or replace function public.definir_projetos_ternario(p_usuario uuid, p_todos boolean, p_projetos bigint[])
returns void language plpgsql security definer set search_path = public as $$
begin
    if not app.eh_admin() then raise exception 'Só o administrador define os projetos' using errcode = '42501'; end if;
    update public.modulos_acesso set todos_projetos = coalesce(p_todos, false)
     where usuario_id = p_usuario and modulo = 'ternario';
    if not found then
        raise exception 'O usuário não tem acesso ao diagrama ternário: libere o aplicativo primeiro' using errcode = '23503';
    end if;
    delete from public.ternario_projetos_acesso
     where usuario_id = p_usuario and not (projeto_id = any (coalesce(p_projetos, '{}')));
    insert into public.ternario_projetos_acesso (projeto_id, usuario_id)
    select distinct x, p_usuario from unnest(coalesce(p_projetos, '{}')) x
    on conflict do nothing;
end $$;

grant select on public.ternario_projetos_acesso to authenticated;
grant insert, update, delete on public.ternario_projetos_acesso to authenticated;   -- a regra deixa só o admin
revoke all on public.ternario_projetos_acesso from anon;
grant execute on function app.ternario_ver_projeto(bigint), app.ternario_editar_projeto(bigint) to authenticated;
revoke execute on function app.ternario_ver_projeto(bigint), app.ternario_editar_projeto(bigint) from anon, public;
grant execute on function public.definir_projetos_ternario(uuid, boolean, bigint[]) to authenticated;
revoke execute on function public.definir_projetos_ternario(uuid, boolean, bigint[]) from anon, public;

notify pgrst, 'reload schema';
