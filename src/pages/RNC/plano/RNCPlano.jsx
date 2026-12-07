import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../../../lib/supabaseClient';
import { useRNCAuth } from '../../../lib/RNCAuthContext';
import RNCHeader from '../../../components/RNC/RNCHeader';
import RNCSideBar from '../../../components/RNC/RNCSideBar';
import './RNCPlano.css';

const SHOW_QUANTO_FIELD = true;
const MAX_ATTACHMENTS = 3;
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const FILE_BUCKET = 'rnc-arquivos';
const ACCEPTED_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'pdf', 'xlsx', 'xls', 'csv', 'txt', 'doc', 'docx'];

const emptyAction = {
  oque: '',
  porque: '',
  onde: '',
  quando: '',
  quem: '',
  como: '',
  quanto: '',
};

const RNCPlano = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useRNCAuth();
  const rncId = Number(searchParams.get('rnc'));
  const fileInputRef = useRef(null);

  const [isSidebarOpen, setSidebarOpen] = useState(false);
  const [rnc, setRnc] = useState(null);
  const [rootCause, setRootCause] = useState('');
  const [draftAction, setDraftAction] = useState(emptyAction);
  const [actions, setActions] = useState([]);
  const [attachments, setAttachments] = useState([]);
  const [formOpen, setFormOpen] = useState(true);
  const [editingIndex, setEditingIndex] = useState(null);
  const [zoomImage, setZoomImage] = useState(null);
  const [loading, setLoading] = useState(true);
  const [blocked, setBlocked] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const today = useMemo(() => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date()), []);

  const storageKey = useMemo(
    () => (Number.isInteger(rncId) && rncId > 0 ? `rnc-plano-draft:${rncId}` : null),
    [rncId],
  );

  const imageUrl = (path) => supabase.storage.from('rnc-imagens').getPublicUrl(path).data.publicUrl;

  useEffect(() => {
    if (!user) {
      navigate('/rnc/login', { replace: true });
      return;
    }

    if (!Number.isInteger(rncId) || rncId <= 0) {
      setError('A RNC informada na rota é inválida.');
      setBlocked(true);
      setLoading(false);
      return;
    }

    const loadRNC = async () => {
      setLoading(true);
      setError('');

      const [recordsResult, planResult] = await Promise.all([
        supabase.rpc('rnc_listar_registros_publico'),
        supabase.rpc('rnc_verificar_plano_acao', {
          p_usuario_id: Number(user.id),
          p_rnc_id: rncId,
        }),
      ]);

      if (recordsResult.error) {
        setError('Não foi possível carregar os dados da RNC.');
        setBlocked(true);
        setLoading(false);
        return;
      }

      const selectedRnc = (recordsResult.data || []).find((item) => Number(item.id) === rncId);
      if (!selectedRnc) {
        setError(`A RNC #${rncId} não foi encontrada.`);
        setBlocked(true);
        setLoading(false);
        return;
      }

      if (planResult.error) {
        setError(planResult.error.message || 'Não foi possível verificar o plano da RNC.');
        setBlocked(true);
        setLoading(false);
        return;
      }

      if (planResult.data?.[0]?.possui_plano) {
        setError(`A RNC #${rncId} já possui um plano de ação cadastrado.`);
        setBlocked(true);
      }

      setRnc(selectedRnc);
      setLoading(false);
    };

    loadRNC();
  }, [navigate, rncId, user]);

  useEffect(() => {
    if (!storageKey) return;

    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
      if (!saved) return;
      setRootCause(saved.rootCause || '');
      setDraftAction({ ...emptyAction, ...(saved.draftAction || {}) });
      setActions(Array.isArray(saved.actions) ? saved.actions : []);
      setFormOpen(saved.formOpen !== false);
    } catch {
      localStorage.removeItem(storageKey);
    }
  }, [storageKey]);

  useEffect(() => {
    if (!storageKey || loading || success) return;

    const timer = window.setTimeout(() => {
      localStorage.setItem(storageKey, JSON.stringify({ rootCause, draftAction, actions, formOpen }));
    }, 350);

    return () => window.clearTimeout(timer);
  }, [storageKey, loading, success, rootCause, draftAction, actions, formOpen]);

  useEffect(() => {
    const closeOnEscape = (event) => {
      if (event.key === 'Escape' && zoomImage) setZoomImage(null);
    };

    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [zoomImage]);

  const formatDate = (value) => {
    if (!value) return 'Não informada';
    const date = new Date(String(value).length === 10 ? `${value}T12:00:00` : value);
    if (Number.isNaN(date.getTime())) return value;

    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(date);
  };

  const updateActionField = (field, value) => {
    setDraftAction((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({ ...current, [field]: '' }));
    setError('');
  };

  const validateAction = () => {
    const errors = {};
    if (draftAction.oque.trim().length < 5) errors.oque = 'Descreva a ação ou tarefa.';
    if (draftAction.porque.trim().length < 5) errors.porque = 'Informe o motivo ou objetivo.';
    if (draftAction.onde.trim().length < 2) errors.onde = 'Informe onde a ação será realizada.';
    if (!draftAction.quando) errors.quando = 'Selecione a data da ação.';
    else if (draftAction.quando < today) errors.quando = 'A data não pode ser anterior à atual.';
    if (draftAction.quem.trim().length < 2) errors.quem = 'Informe o responsável pela ação.';
    if (draftAction.como.trim().length < 5) errors.como = 'Descreva como a ação será realizada.';
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const saveAction = () => {
    if (!validateAction()) return;

    const action = {
      ...draftAction,
      id: editingIndex === null ? crypto.randomUUID() : actions[editingIndex].id,
    };

    setActions((current) => {
      if (editingIndex === null) return [...current, action];
      return current.map((item, index) => (index === editingIndex ? action : item));
    });

    setDraftAction(emptyAction);
    setEditingIndex(null);
    setFieldErrors({});
    setFormOpen(false);
  };

  const startNewAction = () => {
    setDraftAction(emptyAction);
    setEditingIndex(null);
    setFieldErrors({});
    setFormOpen(true);
  };

  const editAction = (index) => {
    setDraftAction(actions[index]);
    setEditingIndex(index);
    setFieldErrors({});
    setFormOpen(true);
    window.setTimeout(() => {
      document.getElementById('rnc-action-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 50);
  };

  const removeAction = (index) => {
    setActions((current) => current.filter((_, itemIndex) => itemIndex !== index));
    if (editingIndex === index) startNewAction();
  };

  const cancelAction = () => {
    setDraftAction(emptyAction);
    setEditingIndex(null);
    setFieldErrors({});
    setFormOpen(false);
  };

  const onFilesSelected = (event) => {
    const selected = Array.from(event.target.files || []);
    setError('');

    if (attachments.length + selected.length > MAX_ATTACHMENTS) {
      setError(`É permitido anexar no máximo ${MAX_ATTACHMENTS} arquivos.`);
      event.target.value = '';
      return;
    }

    const invalid = selected.find((file) => !ACCEPTED_EXTENSIONS.includes(file.name.split('.').pop()?.toLowerCase()));
    if (invalid) {
      setError(`O arquivo “${invalid.name}” possui um formato não permitido.`);
      event.target.value = '';
      return;
    }

    const oversized = selected.find((file) => file.size > MAX_FILE_SIZE);
    if (oversized) {
      setError(`O arquivo “${oversized.name}” excede o limite de 10 MB.`);
      event.target.value = '';
      return;
    }

    setAttachments((current) => [...current, ...selected]);
    event.target.value = '';
  };

  const removeAttachment = (index) => setAttachments((current) => current.filter((_, i) => i !== index));

  const cancelPlan = () => {
    if (storageKey) localStorage.removeItem(storageKey);
    navigate('/rnc');
  };

  const validatePlan = () => {
    const errors = {};
    if (rootCause.trim().length < 5) errors.rootCause = 'Descreva a causa raiz com pelo menos 5 caracteres.';
    if (!actions.length) errors.actions = 'Adicione e salve pelo menos uma ação.';
    setFieldErrors((current) => ({ ...current, ...errors }));
    return Object.keys(errors).length === 0;
  };

  const openConfirmation = (event) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    if (!validatePlan()) return;
    setConfirmOpen(true);
  };

  const sanitizeFileName = (name) => name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .toLowerCase();

  const uploadPlanFiles = async () => {
    const uploadedPaths = [];
    setUploading(true);

    try {
      for (const file of attachments) {
        const extension = file.name.split('.').pop()?.toLowerCase() || 'bin';
        const safeName = sanitizeFileName(file.name.replace(/\.[^/.]+$/, ''));
        const path = `rnc-planos/${rncId}/${crypto.randomUUID()}-${safeName}.${extension}`;
        const { error: uploadError } = await supabase.storage.from(FILE_BUCKET).upload(path, file, {
          cacheControl: '3600',
          upsert: false,
          contentType: file.type || undefined,
        });
        if (uploadError) throw uploadError;
        uploadedPaths.push(path);
      }
      return uploadedPaths;
    } catch (uploadError) {
      if (uploadedPaths.length) await supabase.storage.from(FILE_BUCKET).remove(uploadedPaths);
      throw uploadError;
    } finally {
      setUploading(false);
    }
  };

  const confirmSubmit = async () => {
    if (saving || blocked || !user || !rnc) return;

    setSaving(true);
    setError('');
    let uploadedPaths = [];

    try {
      uploadedPaths = await uploadPlanFiles();
      const actionsPayload = actions.map(({ oque, porque, onde, quando, quem, como, quanto }) => ({
        oque: oque.trim(),
        porque: porque.trim(),
        onde: onde.trim(),
        quando,
        quem: quem.trim(),
        como: como.trim(),
        quanto: quanto.trim() || null,
      }));

      const { data, error: rpcError } = await supabase.rpc('rnc_criar_plano_acao', {
        p_usuario_id: Number(user.id),
        p_rnc_id: rncId,
        p_causa_raiz: rootCause.trim(),
        p_acoes: actionsPayload,
        p_arquivos_plano: uploadedPaths,
      });

      if (rpcError) throw rpcError;

      const result = Array.isArray(data) ? data[0] : data;
      setConfirmOpen(false);
      setSuccess(`Plano #${result?.plano_id || ''} registrado com ${result?.quantidade_acoes || actions.length} ação(ões).`);
      if (storageKey) localStorage.removeItem(storageKey);
      window.setTimeout(() => navigate('/rnc', { replace: true }), 1400);
    } catch (saveError) {
      if (uploadedPaths.length) await supabase.storage.from(FILE_BUCKET).remove(uploadedPaths);
      setConfirmOpen(false);
      setError(saveError.message || 'Não foi possível registrar o plano de ação.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rnc-plan">
      <RNCHeader onMenuOpen={() => setSidebarOpen(true)} />
      <RNCSideBar isOpen={isSidebarOpen} onClose={() => setSidebarOpen(false)} />

      <main className="rnc-plan__main">
        <section className="rnc-plan__heading">
          <div className="rnc-plan__heading-copy">
            <span className="rnc-plan__eyebrow">QUALIDADE AGRÍCOLA · TRATATIVA</span>
            <h1>Novo plano de ação</h1>
            <p>Defina a causa raiz e estruture as ações corretivas utilizando a metodologia 5W2H.</p>
          </div>
          <button type="button" className="rnc-plan__back" onClick={cancelPlan}>
            <span aria-hidden="true">←</span>
            Voltar para ocorrências
          </button>
        </section>

        {loading ? (
          <section className="rnc-plan__state">
            <span className="rnc-plan__spinner" aria-hidden="true" />
            <strong>Carregando dados da RNC</strong>
            <small>Consultando a ocorrência e verificando o plano existente.</small>
          </section>
        ) : (
          <div className="rnc-plan__content">
            {error && (
              <div className="rnc-plan__message is-error" role="alert">
                <span aria-hidden="true">!</span>
                <p>{error}</p>
              </div>
            )}
            {success && (
              <div className="rnc-plan__message is-success" role="status">
                <span aria-hidden="true">✓</span>
                <p>{success}</p>
              </div>
            )}

            {rnc && (
              <section className="rnc-plan__card rnc-plan__occurrence">
                <div className="rnc-plan__card-head">
                  <div>
                    <span>Ocorrência selecionada</span>
                    <h2>{rnc.campo || 'Campo não informado'}</h2>
                  </div>
                  <strong>#{rnc.id}</strong>
                </div>

                <div className="rnc-plan__info-grid">
                  <div><small>Código do campo</small><strong>{rnc.cod_campo || 'Não informado'}</strong></div>
                  <div><small>Área</small><strong>{rnc.area || 'Não informada'}</strong></div>
                  <div><small>Data da ocorrência</small><strong>{formatDate(rnc.data_ocorrencia)}</strong></div>
                  <div><small>Responsável RNC</small><strong>{rnc.responsavel || 'Não informado'}</strong></div>
                  <div><small>Registrado por</small><strong>{rnc.usuario_criacao || 'Não informado'}</strong></div>
                </div>

                <div className="rnc-plan__description">
                  <small>Descrição da não conformidade</small>
                  <p>{rnc.desc_rnc}</p>
                </div>
              </section>
            )}

            {rnc && (
              <section className="rnc-plan__card rnc-plan__photos">
                <div className="rnc-plan__section-title">
                  <div>
                    <span>Evidências da ocorrência</span>
                    <h2>Imagens anexadas</h2>
                  </div>
                  <small>{rnc.imagens?.length || 0} de 3</small>
                </div>

                {rnc.imagens?.length ? (
                  <div className="rnc-plan__photo-grid">
                    {rnc.imagens.map((path, index) => {
                      const url = imageUrl(path);
                      return (
                        <button
                          type="button"
                          key={path}
                          onClick={() => setZoomImage(url)}
                          aria-label={`Ampliar imagem ${index + 1} da RNC ${rnc.id}`}
                        >
                          <img src={url} alt={`RNC ${rnc.id}, imagem ${index + 1}`} loading="lazy" />
                          <span>Ampliar imagem</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rnc-plan__no-photo">Nenhuma imagem anexada à ocorrência.</div>
                )}
              </section>
            )}

            <form className="rnc-plan__workspace" onSubmit={openConfirmation} noValidate>
              <section className="rnc-plan__card">
                <div className="rnc-plan__section-title rnc-plan__section-title--form">
                  <div className="rnc-plan__section-heading">
                    <span className="rnc-plan__step-index">01</span>
                    <div>
                      <span>Análise da ocorrência</span>
                      <h2>Causa raiz</h2>
                    </div>
                  </div>
                  <span className="rnc-plan__status">Em elaboração</span>
                </div>

                <div className="rnc-plan__root-body">
                  <label className="rnc-plan__field">
                    <span>Causa raiz <b>*</b></span>
                    <textarea
                      value={rootCause}
                      onChange={(event) => {
                        setRootCause(event.target.value);
                        setFieldErrors((current) => ({ ...current, rootCause: '' }));
                      }}
                      placeholder="Descreva a causa raiz da não conformidade..."
                      maxLength={1200}
                      rows={5}
                      disabled={blocked || Boolean(success)}
                    />
                    <small className={fieldErrors.rootCause ? 'is-error' : ''}>
                      {fieldErrors.rootCause || `${rootCause.length}/1200 caracteres`}
                    </small>
                  </label>
                </div>
              </section>

              <section className="rnc-plan__card rnc-plan__actions-card">
                <div className="rnc-plan__section-title rnc-plan__actions-head">
                  <div className="rnc-plan__section-heading">
                    <span className="rnc-plan__step-index">02</span>
                    <div>
                      <span>Metodologia 5W2H</span>
                      <h2>Ações do plano</h2>
                      <p>Cadastre uma ou mais ações com responsáveis e prazos próprios.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="rnc-plan__add-action"
                    onClick={startNewAction}
                    disabled={formOpen || saving || Boolean(success)}
                  >
                    <span aria-hidden="true">＋</span>
                    Nova ação
                  </button>
                </div>

                {actions.length > 0 && (
                  <div className="rnc-plan__saved-actions">
                    {actions.map((action, index) => (
                      <article className="rnc-plan__action-item" key={action.id}>
                        <div className="rnc-plan__action-number">{String(index + 1).padStart(2, '0')}</div>
                        <div className="rnc-plan__action-summary">
                          <div>
                            <small>Ação / tarefa</small>
                            <h3>{action.oque}</h3>
                          </div>
                          <dl>
                            <div><dt>Responsável</dt><dd>{action.quem}</dd></div>
                            <div><dt>Quando</dt><dd>{formatDate(action.quando)}</dd></div>
                            <div><dt>Onde</dt><dd>{action.onde}</dd></div>
                          </dl>
                        </div>
                        <div className="rnc-plan__action-controls">
                          <button type="button" onClick={() => editAction(index)}>Editar</button>
                          <button type="button" className="is-danger" onClick={() => removeAction(index)}>Excluir</button>
                        </div>
                      </article>
                    ))}
                  </div>
                )}

                {!actions.length && !formOpen && (
                  <div className="rnc-plan__empty-actions">
                    <span aria-hidden="true">＋</span>
                    <strong>Nenhuma ação adicionada</strong>
                    <small>Adicione a primeira ação para estruturar o plano.</small>
                  </div>
                )}

                {fieldErrors.actions && <div className="rnc-plan__inline-error" role="alert">{fieldErrors.actions}</div>}

                {formOpen && (
                  <div className="rnc-plan__action-form" id="rnc-action-form">
                    <div className="rnc-plan__action-form-title">
                      <div>
                        <span>{editingIndex === null ? 'Cadastro de ação' : 'Edição de ação'}</span>
                        <h3>{editingIndex === null ? `Ação ${actions.length + 1}` : `Ação ${editingIndex + 1}`}</h3>
                      </div>
                      <small>Campos marcados com <b>*</b> são obrigatórios</small>
                    </div>

                    <div className="rnc-plan__form-grid">
                      <label className="rnc-plan__field rnc-plan__field--full">
                        <span>O que <b>*</b></span>
                        <textarea
                          value={draftAction.oque}
                          onChange={(event) => updateActionField('oque', event.target.value)}
                          placeholder="Qual ação ou tarefa será realizada?"
                          rows={3}
                          maxLength={800}
                        />
                        <small className={fieldErrors.oque ? 'is-error' : ''}>{fieldErrors.oque || `${draftAction.oque.length}/800 caracteres`}</small>
                      </label>

                      <label className="rnc-plan__field rnc-plan__field--full">
                        <span>Por que <b>*</b></span>
                        <textarea
                          value={draftAction.porque}
                          onChange={(event) => updateActionField('porque', event.target.value)}
                          placeholder="Qual o motivo ou objetivo desta ação?"
                          rows={3}
                          maxLength={800}
                        />
                        <small className={fieldErrors.porque ? 'is-error' : ''}>{fieldErrors.porque || 'Justifique a necessidade desta ação.'}</small>
                      </label>

                      <label className="rnc-plan__field">
                        <span>Onde <b>*</b></span>
                        <input
                          value={draftAction.onde}
                          onChange={(event) => updateActionField('onde', event.target.value)}
                          placeholder="Local, área ou setor"
                          maxLength={180}
                        />
                        <small className={fieldErrors.onde ? 'is-error' : ''}>{fieldErrors.onde || 'Local de execução.'}</small>
                      </label>

                      <label className="rnc-plan__field">
                        <span>Quando <b>*</b></span>
                        <div className="rnc-plan__date-wrap">
                          <input type="date" min={today} value={draftAction.quando} onChange={(event) => updateActionField('quando', event.target.value)} />
                        </div>
                        <small className={fieldErrors.quando ? 'is-error' : ''}>{fieldErrors.quando || 'Data prevista para realização.'}</small>
                      </label>

                      <label className="rnc-plan__field">
                        <span>Quem <b>*</b></span>
                        <input
                          value={draftAction.quem}
                          onChange={(event) => updateActionField('quem', event.target.value)}
                          placeholder="Responsável pela ação"
                          maxLength={180}
                        />
                        <small className={fieldErrors.quem ? 'is-error' : ''}>{fieldErrors.quem || 'Responsável direto pela ação.'}</small>
                      </label>

                      {SHOW_QUANTO_FIELD && (
                        <label className="rnc-plan__field">
                          <span>Quanto <em>Opcional</em></span>
                          <input
                            value={draftAction.quanto}
                            onChange={(event) => updateActionField('quanto', event.target.value)}
                            placeholder="Custo estimado"
                            maxLength={120}
                          />
                          <small>Ex.: R$ 1.500,00, sem custo ou a definir.</small>
                        </label>
                      )}

                      <label className="rnc-plan__field rnc-plan__field--full">
                        <span>Como <b>*</b></span>
                        <textarea
                          value={draftAction.como}
                          onChange={(event) => updateActionField('como', event.target.value)}
                          placeholder="Descreva como a ação será executada..."
                          rows={4}
                          maxLength={1200}
                        />
                        <small className={fieldErrors.como ? 'is-error' : ''}>{fieldErrors.como || `${draftAction.como.length}/1200 caracteres`}</small>
                      </label>
                    </div>

                    <div className="rnc-plan__action-form-buttons">
                      <button type="button" className="rnc-plan__cancel" onClick={cancelAction}>Cancelar ação</button>
                      <button type="button" className="rnc-plan__save-action" onClick={saveAction}>
                        {editingIndex === null ? 'Salvar ação' : 'Atualizar ação'}
                      </button>
                    </div>
                  </div>
                )}
              </section>

              <section className="rnc-plan__card">
                <div className="rnc-plan__section-title">
                  <div className="rnc-plan__section-heading">
                    <span className="rnc-plan__step-index">03</span>
                    <div>
                      <span>Documentação complementar</span>
                      <h2>Evidências do plano</h2>
                    </div>
                  </div>
                  <small className="rnc-plan__attachment-count">{attachments.length} de {MAX_ATTACHMENTS}</small>
                </div>

                <div className="rnc-plan__upload-body">
                  <input
                    ref={fileInputRef}
                    className="rnc-plan__file-input"
                    type="file"
                    multiple
                    accept=".jpg,.jpeg,.png,.webp,.pdf,.xlsx,.xls,.csv,.txt,.doc,.docx"
                    onChange={onFilesSelected}
                  />

                  <button
                    type="button"
                    className="rnc-plan__upload"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={attachments.length >= MAX_ATTACHMENTS}
                  >
                    <span className="rnc-plan__upload-icon" aria-hidden="true">＋</span>
                    <strong>Adicionar arquivo de evidência</strong>
                    <small>Imagens, PDF, Excel, CSV, TXT ou Word · até 3 arquivos de 10 MB</small>
                  </button>

                  {attachments.length > 0 && (
                    <div className="rnc-plan__file-list">
                      {attachments.map((file, index) => (
                        <div key={`${file.name}-${file.lastModified}`}>
                          <span>{file.name.split('.').pop()?.toUpperCase()}</span>
                          <div>
                            <strong>{file.name}</strong>
                            <small>{(file.size / 1024).toFixed(1)} KB</small>
                          </div>
                          <button type="button" onClick={() => removeAttachment(index)} aria-label={`Remover ${file.name}`}>×</button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>

              <section className="rnc-plan__card rnc-plan__finish-card">
                <div className="rnc-plan__finish-heading">
                  <span>Finalização</span>
                  <h2>Revisar e registrar plano</h2>
                  <p>Confira as informações antes de enviar o plano para tratamento da ocorrência.</p>
                </div>

                <div className="rnc-plan__audit">
                  <div><small>Registrado no sistema por</small><strong>{user?.nick || 'Usuário não identificado'}</strong></div>
                  <div><small>Ações adicionadas</small><strong>{actions.length}</strong></div>
                  <div><small>Rascunho</small><strong>Salvo automaticamente neste dispositivo</strong></div>
                </div>

                <div className="rnc-plan__actions">
                  <button type="button" className="rnc-plan__cancel" onClick={cancelPlan} disabled={saving}>Cancelar plano</button>
                  <button type="submit" className="rnc-plan__submit" disabled={blocked || saving || Boolean(success)}>
                    {saving ? 'Salvando...' : 'Revisar e salvar plano'}
                  </button>
                </div>
              </section>
            </form>
          </div>
        )}
      </main>

      {confirmOpen && (
        <div
          className="rnc-plan__modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !saving) setConfirmOpen(false);
          }}
        >
          <section className="rnc-plan__confirm" role="dialog" aria-modal="true" aria-labelledby="rnc-confirm-title">
            <header className="rnc-plan__confirm-head">
              <div>
                <span>Confirmação final</span>
                <h2 id="rnc-confirm-title">Revisar plano de ação</h2>
              </div>
              <button type="button" onClick={() => setConfirmOpen(false)} disabled={saving} aria-label="Fechar confirmação">×</button>
            </header>

            <div className="rnc-plan__confirm-body">
              <div className="rnc-plan__confirm-cause">
                <small>Causa raiz</small>
                <p>{rootCause}</p>
              </div>

              <div className="rnc-plan__confirm-summary">
                <div><strong>{actions.length}</strong><span>{actions.length === 1 ? 'Ação cadastrada' : 'Ações cadastradas'}</span></div>
                <div><strong>{attachments.length}</strong><span>{attachments.length === 1 ? 'Arquivo anexado' : 'Arquivos anexados'}</span></div>
              </div>

              <div className="rnc-plan__confirm-list">
                {actions.map((action, index) => (
                  <article key={action.id}>
                    <span>{String(index + 1).padStart(2, '0')}</span>
                    <div>
                      <small>Ação</small>
                      <strong>{action.oque}</strong>
                      <dl>
                        <div><dt>Responsável</dt><dd>{action.quem}</dd></div>
                        <div><dt>Prazo</dt><dd>{formatDate(action.quando)}</dd></div>
                      </dl>
                    </div>
                  </article>
                ))}
              </div>
            </div>

            <footer className="rnc-plan__confirm-actions">
              <button type="button" className="rnc-plan__cancel" onClick={() => setConfirmOpen(false)} disabled={saving}>Voltar e editar</button>
              <button type="button" className="rnc-plan__submit" onClick={confirmSubmit} disabled={saving || uploading}>
                {saving || uploading ? 'Salvando plano...' : 'Confirmar e salvar'}
              </button>
            </footer>
          </section>
        </div>
      )}

      {zoomImage && (
        <div className="rnc-plan__lightbox" onClick={() => setZoomImage(null)}>
          <button type="button" onClick={() => setZoomImage(null)} aria-label="Fechar imagem ampliada">×</button>
          <img src={zoomImage} alt="Imagem ampliada da RNC" />
        </div>
      )}
    </div>
  );
};

export default RNCPlano;
