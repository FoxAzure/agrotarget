import React from 'react';

const RNCHomeModal = ({
  selected,
  user,
  isAdmin,
  canCreateRNC,
  deletingPlan,
  onClose,
  onReport,
  onRespond,
  onObservation,
  onConclude,
  onDeletePlan,
  onEdit,
  onZoomImage,
  imageUrl,
  formatDate,
  renderStatus,
  renderTags,
  normalizeTags,
  getDeadlineInfo,
}) => {
  if (!selected) return null;

  const hasPlan = Boolean(selected.plano);
  const isConcluded = Boolean(selected.plano?.dt_conclusao);
  const tags = normalizeTags(selected);

  return (
    <div
      className="rnc-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !deletingPlan) onClose();
      }}
    >
      <section
        className="rnc-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Detalhes da RNC ${selected.id}`}
      >
        <div className="rnc-modal__head">
          <div className="rnc-modal__head-number">
            <strong>#{selected.id}</strong>
          </div>

          <div className="rnc-modal__head-title">
            <span>Detalhes da ocorrência</span>
            <h2>{selected.campo || 'Não conformidade'}</h2>
          </div>

          <div className="rnc-modal__head-actions">
            <button type="button" className="rnc-modal__report" onClick={onReport}>
              Relatório
            </button>
            <button
              type="button"
              className="rnc-modal__close"
              onClick={onClose}
              disabled={deletingPlan}
              aria-label="Fechar"
            >
              ×
            </button>
          </div>
        </div>

        <div className="rnc-modal__body">
          <div className="rnc-modal__status-line">
            {renderStatus(selected.status_rnc)}
            <span>Ocorrência em {formatDate(selected.data_ocorrencia)}</span>
          </div>

          {tags.length > 0 && (
            <section className="rnc-modal__tags-section">
              <b>Tags da ocorrência</b>
              {renderTags(selected)}
            </section>
          )}

          <div className="rnc-modal__info">
            <span>
              <b>Área</b>
              {selected.area || 'Não informada'}
            </span>
            <span>
              <b>Data da ocorrência</b>
              {formatDate(selected.data_ocorrencia)}
            </span>
            <span>
              <b>Responsável RNC</b>
              <em>{selected.responsavel || 'Não informado'}</em>
            </span>
            <span>
              <b>Registrado por</b>
              <em>{selected.usuario_criacao || 'Não informado'}</em>
            </span>
          </div>

          <div className="rnc-modal__description">
            <b>Descrição</b>
            <p>{selected.desc_rnc}</p>
          </div>

          <div className="rnc-modal__photos">
            <div className="rnc-modal__section-title">
              <b>Imagens da ocorrência</b>
              <span>{selected.imagens?.length || 0}/3</span>
            </div>

            {selected.imagens?.length ? (
              <div className="rnc-modal__photo-grid">
                {selected.imagens.map((path, index) => {
                  const url = imageUrl(path);
                  return (
                    <button
                      type="button"
                      key={path}
                      onClick={() => onZoomImage(url)}
                      aria-label={`Ampliar imagem ${index + 1}`}
                    >
                      <img
                        src={url}
                        alt={`RNC ${selected.id}, imagem ${index + 1}`}
                        loading="lazy"
                      />
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="rnc-modal__no-photo">Nenhuma imagem anexada.</div>
            )}
          </div>

          <section className={`rnc-modal__plan ${hasPlan ? 'has-plan' : 'no-plan'}`}>
            <div className="rnc-modal__plan-head">
              <div>
                <span>Tratativa da ocorrência</span>
                <h3>Plano de ação</h3>
              </div>
              {renderStatus(selected.status_rnc)}
            </div>

            {hasPlan ? (
              <>
                <div className="rnc-modal__plan-main">
                  <article>
                    <small>Causa identificada</small>
                    <p>{selected.plano.desc_causa}</p>
                  </article>
                  <article>
                    <small>Ação definida</small>
                    <p>{selected.plano.desc_acao}</p>
                  </article>
                </div>

                <div className="rnc-modal__plan-summary">
                  <div>
                    <small>Responsável pela ação</small>
                    <strong>{selected.plano.responsavel || 'Não informado'}</strong>
                  </div>
                  <div>
                    <small>Prazo</small>
                    <strong>{formatDate(selected.plano.dt_prazo)}</strong>
                  </div>
                  <div className={`rnc-modal__deadline is-${getDeadlineInfo(selected.plano).tone}`}>
                    <small>Situação do prazo</small>
                    <strong>{getDeadlineInfo(selected.plano).text}</strong>
                  </div>
                  <div>
                    <small>Última atualização</small>
                    <strong>{formatDate(selected.plano.dt_atualizacao, true)}</strong>
                  </div>
                </div>
              </>
            ) : (
              <div className="rnc-modal__plan-empty">
                <strong>Plano de ação pendente</strong>
                <p>
                  Esta RNC ainda não possui causa, ação corretiva, responsável e prazo definidos.
                </p>
              </div>
            )}
          </section>
        </div>

        <div className="rnc-modal__actions">
          {user && !hasPlan && (
            <button type="button" className="is-plan" onClick={onRespond}>
              Responder
            </button>
          )}

          {user && hasPlan && (
            <>
              <button type="button" className="is-plan" onClick={onObservation} display="nome">
                Observações
              </button>
              {!isConcluded && (
                <button type="button" className="is-primary" onClick={onConclude}>
                  Concluir RNC
                </button>
              )}
            </>
          )}

          {isAdmin && hasPlan && (
            <button
              type="button"
              className="is-danger"
              onClick={onDeletePlan}
              disabled={deletingPlan}
            >
              {deletingPlan ? 'Excluindo...' : 'Excluir plano'}
            </button>
          )}

          {canCreateRNC && (
            <button type="button" onClick={onEdit} disabled={deletingPlan}>
              Editar RNC
            </button>
          )}

          <button type="button" onClick={onClose} disabled={deletingPlan}>
            Fechar
          </button>
        </div>
      </section>
    </div>
  );
};

export default RNCHomeModal;
