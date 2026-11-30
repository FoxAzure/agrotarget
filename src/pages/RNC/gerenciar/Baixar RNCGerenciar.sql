-- =====================================================================================
-- RNC | ADMINISTRACAO COMPLETA DE RNCS
--
-- Funcoes exclusivas para usuario ativo com nivel = 'admin'.
-- O React continua sem acesso direto de escrita nas tabelas protegidas por RLS.
--
-- Operacoes disponibilizadas:
--   1. Consultar mapa administrativo completo das RNCs
--   2. Atualizar dados gerais e tags da RNC
--   3. Atualizar o plano de acao
--   4. Atualizar os dados da conclusao
--   5. Resetar a conclusao
--   6. Limpar imagens da ocorrencia
--   7. Limpar evidencias da conclusao
--   8. Excluir o plano de acao
--   9. Excluir a RNC completa
--
-- IMPORTANTE SOBRE O STORAGE:
-- As funcoes que removem imagens retornam os caminhos que devem ser apagados no bucket
-- rnc-imagens pelo React, depois que a operacao no banco for confirmada.
-- =====================================================================================


-- =====================================================================================
-- 1. FUNCAO AUXILIAR | VALIDAR ADMINISTRADOR
-- =====================================================================================

create or replace function public.rnc_usuario_admin(p_usuario_id bigint)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.tb_r_user u
    where u.id = p_usuario_id
      and u.ativo = true
      and u.nivel = 'admin'
  );
$$;

revoke all on function public.rnc_usuario_admin(bigint) from public;
grant execute on function public.rnc_usuario_admin(bigint) to anon, authenticated;


-- =====================================================================================
-- 2. MAPA ADMINISTRATIVO COMPLETO
--
-- Retorna RNC, tags detalhadas, imagens, plano, conclusao e usuarios envolvidos.
-- =====================================================================================

create or replace function public.rnc_admin_listar_mapa(p_usuario_id bigint)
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
  id_usuario_criacao bigint,
  usuario_criacao text,
  imagens text[],
  tags text[],
  tags_detalhes jsonb,
  plano jsonb
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.rnc_usuario_admin(p_usuario_id) then
    raise exception 'Acesso permitido somente para administrador.';
  end if;

  return query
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
    r.id_usuario_criacao,
    r.usuario_criacao,
    coalesce(r.imagens, array[]::text[]) as imagens,
    coalesce(r.tags::text[], array[]::text[]) as tags,
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', t.id,
            'nome', t.nome,
            'cor', t.cor,
            'status', t.status
          )
          order by t.nome
        )
        from unnest(coalesce(r.tags::text[], array[]::text[])) as tag_id(valor)
        join public.tb_r_tag t
          on t.id = case
            when trim(tag_id.valor) ~ '^[0-9]+$' then trim(tag_id.valor)::bigint
            else null
          end
      ),
      '[]'::jsonb
    ) as tags_detalhes,
    case
      when p.id is null then null
      else jsonb_build_object(
        'id', p.id,
        'id_rnc', p.id_rnc,
        'desc_causa', p.desc_causa,
        'desc_acao', p.desc_acao,
        'dt_prazo', p.dt_prazo,
        'responsavel', p.responsavel,
        'dt_criacao', p.dt_criacao,
        'id_user', p.id_user,
        'usuario_plano', up.nick,
        'dt_atualizacao', p.dt_atualizacao,
        'dt_conclusao', p.dt_conclusao,
        'status', p.status,
        'desc_conclusao', p.desc_conclusao,
        'imagens_conclusao', coalesce(p.imagens_conclusao, array[]::text[]),
        'id_user_conclusao', p.id_user_conclusao,
        'usuario_conclusao', uc.nick
      )
    end as plano
  from public.tb_r_registros r
  left join public.tb_r_plano_acao p
    on p.id_rnc = r.id
  left join public.tb_r_user up
    on up.id = p.id_user
  left join public.tb_r_user uc
    on uc.id = p.id_user_conclusao
  order by r.data_criacao desc, r.id desc;
