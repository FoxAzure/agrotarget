-- ============================================================================
-- CUC | Permitir sequência dinâmica de avaliações por campo e ano
-- A numeração reinicia em 1 a cada ano e pode continuar 1, 2, 3, 4...
-- ============================================================================

ALTER TABLE public.ztb_cuc_solicitacoes
  DROP CONSTRAINT IF EXISTS chk_cuc_solicitacao_avaliacao;

ALTER TABLE public.ztb_cuc_solicitacoes
  ADD CONSTRAINT chk_cuc_solicitacao_avaliacao
  CHECK (numero_avaliacao >= 1);

-- A constraint UNIQUE (codigo, ano, numero_avaliacao) permanece inalterada.
