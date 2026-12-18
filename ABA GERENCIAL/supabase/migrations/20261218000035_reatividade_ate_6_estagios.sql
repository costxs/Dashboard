-- Dissolução estática: de 4 até 6 estágios.
-- T1..T4 = 25, 50, 75 e 100 % do t50; T5 = 125 % e T6 = 150 % quando o ensaio precisa de mais pontos.
alter table public.reatividade_pontos
    drop constraint if exists reatividade_pontos_estagio_ordem_check;

alter table public.reatividade_pontos
    add constraint reatividade_pontos_estagio_ordem_check check (estagio_ordem between 1 and 6);
