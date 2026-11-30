-- =====================================================================================
-- RNC | CONCLUSAO DO PLANO DE ACAO
--
-- Pre-requisitos ja executados:
--   tb_r_plano_acao.desc_conclusao
--   tb_r_plano_acao.imagens_conclusao
--   tb_r_plano_acao.id_user_conclusao
--   constraint fk_tb_r_plano_acao_user_conclusao
--   constraint ck_tb_r_plano_acao_imagens_conclusao
--   constraint ck_tb_r_plano_acao_conclusao
-- =====================================================================================


-- =====================================================================================
-- 1. STORAGE | PERMITIR EVIDENCIAS DE CONCLUSAO
--
-- Caminho adotado:
--   rnc-conclusao/{id_plano}/{uuid}.webp
--
-- O bucket rnc-imagens continua publico e limitado a arquivos WebP de ate 1 MB.
-- =====================================================================================

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'rnc-imagens',
  'rnc-imagens',
  true,
  1048576,
  array['image/webp']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;


drop policy if exists "RNC upload de imagens" on storage.objects;

create policy "RNC upload de imagens"
on storage.objects
for insert
to anon, authenticated
with check (
  bucket_id = 'rnc-imagens'
  and lower(storage.extension(name)) = 'webp'
  and (
    name like 'rnc/%'
    or name like 'rnc-conclusao/%'
  )
);


-- =====================================================================================
-- 2. RPC | CONCLUIR PLANO DE ACAO
--
-- Permitido para usuario ativo dos niveis normal, gerente ou admin.
-- O trigger rnc_controlar_plano_acao define automaticamente:
--   dt_conclusao
--   dt_atualizacao
--   CONCLUIDO ou CONCLUIDO_ATRASO
-- =====================================================================================

create or replace function public.rnc_concluir_plano_acao(
  p_usuario_id bigint,
  p_plano_id bigint,
  p_desc_conclusao text,
  p_imagens_conclusao text[] default '{}'
)
returns table (
  plano_id bigint,
  rnc_id bigint,
  status_final text,
  data_conclusao timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id_rnc bigint;
  v_status text;
  v_dt_conclusao timestamptz;
  v_imagens text[];
begin
  -- Usuario do login proprio precisa existir, estar ativo e possuir nivel permitido.
  if not public.rnc_usuario_ativo(p_usuario_id) then
    raise exception 'Usuario inativo ou nao autorizado.';
  end if;

  -- Detalhamento obrigatorio da conclusao.
  if length(trim(coalesce(p_desc_conclusao, ''))) < 5 then
    raise exception 'O detalhamento da conclusao deve ter pelo menos 5 caracteres.';
  end if;

  v_imagens := coalesce(p_imagens_conclusao, array[]::text[]);

  -- Limite de evidencias.
  if coalesce(array_length(v_imagens, 1), 0) > 3 then
    raise exception 'A conclusao pode possuir no maximo 3 imagens.';
  end if;

  -- Cada evidencia deve estar no diretorio do proprio plano e ser WebP.
  if exists (
    select 1
    from unnest(v_imagens) as caminho
    where caminho is null
       or trim(caminho) = ''
       or caminho not like ('rnc-conclusao/' || p_plano_id::text || '/%')
       or lower(caminho) not like '%.webp'
  ) then
    raise exception 'Caminho de imagem da conclusao invalido.';
  end if;

  -- Bloqueia o registro durante a conclusao para impedir duas conclusoes simultaneas.
  select
    p.id_rnc,
    p.status,
    p.dt_conclusao
  into
    v_id_rnc,
    v_status,
    v_dt_conclusao
  from public.tb_r_plano_acao p
  where p.id = p_plano_id
  for update;

  if not found then
    raise exception 'Plano de acao nao encontrado.';
  end if;

  if v_status in ('CONCLUIDO', 'CONCLUIDO_ATRASO')
     or v_dt_conclusao is not null then
    raise exception 'Este plano de acao ja foi concluido.';
  end if;

  update public.tb_r_plano_acao
  set
    desc_conclusao = trim(p_desc_conclusao),
    imagens_conclusao = v_imagens,
    id_user_conclusao = p_usuario_id,
    status = 'CONCLUIDO'
  where id = p_plano_id;

  -- O trigger executado no UPDATE acima ja classificou o status final.
  return query
  select
    p.id,
    p.id_rnc,
    p.status,
    p.dt_conclusao
  from public.tb_r_plano_acao p
  where p.id = p_plano_id;
end;
$$;


-- =====================================================================================
-- 3. LISTAGEM PUBLICA DOS PLANOS | RETORNO ATUALIZADO
--
-- PostgreSQL nao permite alterar o formato de retorno usando apenas
-- CREATE OR REPLACE. Por isso, removemos e recriamos a funcao.
-- =====================================================================================

drop function if exists public.rnc_listar_planos_publico();

create function public.rnc_listar_planos_publico()
returns table (
  id bigint,
  id_rnc bigint,
  desc_causa text,
  desc_acao text,
  dt_prazo date,
  responsavel text,
  dt_criacao timestamptz,
  id_user bigint,
  dt_atualizacao timestamptz,
  dt_conclusao timestamptz,
  status text,
  desc_conclusao text,
  imagens_conclusao text[],
  id_user_conclusao bigint,
  usuario_conclusao text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id,
    p.id_rnc,
    p.desc_causa,
    p.desc_acao,
    p.dt_prazo,
    p.responsavel,
    p.dt_criacao,
    p.id_user,
    p.dt_atualizacao,
    p.dt_conclusao,
    p.status,
    p.desc_conclusao,
    coalesce(p.imagens_conclusao, array[]::text[]) as imagens_conclusao,
    p.id_user_conclusao,
    u.nick::text as usuario_conclusao
  from public.tb_r_plano_acao p
  left join public.tb_r_user u
    on u.id = p.id_user_conclusao
  order by
    p.dt_criacao desc,
    p.id desc;
$$;


-- =====================================================================================
-- 4. PERMISSOES
-- =====================================================================================

revoke all
on function public.rnc_concluir_plano_acao(bigint, bigint, text, text[])
from public;

grant execute
on function public.rnc_concluir_plano_acao(bigint, bigint, text, text[])
to anon, authenticated;

revoke all
on function public.rnc_listar_planos_publico()
from public;

grant execute
on function public.rnc_listar_planos_publico()
to anon, authenticated;


-- =====================================================================================
-- 5. TESTES DE CONFERENCIA
-- =====================================================================================

-- Conferir retorno atualizado da listagem:
-- select *
-- from public.rnc_listar_planos_publico()
-- where id = 3;

-- Testar conclusao SEM imagens:
-- select *
-- from public.rnc_concluir_plano_acao(
--   1,
--   3,
--   'A tabela de manejo da irrigacao foi corrigida e validada pela equipe responsavel.',
--   array[]::text[]
-- );

-- Exemplo de conclusao COM imagens, depois de enviar os arquivos ao Storage:
-- select *
-- from public.rnc_concluir_plano_acao(
--   1,
--   3,
--   'A tabela de manejo da irrigacao foi corrigida e validada pela equipe responsavel.',
--   array[
--     'rnc-conclusao/3/11111111-1111-1111-1111-111111111111.webp',
--     'rnc-conclusao/3/22222222-2222-2222-2222-222222222222.webp'
--   ]::text[]
-- );