end;
$$;


-- =====================================================================================
-- 3. ATUALIZAR DADOS GERAIS E TAGS DA RNC
-- =====================================================================================

create or replace function public.rnc_admin_atualizar_rnc(
  p_usuario_id bigint,
  p_rnc_id bigint,
  p_cod_campo text,
  p_campo text,
  p_data_ocorrencia date,
  p_id_area bigint,
  p_area text,
  p_desc_rnc text,
  p_responsavel text,
  p_tags bigint[] default '{}'
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_area text;
  v_campo text;
  v_tags_text text[];
begin
  if not public.rnc_usuario_admin(p_usuario_id) then
    raise exception 'Acesso permitido somente para administrador.';
  end if;

  if not exists (select 1 from public.tb_r_registros r where r.id = p_rnc_id) then
    raise exception 'RNC nao encontrada.';
  end if;

  if length(trim(coalesce(p_desc_rnc, ''))) < 5 then
    raise exception 'A descricao deve ter pelo menos 5 caracteres.';
  end if;

  if p_id_area is not null then
    select a.area into v_area
    from public.tb_r_areas a
    where a.id = p_id_area
      and a.status = 'ativo';

    if v_area is null then
      raise exception 'Area invalida ou inativa.';
    end if;
  else
    v_area := nullif(trim(p_area), '');
  end if;

  if nullif(trim(coalesce(p_cod_campo, '')), '') is not null then
    select c.descricao::text into v_campo
    from public.tb_q_campos c
    where c.cod_campo::text = trim(p_cod_campo)
    limit 1;

    if v_campo is null then
      -- O admin pode manter um campo historico que nao esteja mais na tabela de campos.
      v_campo := nullif(trim(p_campo), '');
    end if;
  else
    v_campo := nullif(trim(p_campo), '');
  end if;

  if exists (
    select 1
    from unnest(coalesce(p_tags, array[]::bigint[])) as tag_id
    where not exists (
      select 1
      from public.tb_r_tag t
      where t.id = tag_id
        and t.status = 'ativo'
    )
  ) then
    raise exception 'Uma ou mais tags informadas sao invalidas ou inativas.';
  end if;

  select coalesce(array_agg(tag_id::text order by tag_id), array[]::text[])
  into v_tags_text
  from unnest(coalesce(p_tags, array[]::bigint[])) as tag_id;

  update public.tb_r_registros
  set
    cod_campo = nullif(trim(p_cod_campo), ''),
    campo = v_campo,
    data_ocorrencia = p_data_ocorrencia,
    id_area = p_id_area,
    area = v_area,
    desc_rnc = trim(p_desc_rnc),
    responsavel = nullif(trim(p_responsavel), ''),
    tags = v_tags_text
  where id = p_rnc_id;

  return found;
end;
$$;


-- =====================================================================================
-- 4. ATUALIZAR PLANO DE ACAO
--
-- Mantem a conclusao existente. Se o prazo for alterado em um plano concluido,
-- o trigger recalcula CONCLUIDO ou CONCLUIDO_ATRASO pela data de conclusao.
-- =====================================================================================

create or replace function public.rnc_admin_atualizar_plano(
  p_usuario_id bigint,
  p_plano_id bigint,
  p_desc_causa text,
  p_desc_acao text,
  p_dt_prazo date,
  p_responsavel text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
begin
  if not public.rnc_usuario_admin(p_usuario_id) then
    raise exception 'Acesso permitido somente para administrador.';
  end if;

  if length(trim(coalesce(p_desc_causa, ''))) < 5 then
    raise exception 'A causa deve ter pelo menos 5 caracteres.';
  end if;

  if length(trim(coalesce(p_desc_acao, ''))) < 5 then
    raise exception 'A acao deve ter pelo menos 5 caracteres.';
  end if;

  if length(trim(coalesce(p_responsavel, ''))) < 2 then
    raise exception 'O responsavel deve ter pelo menos 2 caracteres.';
  end if;

  if p_dt_prazo is null then
    raise exception 'O prazo deve ser informado.';
  end if;

  update public.tb_r_plano_acao
  set
    desc_causa = trim(p_desc_causa),
    desc_acao = trim(p_desc_acao),
    dt_prazo = p_dt_prazo,
    responsavel = trim(p_responsavel)
  where id = p_plano_id
  returning status into v_status;

  if not found then
    raise exception 'Plano de acao nao encontrado.';
  end if;

  return v_status;
end;
$$;


-- =====================================================================================
-- 5. ATUALIZAR DADOS DA CONCLUSAO
--
-- Somente para plano ja concluido. Permite corrigir detalhamento e data/hora.
-- O trigger recalcula o status final conforme o prazo.
-- =====================================================================================

create or replace function public.rnc_admin_atualizar_conclusao(
  p_usuario_id bigint,
  p_plano_id bigint,
  p_desc_conclusao text,
  p_dt_conclusao timestamp without time zone
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_dt_conclusao timestamptz;
begin
  if not public.rnc_usuario_admin(p_usuario_id) then
    raise exception 'Acesso permitido somente para administrador.';
  end if;

  if length(trim(coalesce(p_desc_conclusao, ''))) < 5 then
    raise exception 'O detalhamento da conclusao deve ter pelo menos 5 caracteres.';
  end if;

  if p_dt_conclusao is null then
    raise exception 'A data e a hora da conclusao devem ser informadas.';
  end if;

  if p_dt_conclusao > (now() at time zone 'America/Sao_Paulo') then
    raise exception 'A data e a hora da conclusao nao podem estar no futuro.';
  end if;

  v_dt_conclusao := p_dt_conclusao at time zone 'America/Sao_Paulo';

  update public.tb_r_plano_acao
  set
    desc_conclusao = trim(p_desc_conclusao),
    dt_conclusao = v_dt_conclusao,
    id_user_conclusao = p_usuario_id,
    status = 'CONCLUIDO'
  where id = p_plano_id
    and dt_conclusao is not null
  returning status into v_status;

  if not found then
    raise exception 'Plano concluido nao encontrado.';
  end if;

  return v_status;
end;
$$;


-- =====================================================================================
-- 6. RESETAR CONCLUSAO
--
-- Remove detalhamento, evidencias, usuario e data da conclusao.
-- O plano volta automaticamente para ANDAMENTO ou ATRASADO pelo trigger.
-- Retorna as imagens que o React deve remover do Storage.
-- =====================================================================================

create or replace function public.rnc_admin_resetar_conclusao(
  p_usuario_id bigint,
  p_plano_id bigint
)
returns table (
  status_final text,
  imagens_remover text[]
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_imagens text[];
  v_status text;
begin
  if not public.rnc_usuario_admin(p_usuario_id) then
    raise exception 'Acesso permitido somente para administrador.';
  end if;

  select coalesce(p.imagens_conclusao, array[]::text[])
  into v_imagens
  from public.tb_r_plano_acao p
  where p.id = p_plano_id
  for update;

  if not found then
    raise exception 'Plano de acao nao encontrado.';
  end if;

  update public.tb_r_plano_acao
  set
    desc_conclusao = null,
    imagens_conclusao = array[]::text[],
    id_user_conclusao = null,
    dt_conclusao = null,
    status = 'ANDAMENTO'
  where id = p_plano_id
  returning status into v_status;

  return query select v_status, v_imagens;
end;
$$;


-- =====================================================================================
-- 7. LIMPAR IMAGENS DA OCORRENCIA
-- =====================================================================================

create or replace function public.rnc_admin_limpar_imagens_rnc(
  p_usuario_id bigint,
  p_rnc_id bigint
)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_imagens text[];
begin
  if not public.rnc_usuario_admin(p_usuario_id) then
    raise exception 'Acesso permitido somente para administrador.';
  end if;

  update public.tb_r_registros
  set imagens = array[]::text[]
  where id = p_rnc_id
  returning coalesce(imagens, array[]::text[]) into v_imagens;

  -- A instrucao acima retorna o novo valor vazio. Recuperamos antes por bloqueio explicito.
  -- Esta funcao e redefinida abaixo com a ordem correta para garantir os caminhos antigos.
  return v_imagens;
end;
$$;

create or replace function public.rnc_admin_limpar_imagens_rnc(
  p_usuario_id bigint,
  p_rnc_id bigint
)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_imagens text[];
begin
  if not public.rnc_usuario_admin(p_usuario_id) then
    raise exception 'Acesso permitido somente para administrador.';
  end if;

  select coalesce(r.imagens, array[]::text[])
  into v_imagens
  from public.tb_r_registros r
  where r.id = p_rnc_id
  for update;

  if not found then
    raise exception 'RNC nao encontrada.';
  end if;

  update public.tb_r_registros
  set imagens = array[]::text[]
  where id = p_rnc_id;

  return v_imagens;
end;
$$;


-- =====================================================================================
-- 8. LIMPAR EVIDENCIAS DA CONCLUSAO
-- =====================================================================================

create or replace function public.rnc_admin_limpar_imagens_conclusao(
  p_usuario_id bigint,
  p_plano_id bigint
)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_imagens text[];
begin
  if not public.rnc_usuario_admin(p_usuario_id) then
    raise exception 'Acesso permitido somente para administrador.';
  end if;

  select coalesce(p.imagens_conclusao, array[]::text[])
  into v_imagens
  from public.tb_r_plano_acao p
  where p.id = p_plano_id
  for update;

  if not found then
    raise exception 'Plano de acao nao encontrado.';
  end if;

  update public.tb_r_plano_acao
  set imagens_conclusao = array[]::text[]
  where id = p_plano_id;

  return v_imagens;
end;
$$;


-- =====================================================================================
-- 9. EXCLUIR PLANO DE ACAO
--
-- A RNC volta a PENDENTE pela ausencia do plano.
-- Retorna evidencias da conclusao para remocao do Storage.
-- =====================================================================================

create or replace function public.rnc_admin_excluir_plano(
  p_usuario_id bigint,
  p_plano_id bigint
)
returns table (
  rnc_id bigint,
  imagens_remover text[]
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rnc_id bigint;
  v_imagens text[];
begin
  if not public.rnc_usuario_admin(p_usuario_id) then
    raise exception 'Acesso permitido somente para administrador.';
  end if;

  select
    p.id_rnc,
    coalesce(p.imagens_conclusao, array[]::text[])
  into
    v_rnc_id,
    v_imagens
  from public.tb_r_plano_acao p
  where p.id = p_plano_id
  for update;

  if not found then
    raise exception 'Plano de acao nao encontrado.';
  end if;

  delete from public.tb_r_plano_acao
  where id = p_plano_id;

  return query select v_rnc_id, v_imagens;
end;
$$;


-- =====================================================================================
-- 10. EXCLUIR RNC COMPLETA
--
-- O plano e removido por ON DELETE CASCADE.
-- Retorna imagens da ocorrencia e da conclusao para remocao do Storage.
-- =====================================================================================

create or replace function public.rnc_admin_excluir_rnc(
  p_usuario_id bigint,
  p_rnc_id bigint
)
returns table (
  imagens_rnc_remover text[],
  imagens_conclusao_remover text[]
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_imagens_rnc text[];
  v_imagens_conclusao text[];
begin
  if not public.rnc_usuario_admin(p_usuario_id) then
    raise exception 'Acesso permitido somente para administrador.';
  end if;

  select coalesce(r.imagens, array[]::text[])
  into v_imagens_rnc
  from public.tb_r_registros r
  where r.id = p_rnc_id
  for update;

  if not found then
    raise exception 'RNC nao encontrada.';
  end if;

  select coalesce(p.imagens_conclusao, array[]::text[])
  into v_imagens_conclusao
  from public.tb_r_plano_acao p
  where p.id_rnc = p_rnc_id
  limit 1;

  v_imagens_conclusao := coalesce(v_imagens_conclusao, array[]::text[]);

  delete from public.tb_r_registros
  where id = p_rnc_id;

  return query select v_imagens_rnc, v_imagens_conclusao;
end;
$$;


-- =====================================================================================
-- 11. PERMISSOES DAS RPCS ADMINISTRATIVAS
-- =====================================================================================

revoke all on function public.rnc_admin_listar_mapa(bigint) from public;
revoke all on function public.rnc_admin_atualizar_rnc(bigint, bigint, text, text, date, bigint, text, text, text, bigint[]) from public;
revoke all on function public.rnc_admin_atualizar_plano(bigint, bigint, text, text, date, text) from public;
revoke all on function public.rnc_admin_atualizar_conclusao(bigint, bigint, text, timestamp without time zone) from public;
revoke all on function public.rnc_admin_resetar_conclusao(bigint, bigint) from public;
revoke all on function public.rnc_admin_limpar_imagens_rnc(bigint, bigint) from public;
revoke all on function public.rnc_admin_limpar_imagens_conclusao(bigint, bigint) from public;
revoke all on function public.rnc_admin_excluir_plano(bigint, bigint) from public;
revoke all on function public.rnc_admin_excluir_rnc(bigint, bigint) from public;

grant execute on function public.rnc_admin_listar_mapa(bigint) to anon, authenticated;
grant execute on function public.rnc_admin_atualizar_rnc(bigint, bigint, text, text, date, bigint, text, text, text, bigint[]) to anon, authenticated;
grant execute on function public.rnc_admin_atualizar_plano(bigint, bigint, text, text, date, text) to anon, authenticated;
grant execute on function public.rnc_admin_atualizar_conclusao(bigint, bigint, text, timestamp without time zone) to anon, authenticated;
grant execute on function public.rnc_admin_resetar_conclusao(bigint, bigint) to anon, authenticated;
grant execute on function public.rnc_admin_limpar_imagens_rnc(bigint, bigint) to anon, authenticated;
grant execute on function public.rnc_admin_limpar_imagens_conclusao(bigint, bigint) to anon, authenticated;
grant execute on function public.rnc_admin_excluir_plano(bigint, bigint) to anon, authenticated;
grant execute on function public.rnc_admin_excluir_rnc(bigint, bigint) to anon, authenticated;


-- =====================================================================================
-- 12. STORAGE | ADMIN TAMBEM PRECISA REMOVER ARQUIVOS
--
-- Como o login do sistema e proprio e chega ao Storage como anon, a policy abaixo
-- permite DELETE somente dentro dos diretorios conhecidos do RNC.
-- A autorizacao administrativa continua sendo validada nas RPCs do banco.
-- =====================================================================================

drop policy if exists "RNC exclusao de imagens" on storage.objects;

create policy "RNC exclusao de imagens"
on storage.objects
for delete
to anon, authenticated
using (
  bucket_id = 'rnc-imagens'
  and (
    name like 'rnc/%'
    or name like 'rnc-conclusao/%'
  )
);


-- =====================================================================================
-- 13. TESTES DE CONFERENCIA
-- =====================================================================================

-- Mapa completo para o admin 1:
-- select * from public.rnc_admin_listar_mapa(1);

-- Resetar conclusao do plano 3:
-- select * from public.rnc_admin_resetar_conclusao(1, 3);

-- Limpar imagens da RNC 2:
-- select public.rnc_admin_limpar_imagens_rnc(1, 2);

-- Limpar imagens da conclusao do plano 3:
-- select public.rnc_admin_limpar_imagens_conclusao(1, 3);

-- Excluir plano 3:
-- select * from public.rnc_admin_excluir_plano(1, 3);

-- Excluir RNC 2:
-- select * from public.rnc_admin_excluir_rnc(1, 2);
