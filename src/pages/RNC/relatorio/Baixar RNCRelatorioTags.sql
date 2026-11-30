-- =====================================================================================
-- RNC | CATALOGO PUBLICO DE TAGS E LISTAGEM PUBLICA COM TAGS
-- Execute este arquivo completo no SQL Editor do Supabase.
-- =====================================================================================

create or replace function public.rnc_listar_tags_publico()
returns table (
  id bigint,
  nome text,
  cor text,
  status text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    t.id,
    t.nome,
    t.cor,
    t.status
  from public.tb_r_tag t
  where t.status = 'ativo'
  order by t.nome;
$$;

revoke all on function public.rnc_listar_tags_publico() from public;
grant execute on function public.rnc_listar_tags_publico() to anon, authenticated;

-- A listagem precisa devolver os IDs gravados em tb_r_registros.tags.
drop function if exists public.rnc_listar_registros_publico();

create function public.rnc_listar_registros_publico()
returns table (
  id bigint,
  cod_campo text,
  campo text,
  data_ocorrencia date,
  id_area bigint,
  area text,
  desc_rnc text,
  responsavel text,
  data_criacao timestamptz,
  usuario_criacao text,
  imagens text[],
  tags text[]
)
language sql
stable
security definer
set search_path = public
as $$
  select
    r.id,
    r.cod_campo,
    r.campo,
    r.data_ocorrencia,
    r.id_area,
    r.area,
    r.desc_rnc,
    r.responsavel,
    r.data_criacao,
    r.usuario_criacao,
    coalesce(r.imagens, array[]::text[]) as imagens,
    coalesce(r.tags::text[], array[]::text[]) as tags
  from public.tb_r_registros r
  order by r.data_criacao desc
  limit 200;
$$;

revoke all on function public.rnc_listar_registros_publico() from public;
grant execute on function public.rnc_listar_registros_publico() to anon, authenticated;

-- Conferencias:
-- select * from public.rnc_listar_tags_publico();
-- select id, campo, tags from public.rnc_listar_registros_publico();
