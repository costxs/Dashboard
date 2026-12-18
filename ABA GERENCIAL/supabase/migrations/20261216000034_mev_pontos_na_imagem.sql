-- =============================================================================
-- 034: posição dos pontos de EDS na micrografia (pacote lcpetro_drx_mev, migração 027)
--
-- O relatório do AZtec traz a micrografia com os pontos desenhados (1, 2, 3, 4) e, separado, a tabela de cada ponto,
-- mas não traz a POSIÇÃO de cada ponto como dado. Quem importa marca cada ponto clicando na foto uma vez; daí em
-- diante, passar o mouse na bolinha mostra a composição daquele ponto.
--
-- x e y são relativos à imagem inteira (0 = esquerda/topo, 1 = direita/base). O ponto é o mesmo rótulo de
-- mev_eds.ponto ("Espectro 1"…).
--
-- Diferença do pacote: a política de escrita segue o estilo otimizado das outras tabelas filhas (migração 033),
-- com app.projetos_editaveis() avaliado uma vez (InitPlan), em vez de app.pode_editar_analise() por linha.
-- Pode rodar de novo sem erro.
-- =============================================================================

create table if not exists public.mev_pontos_imagem (
    imagem_id bigint not null references public.mev_imagens(id) on delete cascade,
    ponto     text   not null,
    x         real   not null check (x between 0 and 1),
    y         real   not null check (y between 0 and 1),
    -- área (retângulo) em vez de ponto: largura e altura relativas, a partir de (x, y) no canto superior esquerdo
    largura   real   check (largura is null or largura between 0 and 1),
    altura    real   check (altura is null or altura between 0 and 1),
    criado_em timestamptz not null default now(),
    primary key (imagem_id, ponto)
);

alter table public.mev_pontos_imagem enable row level security;

-- leitura: segue a RLS da imagem (que segue a da análise)
drop policy if exists mev_pontos_imagem_ler on public.mev_pontos_imagem;
create policy mev_pontos_imagem_ler on public.mev_pontos_imagem for select
    using (imagem_id in (select i.id from public.mev_imagens i));

drop policy if exists mev_pontos_imagem_escrever on public.mev_pontos_imagem;
create policy mev_pontos_imagem_escrever on public.mev_pontos_imagem for all
    using (imagem_id in (select i.id from public.mev_imagens i join public.analise_mev m on m.id = i.analise_id where
           m.amostra_id in (select a.id from public.amostras a where a.projeto_id = any ((select app.projetos_editaveis())::uuid[]))
           or (m.amostra_id is null and m.projeto_id = any ((select app.projetos_editaveis())::uuid[]))))
    with check (imagem_id in (select i.id from public.mev_imagens i join public.analise_mev m on m.id = i.analise_id where
           m.amostra_id in (select a.id from public.amostras a where a.projeto_id = any ((select app.projetos_editaveis())::uuid[]))
           or (m.amostra_id is null and m.projeto_id = any ((select app.projetos_editaveis())::uuid[]))));

grant select, insert, update, delete on public.mev_pontos_imagem to authenticated;
revoke all on public.mev_pontos_imagem from anon;

-- Pontos com a composição já junta (para o dashboard desenhar as bolinhas e o cartão de uma vez)
create or replace view public.v_mev_pontos
with (security_invoker = true) as
select p.imagem_id, i.analise_id, p.ponto, p.x, p.y, p.largura, p.altura,
       (select jsonb_agg(jsonb_build_object('elemento', e.elemento, 'pct_massa', e.pct_massa,
                                            'sigma_pct_massa', e.sigma_pct_massa, 'pct_atomico', e.pct_atomico)
                         order by e.pct_atomico desc nulls last)
          from public.mev_eds e where e.analise_id = i.analise_id and e.ponto = p.ponto) as elementos
from public.mev_pontos_imagem p
join public.mev_imagens i on i.id = p.imagem_id;

grant select on public.v_mev_pontos to authenticated;
revoke all on public.v_mev_pontos from anon;
