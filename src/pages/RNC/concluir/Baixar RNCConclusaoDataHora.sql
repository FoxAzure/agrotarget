  -- =====================================================================================
  -- RNC | AJUSTE DA CONCLUSAO PARA DATA E HORA INFORMADAS PELO USUARIO
  -- Execute este arquivo completo no SQL Editor do Supabase.
  -- =====================================================================================

  -- O gatilho passa a respeitar dt_conclusao enviada pela RPC.
  -- Se nenhuma data for enviada, mantem now() como protecao.
  create or replace function public.rnc_controlar_plano_acao()
  returns trigger
  language plpgsql
  set search_path = public
  as $$
  declare
      v_data_brasilia date;
  begin
      v_data_brasilia := (now() at time zone 'America/Sao_Paulo')::date;
      new.dt_atualizacao := now();

      if tg_op = 'INSERT' then
          new.dt_conclusao := null;

          if new.dt_prazo < v_data_brasilia then
              new.status := 'ATRASADO';
          else
              new.status := 'ANDAMENTO';
          end if;

          return new;
      end if;

      if new.status in ('CONCLUIDO', 'CONCLUIDO_ATRASO')
        and old.status not in ('CONCLUIDO', 'CONCLUIDO_ATRASO') then

          new.dt_conclusao := coalesce(new.dt_conclusao, now());

          if (new.dt_conclusao at time zone 'America/Sao_Paulo')::date > new.dt_prazo then
              new.status := 'CONCLUIDO_ATRASO';
          else
              new.status := 'CONCLUIDO';
          end if;

          return new;
      end if;

      if new.dt_conclusao is not null then
          if (new.dt_conclusao at time zone 'America/Sao_Paulo')::date > new.dt_prazo then
              new.status := 'CONCLUIDO_ATRASO';
          else
              new.status := 'CONCLUIDO';
          end if;

          return new;
      end if;

      if new.dt_prazo < v_data_brasilia then
          new.status := 'ATRASADO';
      else
          new.status := 'ANDAMENTO';
      end if;

      return new;
  end;
  $$;

  -- Remove a assinatura anterior da RPC.
  drop function if exists public.rnc_concluir_plano_acao(bigint, bigint, text, text[]);

  -- p_dt_conclusao e timestamp sem fuso porque datetime-local nao possui timezone.
  -- A RPC interpreta o valor explicitamente como horario de America/Sao_Paulo.
  create or replace function public.rnc_concluir_plano_acao(
    p_usuario_id bigint,
    p_plano_id bigint,
    p_desc_conclusao text,
    p_dt_conclusao timestamp without time zone,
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
    v_dt_conclusao_atual timestamptz;
    v_dt_conclusao_informada timestamptz;
    v_agora_brasilia timestamp without time zone;
    v_imagens text[];
  begin
    if not public.rnc_usuario_ativo(p_usuario_id) then
      raise exception 'Usuario inativo ou nao autorizado.';
    end if;

    if length(trim(coalesce(p_desc_conclusao, ''))) < 5 then
      raise exception 'O detalhamento da conclusao deve ter pelo menos 5 caracteres.';
    end if;

    if p_dt_conclusao is null then
      raise exception 'A data e a hora da conclusao devem ser informadas.';
    end if;

    v_agora_brasilia := now() at time zone 'America/Sao_Paulo';

    if p_dt_conclusao > v_agora_brasilia then
      raise exception 'A data e a hora da conclusao nao podem estar no futuro.';
    end if;

    -- Converte o horario local informado para timestamptz de forma explicita.
    v_dt_conclusao_informada := p_dt_conclusao at time zone 'America/Sao_Paulo';
    v_imagens := coalesce(p_imagens_conclusao, array[]::text[]);

    if coalesce(array_length(v_imagens, 1), 0) > 3 then
      raise exception 'A conclusao pode possuir no maximo 3 imagens.';
    end if;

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

    select p.id_rnc, p.status, p.dt_conclusao
    into v_id_rnc, v_status, v_dt_conclusao_atual
    from public.tb_r_plano_acao p
    where p.id = p_plano_id
    for update;

    if not found then
      raise exception 'Plano de acao nao encontrado.';
    end if;

    if v_status in ('CONCLUIDO', 'CONCLUIDO_ATRASO')
      or v_dt_conclusao_atual is not null then
      raise exception 'Este plano de acao ja foi concluido.';
    end if;

    update public.tb_r_plano_acao
    set
      desc_conclusao = trim(p_desc_conclusao),
      imagens_conclusao = v_imagens,
      id_user_conclusao = p_usuario_id,
      dt_conclusao = v_dt_conclusao_informada,
      status = 'CONCLUIDO'
    where id = p_plano_id;

    return query
    select p.id, p.id_rnc, p.status, p.dt_conclusao
    from public.tb_r_plano_acao p
    where p.id = p_plano_id;
  end;
  $$;

  revoke all
  on function public.rnc_concluir_plano_acao(bigint, bigint, text, timestamp without time zone, text[])
  from public;

  grant execute
  on function public.rnc_concluir_plano_acao(bigint, bigint, text, timestamp without time zone, text[])
  to anon, authenticated;

  -- Teste sem imagens:
  -- select * from public.rnc_concluir_plano_acao(
  --   1,
  --   3,
  --   'Tratativa concluida e validada pela equipe responsavel.',
  --   '2026-11-29 16:30'::timestamp,
  --   array[]::text[]
  -- );
