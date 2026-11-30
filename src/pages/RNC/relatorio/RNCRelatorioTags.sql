-- =====================================================================================
-- RNC | AJUSTE DA LISTAGEM PUBLICA PARA RETORNAR TAGS
-- Execute no SQL Editor do Supabase.
-- =====================================================================================

-- A funcao anterior nao retornava a coluna tags da tb_r_registros.
-- Como o formato de retorno muda, e necessario remover e recriar a funcao.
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
  tags jsonb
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
    coalesce(to_jsonb(r.tags), '[]'::jsonb) as tags
  from public.tb_r_registros r
  order by r.data_criacao desc
  limit 200;
$$;

revoke all on function public.rnc_listar_registros_publico() from public;
grant execute on function public.rnc_listar_registros_publico() to anon, authenticated;

-- Conferencia:
-- select id, campo, tags from public.rnc_listar_registros_publico();
