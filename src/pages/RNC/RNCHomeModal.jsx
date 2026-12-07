import React, { useMemo } from 'react';

const STATUS_LABELS = {
  ANDAMENTO: 'EM ANDAMENTO',
  ATRASADO: 'ATRASADO',
  CONCLUIDO: 'CONCLUÍDO',
  CONCLUIDO_ATRASO: 'CONCLUÍDO COM ATRASO',
};

const CLOSED_STATUS = new Set(['CONCLUIDO', 'CONCLUIDO_ATRASO']);

const isActionClosed = (action) =>
  CLOSED_STATUS.has(String(action?.status || '').toUpperCase()) || Boolean(action?.dt_conclusao);

const RNCHomeModal = ({
  selected,
  user,
  isAdmin,
  canCreateRNC,
  deletingPlan,
  modalLoading,
  modalError,
  onClose,
  onReport,
  onRespond,
  onConcludeActions,
  onDeletePlan,
  onEdit,
  onZoomImage,
  imageUrl,
  formatDate,
  renderStatus,
  renderTags,
  normalizeTags,
}) => {
  const plan = selected?.plano || null;
  const actions = useMemo(() => (Array.isArray(plan?.acoes) ? plan.acoes : []), [plan?.acoes]);

  const progress = useMemo(() => {
    const total = actions.length;
    const completed = actions.filter(isActionClosed).length;
    const percent = total ? Math.round((completed / total) * 100) : 0;

    return {
      total,
      completed,
      percent,
      tone: percent === 100 ? 'green' : percent >= 90 ? 'yellow' : 'red',
    };
  }, [actions]);

  if (!selected) return null;

  const hasPlan = Boolean(plan);
  const normalizedPlanStatus = String(plan?.status || '').toUpperCase();
  const isPlanCompleted =
    Boolean(plan?.dt_conclusao) ||
    CLOSED_STATUS.has(normalizedPlanStatus) ||
    (progress.total > 0 && progress.completed === progress.total);
  const hasOpenActions = progress.total > 0 && progress.completed < progress.total;
  const tags = normalizeTags(selected);

  const parseDate = (value) => {
    if (!value) return null;
    const date = new Date(String(value).length === 10 ? `${value}T12:00:00` : value);
    return Number.isNaN(date.getTime()) ? null : date;
  };

  const deadline = (action) => {
    const date = parseDate(action.quando);
    if (!date) return { text: 'SEM PRAZO', tone: 'neutral' };

    const reference = isActionClosed(action)
      ? parseDate(action.dt_conclusao) || new Date()
      : new Date();

    date.setHours(12, 0, 0, 0);
    reference.setHours(12, 0, 0, 0);

    const days = Math.round((date - reference) / 86400000);

    if (String(action.status || '').toUpperCase() === 'CONCLUIDO_ATRASO') {
      return { text: `${Math.max(1, Math.abs(days))} DIA(S) DE ATRASO`, tone: 'red' };
    }

    if (String(action.status || '').toUpperCase() === 'CONCLUIDO') {
      return { text: 'CONCLUÍDA NO PRAZO', tone: 'green' };
    }

    if (days < 0 || String(action.status || '').toUpperCase() === 'ATRASADO') {
      return { text: `${Math.max(1, Math.abs(days))} DIA(S) EM ATRASO`, tone: 'red' };
    }

    if (days === 0) return { text: 'VENCE HOJE', tone: 'yellow' };

    return {
      text: `${days} DIA(S) RESTANTE(S)`,
      tone: days <= 3 ? 'yellow' : 'blue',
    };
  };

  const actionStatus = (status) => (
    <span className={`rnc-modal__action-status is-${String(status || 'ANDAMENTO').toLowerCase()}`}>
      {STATUS_LABELS[String(status || '').toUpperCase()] || status || 'EM ANDAMENTO'}
    </span>
  );

  return (
    <div
      className="rnc-modal-backdrop"
      onMouseDown={(event) => event.target === event.currentTarget && !deletingPlan && onClose()}
    >
      <section className="rnc-modal" role="dialog" aria-modal="true" aria-labelledby="rnc-modal-title">
        <div className="rnc-modal__head">
          <div className="rnc-modal__head-number">
            <strong>#{selected.id}</strong>
          </div>

          <div className="rnc-modal__head-title">
            <span>DETALHES DA OCORRÊNCIA</span>
            <h2 id="rnc-modal-title">{String(selected.campo || 'NÃO CONFORMIDADE').toUpperCase()}</h2>
          </div>

          <div className="rnc-modal__head-actions">
            <button type="button" className="rnc-modal__report" onClick={onReport}>
              RELATÓRIO
            </button>
            <button type="button" className="rnc-modal__close" onClick={onClose} aria-label="Fechar detalhes">
              ×
            </button>
          </div>
        </div>

        <div className="rnc-modal__body">
          <div className="rnc-modal__status-line">
            {renderStatus(selected.status_rnc)}
            <span>OCORRÊNCIA EM {formatDate(selected.data_ocorrencia)}</span>
          </div>

          {tags.length > 0 && (
            <section className="rnc-modal__tags-section">
              <b>TAGS DA OCORRÊNCIA</b>
              {renderTags(selected)}
            </section>
          )}

          <div className="rnc-modal__info">
            <span>
              <b>ÁREA</b>
              {String(selected.area || 'NÃO INFORMADA').toUpperCase()}
            </span>
            <span>
              <b>DATA DA OCORRÊNCIA</b>
              {formatDate(selected.data_ocorrencia)}
            </span>
            <span>
              <b>RESPONSÁVEL RNC</b>
              {String(selected.responsavel || 'NÃO INFORMADO').toUpperCase()}
            </span>
            <span>
              <b>REGISTRADO POR</b>
              {String(selected.usuario_criacao || 'NÃO INFORMADO').toUpperCase()}
            </span>
          </div>

          <div className="rnc-modal__description">
            <b>DESCRIÇÃO</b>
            <p>{String(selected.desc_rnc || '').toUpperCase()}</p>
          </div>

          <div className="rnc-modal__photos">
            <div className="rnc-modal__section-title">
              <b>IMAGENS DA OCORRÊNCIA</b>
              <span>{selected.imagens?.length || 0}/3</span>
            </div>

            {selected.imagens?.length ? (
              <div className={`rnc-modal__photo-grid has-${Math.min(selected.imagens.length, 3)}`}>
                {selected.imagens.map((path, index) => {
                  const url = imageUrl(path);

                  return (
                    <button
                      type="button"
                      key={path}
                      onClick={() => onZoomImage(url)}
                      aria-label={`Ampliar imagem ${index + 1} da RNC ${selected.id}`}
                    >
                      <img src={url} alt={`RNC ${selected.id}, imagem ${index + 1}`} />
                      <span>VER IMAGEM</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="rnc-modal__no-photo">NENHUMA IMAGEM ANEXADA.</div>
            )}
          </div>

          <section className={`rnc-modal__plan ${hasPlan ? 'has-plan' : 'no-plan'}`}>
            <div className="rnc-modal__plan-head">
              <div>
                <span>TRATATIVA DA OCORRÊNCIA</span>
                <h3>PLANO DE AÇÃO</h3>
              </div>
              {hasPlan && actionStatus(plan.status)}
            </div>

            {modalLoading ? (
              <div className="rnc-modal__plan-empty">
                <strong>CARREGANDO AÇÕES</strong>
              </div>
            ) : modalError ? (
              <div className="rnc-modal__plan-empty is-error">
                <strong>NÃO FOI POSSÍVEL CARREGAR AS AÇÕES</strong>
                <p>{modalError}</p>
              </div>
            ) : hasPlan ? (
              <>
                <div className="rnc-modal__plan-progress">
                  <div className="rnc-modal__progress-copy">
                    <div>
                      <small>PROGRESSO GERAL</small>
                      <strong className={`is-${progress.tone}`}>{progress.percent}%</strong>
                    </div>
                    <span>{progress.completed} DE {progress.total} AÇÕES CONCLUÍDAS</span>
                  </div>
                  <div className="rnc-modal__progress-track" aria-label={`${progress.percent}% concluído`}>
                    <span className={`is-${progress.tone}`} style={{ width: `${progress.percent}%` }} />
                  </div>
                </div>

                <article className="rnc-modal__root-cause">
                  <small>CAUSA RAIZ</small>
                  <p>{String(plan.causa_raiz || plan.desc_causa || 'NÃO INFORMADA').toUpperCase()}</p>
                </article>

                <div className="rnc-modal__actions-title">
                  <h4>AÇÕES DO PLANO</h4>
                  <strong>{progress.total}</strong>
                </div>

                <div className="rnc-modal__action-list">
                  {actions.map((action, index) => {
                    const due = deadline(action);

                    return (
                      <details className="rnc-modal__action-card" key={action.id || index}>
                        <summary className="rnc-modal__action-summary">
                          <span className="rnc-modal__action-index">{String(index + 1).padStart(2, '0')}</span>
                          <span className="rnc-modal__action-heading">
                            <small>AÇÃO / TAREFA</small>
                            <strong>{String(action.oque || 'AÇÃO NÃO INFORMADA').toUpperCase()}</strong>
                          </span>
                          <span className={`rnc-modal__action-deadline is-${due.tone}`}>
                            <small>PRAZO</small>
                            <strong>{due.text}</strong>
                          </span>
                          <span className="rnc-modal__action-chevron" aria-hidden="true" />
                        </summary>

                        <div className="rnc-modal__action-expanded">
                          <div className="rnc-modal__action-data">
                            <div>
                              <small>RESPONSÁVEL</small>
                              <strong>{String(action.quem || 'NÃO INFORMADO').toUpperCase()}</strong>
                            </div>
                            <div>
                              <small>DATA DO PRAZO</small>
                              <strong>{formatDate(action.quando)}</strong>
                            </div>
                            <div>
                              <small>STATUS DA AÇÃO</small>
                              {actionStatus(action.status)}
                            </div>
                            <div>
                              <small>LOCAL</small>
                              <strong>{String(action.onde || 'NÃO INFORMADO').toUpperCase()}</strong>
                            </div>
                          </div>

                          <div className="rnc-modal__action-description">
                            <article>
                              <small>POR QUE</small>
                              <p>{String(action.porque || 'NÃO INFORMADO').toUpperCase()}</p>
                            </article>
                            <article>
                              <small>COMO</small>
                              <p>{String(action.como || 'NÃO INFORMADO').toUpperCase()}</p>
                            </article>
                            {action.quanto && (
                              <article>
                                <small>QUANTO</small>
                                <p>{String(action.quanto).toUpperCase()}</p>
                              </article>
                            )}
                          </div>
                        </div>
                      </details>
                    );
                  })}
                </div>

                <div className="rnc-modal__plan-meta">
                  <div>
                    <small>CRIADO EM</small>
                    <strong>{formatDate(plan.dt_criacao, true)}</strong>
                  </div>
                  <div>
                    <small>ÚLTIMA ATUALIZAÇÃO</small>
                    <strong>{formatDate(plan.dt_atualizacao, true)}</strong>
                  </div>
                  <div>
                    <small>CONCLUSÃO DO PLANO</small>
                    <strong>{plan.dt_conclusao ? formatDate(plan.dt_conclusao, true) : 'EM ABERTO'}</strong>
                  </div>
                </div>
              </>
            ) : (
              <div className="rnc-modal__plan-empty">
                <strong>PLANO DE AÇÃO PENDENTE</strong>
              </div>
            )}
          </section>
        </div>

        <div className="rnc-modal__actions">
          {user && !hasPlan && (
            <button type="button" className="is-plan" onClick={onRespond}>
              RESPONDER
            </button>
          )}

          {user && hasPlan && !modalLoading && !modalError && !isPlanCompleted && hasOpenActions && (
            <button type="button" className="is-plan" onClick={onConcludeActions}>
              CONCLUIR AÇÕES
            </button>
          )}

          {hasPlan && isPlanCompleted && !modalLoading && !modalError && (
            <span className="rnc-modal__actions-note" role="status">
              <span aria-hidden="true">✓</span>
              TODAS AS AÇÕES FORAM CONCLUÍDAS
            </span>
          )}

          {isAdmin && hasPlan && (
            <button type="button" className="is-danger" onClick={onDeletePlan} disabled={deletingPlan}>
              {deletingPlan ? 'EXCLUINDO...' : 'EXCLUIR PLANO'}
            </button>
          )}

          {canCreateRNC && (
            <button type="button" onClick={onEdit}>
              EDITAR RNC
            </button>
          )}

          <button type="button" onClick={onClose}>
            FECHAR
          </button>
        </div>
      </section>
    </div>
  );
};

export default RNCHomeModal;
