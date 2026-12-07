import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../../../lib/supabaseClient';
import { useRNCAuth } from '../../../lib/RNCAuthContext';
import RNCHeader from '../../../components/RNC/RNCHeader';
import RNCSideBar from '../../../components/RNC/RNCSideBar';
import './RNCConcluir.css';

const MAX_IMAGES = 3;
const MAX_SOURCE_SIZE = 12 * 1024 * 1024;
const MAX_FINAL_SIZE = 1024 * 1024;
const MIN_DESCRIPTION = 5;
const MAX_DESCRIPTION = 2000;
const CLOSED_STATUS = new Set(['CONCLUIDO', 'CONCLUIDO_ATRASO']);

const STATUS_LABELS = {
  PENDENTE: 'PENDENTE',
  ANDAMENTO: 'EM ANDAMENTO',
  ATRASADO: 'ATRASADO',
  CONCLUIDO: 'CONCLUÍDO',
  CONCLUIDO_ATRASO: 'CONCLUÍDO COM ATRASO',
};

const loadImage = (file) =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();

    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };

    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Não foi possível abrir uma das imagens selecionadas.'));
    };

    image.src = url;
  });

const compressImage = async (file) => {
  const image = await loadImage(file);
  const maxWidth = 1600;
  const maxHeight = 1200;
  const scale = Math.min(1, maxWidth / image.width, maxHeight / image.height);
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const canvas = document.createElement('canvas');

  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext('2d');
  if (!context) throw new Error('Não foi possível processar a imagem.');

  context.drawImage(image, 0, 0, width, height);

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.72));
  if (!blob) throw new Error('Não foi possível compactar a imagem.');

  return blob;
};

// A interface solicita somente a data. A hora técnica fica em 00:00
// no fuso de Brasília para enviar um timestamptz sem depender do fuso do navegador.
const brasiliaDateToIso = (value) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
  if (!match) throw new Error('Informe uma data de conclusão válida.');

  const [, year, month, day] = match;
  const targetAsUtc = Date.UTC(Number(year), Number(month) - 1, Number(day), 0, 0, 0);
  let instant = targetAsUtc;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(instant)).reduce((acc, part) => {
      acc[part.type] = part.value;
      return acc;
    }, {});

    const representedAsUtc = Date.UTC(
      Number(parts.year), Number(parts.month) - 1, Number(parts.day),
      Number(parts.hour), Number(parts.minute), Number(parts.second)
    );
    instant = targetAsUtc - (representedAsUtc - instant);
  }

  return new Date(instant).toISOString();
};

const getBrasiliaIsoDate = (value = new Date()) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(value);

const dateOnly = (value) => (value ? String(value).slice(0, 10) : '');

const daysBetween = (fromDate, toDate) => {
  if (!fromDate || !toDate) return null;
  const from = new Date(`${fromDate}T12:00:00`);
  const to = new Date(`${toDate}T12:00:00`);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return null;
  return Math.round((to - from) / 86400000);
};

const isActionClosed = (action) =>
  CLOSED_STATUS.has(String(action?.status || '').toUpperCase()) || Boolean(action?.dt_conclusao);

const getActionDeadline = (action) => {
  const status = String(action?.status || 'ANDAMENTO').toUpperCase();
  const dueDate = dateOnly(action?.quando);

  if (status === 'CONCLUIDO_ATRASO') return { text: 'CONCLUÍDA COM ATRASO', tone: 'red' };
  if (status === 'CONCLUIDO') return { text: 'CONCLUÍDA NO PRAZO', tone: 'green' };
  if (!dueDate) return { text: 'PRAZO NÃO INFORMADO', tone: 'neutral' };

  const days = daysBetween(getBrasiliaIsoDate(), dueDate);

  if (days === null) return { text: 'PRAZO INVÁLIDO', tone: 'neutral' };

  if (status === 'ATRASADO' || days < 0) {
    const overdueDays = Math.max(1, Math.abs(days || 0));
    return { text: `${overdueDays} DIA(S) EM ATRASO`, tone: 'red' };
  }

  if (days === 0) return { text: 'VENCE HOJE', tone: 'yellow' };
  return {
    text: `${days} DIA(S) RESTANTE(S)`,
    tone: days <= 3 ? 'yellow' : 'blue',
  };
};

const getPlanStatus = (plan) => {
  if (!plan) return 'PENDENTE';

  const storedStatus = String(plan.status || '').toUpperCase();
  const actions = Array.isArray(plan.acoes) ? plan.acoes : [];

  if (CLOSED_STATUS.has(storedStatus)) return storedStatus;
  if (storedStatus === 'PENDENTE' || storedStatus === 'ATRASADO') return storedStatus;

  if (actions.some((action) => !isActionClosed(action) && getActionDeadline(action).tone === 'red')) {
    return 'ATRASADO';
  }

  if (actions.length && actions.every(isActionClosed)) {
    return actions.some((action) => String(action.status).toUpperCase() === 'CONCLUIDO_ATRASO')
      ? 'CONCLUIDO_ATRASO'
      : 'CONCLUIDO';
  }

  return storedStatus || 'ANDAMENTO';
};

const getStatusLabel = (status) =>
  STATUS_LABELS[String(status || '').toUpperCase()] || String(status || 'NÃO INFORMADO').toUpperCase();

const safeFileToken = () =>
  window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;

const RNCConcluir = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, loading: authLoading } = useRNCAuth();
  const previewsRef = useRef([]);

  const rncId = Number(searchParams.get('rnc'));
  const planId = Number(searchParams.get('plano'));

  const [isSidebarOpen, setSidebarOpen] = useState(false);
  const [rnc, setRnc] = useState(null);
  const [plan, setPlan] = useState(null);
  const [selectedActionId, setSelectedActionId] = useState(null);
  const [description, setDescription] = useState('');
  const [completionDate, setCompletionDate] = useState(getBrasiliaIsoDate);
  const [images, setImages] = useState([]);
  const [zoomImage, setZoomImage] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [fieldError, setFieldError] = useState('');

  const actions = useMemo(() => (Array.isArray(plan?.acoes) ? plan.acoes : []), [plan?.acoes]);
  const selectedAction = useMemo(
    () => actions.find((action) => Number(action.id) === Number(selectedActionId)) || null,
    [actions, selectedActionId]
  );
  const openActionsCount = useMemo(() => actions.filter((action) => !isActionClosed(action)).length, [actions]);
  const planStatus = getPlanStatus(plan);
  const maxCompletionDate = getBrasiliaIsoDate();

  const imageUrl = (path) =>
    supabase.storage.from('rnc-imagens').getPublicUrl(path).data.publicUrl;

  // Fotos de conclusão ficam no bucket rnc-arquivos, conforme a política RLS.
  const actionImageUrl = (path) =>
    supabase.storage.from('rnc-arquivos').getPublicUrl(path).data.publicUrl;

  const formatDate = (value, includeTime = false) => {
    if (!value) return 'Não informada';
    const rawValue = String(value);
    const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(rawValue);
    const date = new Date(isDateOnly ? `${rawValue}T12:00:00-03:00` : rawValue);
    if (Number.isNaN(date.getTime())) return rawValue;

    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      ...(includeTime ? { hour: '2-digit', minute: '2-digit' } : {}),
    }).format(date);
  };

  const clearImagePreviews = () => {
    images.forEach((item) => URL.revokeObjectURL(item.preview));
    setImages([]);
  };

  useEffect(() => {
    if (!authLoading && !user) {
      navigate('/rnc/login', { replace: true });
    }
  }, [authLoading, user, navigate]);

  useEffect(() => {
    if (!user?.id) return undefined;

    if (!Number.isInteger(rncId) || rncId <= 0 || !Number.isInteger(planId) || planId <= 0) {
      setError('A RNC ou o plano informado na rota é inválido.');
      setBlocked(true);
      setLoading(false);
      return undefined;
    }

    let active = true;

    const loadPage = async () => {
      setLoading(true);
      setError('');
      setBlocked(false);

      const [recordsResult, planResult] = await Promise.all([
        supabase.rpc('rnc_listar_registros_publico'),
        supabase.rpc('rnc_obter_plano_completo', {
          p_usuario_id: Number(user.id),
          p_rnc_id: rncId,
        }),
      ]);

      if (!active) return;

      if (recordsResult.error || planResult.error) {
        setError(
          recordsResult.error?.message ||
          planResult.error?.message ||
          'Não foi possível carregar os dados da RNC e do plano de ação.'
        );
        setBlocked(true);
        setLoading(false);
        return;
      }

      const selectedRnc = (recordsResult.data || []).find((item) => Number(item.id) === rncId);
      let completePlan = typeof planResult.data === 'string'
        ? JSON.parse(planResult.data)
        : planResult.data;

      if (Array.isArray(completePlan)) completePlan = completePlan[0] || null;

      const selectedPlan =
        completePlan &&
        Number(completePlan.id) === planId &&
        Number(completePlan.id_rnc) === rncId
          ? { ...completePlan, acoes: Array.isArray(completePlan.acoes) ? completePlan.acoes : [] }
          : null;

      if (!selectedRnc) {
        setError(`A RNC #${rncId} não foi encontrada.`);
        setBlocked(true);
      } else if (!selectedPlan) {
        setError(`O plano de ação #${planId} não pertence à RNC #${rncId} ou não foi encontrado.`);
        setBlocked(true);
      }

      setRnc(selectedRnc || null);
      setPlan(selectedPlan);

      if (selectedPlan) {
        const firstOpenAction = selectedPlan.acoes.find((action) => !isActionClosed(action));
        const firstAction = firstOpenAction || selectedPlan.acoes[0] || null;
        setSelectedActionId(firstAction?.id ?? null);

        if (!firstOpenAction && selectedPlan.acoes.length > 0) {
          setSuccess('Todas as ações deste plano já foram concluídas. O status do plano é atualizado automaticamente.');
        }
      }

      setLoading(false);
    };

    loadPage().catch((loadError) => {
      if (!active) return;
      setError(loadError.message || 'Não foi possível carregar os dados da conclusão.');
      setBlocked(true);
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [user?.id, rncId, planId]);

  useEffect(() => {
    previewsRef.current = images;
  }, [images]);

  useEffect(
    () => () => {
      previewsRef.current.forEach((item) => URL.revokeObjectURL(item.preview));
    },
    []
  );

  useEffect(() => {
    if (!confirmOpen) return undefined;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !saving) setConfirmOpen(false);
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [confirmOpen, saving]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && zoomImage) setZoomImage(null);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [zoomImage]);

  const selectAction = (action) => {
    if (Number(action.id) === Number(selectedActionId)) return;

    setImages((current) => {
      current.forEach((item) => URL.revokeObjectURL(item.preview));
      return [];
    });
    setSelectedActionId(action.id);
    setDescription('');
    setCompletionDate(getBrasiliaIsoDate());
    setFieldError('');
    setError('');
    setSuccess('');
  };

  const handleDescription = (value) => {
    setDescription(value.toLocaleUpperCase('pt-BR'));
    setFieldError('');
    setError('');
  };

  const handleImages = (event) => {
    const files = Array.from(event.currentTarget.files || []);
    event.currentTarget.value = '';
    setError('');

    if (images.length + files.length > MAX_IMAGES) {
      setError('A conclusão pode possuir no máximo 3 imagens.');
      return;
    }

    const invalid = files.find(
      (file) => !file.type.startsWith('image/') || file.size > MAX_SOURCE_SIZE
    );

    if (invalid) {
      setError('Use imagens JPG, PNG ou WebP com até 12 MB cada.');
      return;
    }

    const next = files.map((file) => ({
      file,
      preview: URL.createObjectURL(file),
    }));

    setImages((current) => [...current, ...next]);
  };

  const removeImage = (index) => {
    setImages((current) => {
      const removed = current[index];
      if (removed) URL.revokeObjectURL(removed.preview);
      return current.filter((_, itemIndex) => itemIndex !== index);
    });
  };

  const validate = () => {
    if (!selectedAction || isActionClosed(selectedAction)) {
      setError('Selecione uma ação que ainda esteja em aberto.');
      return false;
    }

    const trimmed = description.trim();

    if (trimmed.length < MIN_DESCRIPTION) {
      setFieldError(`Informe o detalhamento da conclusão com pelo menos ${MIN_DESCRIPTION} caracteres.`);
      return false;
    }

    if (!completionDate) {
      setError('Informe a data da conclusão.');
      return false;
    }

    if (completionDate > getBrasiliaIsoDate()) {
      setError('A data da conclusão não pode estar no futuro.');
      return false;
    }

    setFieldError('');
    return true;
  };

  const openConfirmation = (event) => {
    event.preventDefault();
    setError('');

    if (!validate() || blocked || saving || !rnc || !plan || !user) return;
    setConfirmOpen(true);
  };

  const uploadImages = async () => {
    const paths = [];

    for (let index = 0; index < images.length; index += 1) {
      const compressed = await compressImage(images[index].file);

      if (compressed.size > MAX_FINAL_SIZE) {
        throw new Error(`A imagem ${index + 1} permaneceu acima de 1 MB após a compactação.`);
      }

      const path = `rnc-conclusao-acoes/${selectedAction.id}/${safeFileToken()}.webp`;
      const { error: uploadError } = await supabase.storage
        .from('rnc-arquivos')
        .upload(path, compressed, {
          contentType: 'image/webp',
          cacheControl: '31536000',
          upsert: false,
        });

      if (uploadError) throw uploadError;
      paths.push(path);
    }

    return paths;
  };

  const removeUploadedImages = async (paths) => {
    if (!paths.length) return;
    await supabase.storage.from('rnc-arquivos').remove(paths);
  };

  const confirmConclusion = async () => {
    if (!validate() || saving || blocked || !rnc || !plan || !selectedAction || !user) return;

    setSaving(true);
    setError('');
    setSuccess('');

    let uploadedPaths = [];

    try {
      uploadedPaths = await uploadImages();

      const { data, error: conclusionError } = await supabase.rpc('rnc_concluir_acao', {
        p_usuario_id: Number(user.id),
        p_acao_id: Number(selectedAction.id),
        p_dt_conclusao: brasiliaDateToIso(completionDate),
        p_desc_conclusao: description.trim(),
        p_imagens_conclusao: uploadedPaths,
      });

      if (conclusionError) throw conclusionError;

      const result = Array.isArray(data) ? data[0] : data;
      const finalStatus = result?.status_final === 'CONCLUIDO_ATRASO'
        ? 'concluída com atraso'
        : 'concluída';

      setConfirmOpen(false);
      setSuccess(`Ação #${selectedAction.id} ${finalStatus} com sucesso.`);

      window.setTimeout(() => {
        navigate('/rnc', {
          replace: true,
          state: {
            message: `Ação #${selectedAction.id} da RNC #${rncId} concluída com sucesso.`,
          },
        });
      }, 1500);
    } catch (submitError) {
      await removeUploadedImages(uploadedPaths);
      setConfirmOpen(false);
      setError(submitError.message || 'Não foi possível concluir a ação.');
    } finally {
      setSaving(false);
    }
  };

  const actionStatusClass = (status) => String(status || 'ANDAMENTO').toLowerCase().replace(/_/g, '-');
  const planStatusClass = actionStatusClass(planStatus);
  const selectedDeadline = selectedAction ? getActionDeadline(selectedAction) : null;
  const completedActions = actions.filter(isActionClosed).length;
  const progress = actions.length ? Math.round((completedActions / actions.length) * 100) : 0;
  const rncStatus = plan ? getStatusLabel(planStatus) : 'NÃO INFORMADO';

  if (authLoading || (!user && !error)) {
    return <div className="rnc-concluir-loading">Validando acesso...</div>;
  }

  return (
    <div className="rnc-concluir-page">
      <RNCHeader onMenuOpen={() => setSidebarOpen(true)} />
      <RNCSideBar isOpen={isSidebarOpen} onClose={() => setSidebarOpen(false)} />

      <main className="rnc-concluir-main">
        <section className="rnc-concluir-heading">
          <div>
            <span>RNC · TRATATIVA</span>
            <h1>Conclusão de ações</h1>
            <p>Confira a ocorrência, selecione a ação e registre o resultado executado.</p>
          </div>
          <button type="button" onClick={() => navigate('/rnc')} disabled={saving}>
            Voltar
          </button>
        </section>

        {loading ? (
          <section className="rnc-concluir-state">
            <span className="rnc-concluir-spinner" />
            <strong>Carregando dados da ocorrência...</strong>
          </section>
        ) : (
          <div className="rnc-concluir-content">
            {error && <div className="rnc-concluir-message is-error" role="alert">{error}</div>}
            {success && <div className="rnc-concluir-message is-success" role="status">{success}</div>}

            {rnc && (
              <section className="rnc-concluir-card rnc-concluir-occurrence">
                <div className="rnc-concluir-card__head">
                  <div>
                    <span>Identificação da ocorrência</span>
                    <h2>{rnc.campo || 'Campo não informado'}</h2>
                    <small>RNC #{rnc.id} · {rnc.area || 'Área não informada'}</small>
                  </div>
                  <div className={`rnc-concluir-status is-${planStatusClass}`}>
                    {rncStatus}
                  </div>
                </div>

                <div className="rnc-concluir-info-grid">
                  <div><small>Código do campo</small><strong>{rnc.cod_campo || 'Não informado'}</strong></div>
                  <div><small>Área</small><strong>{rnc.area || 'Não informada'}</strong></div>
                  <div><small>Data da ocorrência</small><strong>{formatDate(rnc.data_ocorrencia)}</strong></div>
                  <div><small>Responsável RNC</small><strong>{rnc.responsavel || 'Não informado'}</strong></div>
                  <div><small>Registrado por</small><strong>{rnc.usuario_criacao || 'Não informado'}</strong></div>
                  <div><small>Data de registro</small><strong>{formatDate(rnc.data_criacao, true)}</strong></div>
                </div>

                <div className="rnc-concluir-block">
                  <small>Descrição da não conformidade</small>
                  <p>{rnc.desc_rnc || 'Descrição não informada.'}</p>
                </div>

                <div className="rnc-concluir-evidence">
                  <div className="rnc-concluir-subhead">
                    <div>
                      <span>EVIDÊNCIAS DA OCORRÊNCIA</span>
                      <strong>Imagens registradas</strong>
                    </div>
                    <small>{rnc.imagens?.length || 0}/3</small>
                  </div>

                  {rnc.imagens?.length ? (
                    <div className={`rnc-concluir-evidence-grid has-${Math.min(rnc.imagens.length, 3)}`}>
                      {rnc.imagens.slice(0, MAX_IMAGES).map((path, index) => {
                        const url = imageUrl(path);
                        return (
                          <button
                            type="button"
                            key={path}
                            onClick={() => setZoomImage(url)}
                            aria-label={`Ampliar imagem ${index + 1} da ocorrência`}
                          >
                            <img src={url} alt={`Evidência da ocorrência ${index + 1}`} />
                            <span>IMAGEM {index + 1}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="rnc-concluir-no-images">Nenhuma imagem foi anexada à ocorrência.</div>
                  )}
                </div>
              </section>
            )}

            {plan && (
              <section className="rnc-concluir-card rnc-concluir-plan">
                <div className="rnc-concluir-section-title">
                  <div>
                    <span>TRATATIVA CADASTRADA</span>
                    <h2>Plano de ação #{plan.id}</h2>
                  </div>
                  <div className={`rnc-concluir-status is-${planStatusClass}`}>{rncStatus}</div>
                </div>

                <div className="rnc-concluir-plan-overview">
                  <div className="rnc-concluir-plan-text">
                    <small>Causa raiz identificada</small>
                    <p>{plan.causa_raiz || 'Causa raiz não informada.'}</p>
                  </div>
                  <div className="rnc-concluir-progress">
                    <div>
                      <span>PROGRESSO DO PLANO</span>
                      <strong>{completedActions}/{actions.length} ações concluídas</strong>
                    </div>
                    <b>{progress}%</b>
                    <div className="rnc-concluir-progress__track">
                      <span style={{ width: `${progress}%` }} />
                    </div>
                  </div>
                </div>

                <div className="rnc-concluir-actions-list">
                  <div className="rnc-concluir-subhead">
                    <div>
                      <span>ETAPA DE CONCLUSÃO</span>
                      <strong>Selecione a ação que será concluída</strong>
                    </div>
                    <small>{openActionsCount} em aberto</small>
                  </div>

                  {actions.length ? (
                    <div className="rnc-concluir-action-options">
                      {actions.map((action, index) => {
                        const closed = isActionClosed(action);
                        const active = Number(action.id) === Number(selectedActionId);
                        const deadline = getActionDeadline(action);
                        const status = String(action.status || 'ANDAMENTO').toUpperCase();

                        return (
                          <button
                            type="button"
                            key={action.id}
                            className={`rnc-concluir-action-option${active ? ' is-active' : ''}${closed ? ' is-completed' : ''}`}
                            onClick={() => selectAction(action)}
                            aria-pressed={active}
                          >
                            <span className="rnc-concluir-action-option__index">{String(index + 1).padStart(2, '0')}</span>
                            <span className="rnc-concluir-action-option__body">
                              <small>{closed ? 'AÇÃO FINALIZADA' : 'AÇÃO / TAREFA'}</small>
                              <strong>{action.oque || 'Ação não informada'}</strong>
                              <span>{action.quem || 'Responsável não informado'} · Prazo: {formatDate(action.quando)}</span>
                            </span>
                            <span className={`rnc-concluir-action-option__status is-${actionStatusClass(status)}`}>
                              {getStatusLabel(status)}
                              {closed && action.dt_conclusao && (
                                <small>{formatDate(action.dt_conclusao)}</small>
                              )}
                              {!closed && <small className={`is-${deadline.tone}`}>{deadline.text}</small>}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="rnc-concluir-no-images">Este plano ainda não possui ações cadastradas.</div>
                  )}
                </div>
              </section>
            )}

            {selectedAction && !isActionClosed(selectedAction) && (
              <form className="rnc-concluir-form" onSubmit={openConfirmation} noValidate>
                <section className="rnc-concluir-panel">
                  <div className="rnc-concluir-panel__head">
                    <div>
                      <span>REGISTRO DA EXECUÇÃO</span>
                      <h2>Concluir ação #{selectedAction.id}</h2>
                    </div>
                    <b className="rnc-concluir-required">PREENCHIMENTO OBRIGATÓRIO</b>
                  </div>

                  <div className="rnc-concluir-selected-action">
                    <div className="rnc-concluir-selected-action__title">
                      <span>AÇÃO SELECIONADA</span>
                      <strong>{selectedAction.oque || 'Ação não informada'}</strong>
                    </div>
                    <div className="rnc-concluir-selected-action__grid">
                      <div><small>Responsável</small><strong>{selectedAction.quem || 'Não informado'}</strong></div>
                      <div><small>Local</small><strong>{selectedAction.onde || 'Não informado'}</strong></div>
                      <div><small>Prazo</small><strong>{formatDate(selectedAction.quando)}</strong></div>
                      <div><small>Situação do prazo</small><strong className={`is-${selectedDeadline?.tone}`}>{selectedDeadline?.text}</strong></div>
                    </div>
                    {(selectedAction.porque || selectedAction.como || selectedAction.quanto) && (
                      <div className="rnc-concluir-action-context">
                        {selectedAction.porque && <p><small>POR QUE</small>{selectedAction.porque}</p>}
                        {selectedAction.como && <p><small>COMO</small>{selectedAction.como}</p>}
                        {selectedAction.quanto && <p><small>QUANTO</small>{selectedAction.quanto}</p>}
                      </div>
                    )}
                  </div>

                  <label className="rnc-concluir-datetime">
                    <span>Data da conclusão <b>*</b></span>
                    <input
                      type="date"
                      value={completionDate}
                      max={maxCompletionDate}
                      onChange={(event) => {
                        setCompletionDate(event.target.value);
                        setError('');
                      }}
                      disabled={saving || blocked || Boolean(success)}
                      required
                    />
                    <small>Informe o dia em que a ação foi efetivamente concluída. A data será interpretada no fuso de Brasília.</small>
                  </label>

                  <label className="rnc-concluir-description">
                    <span>Detalhamento da conclusão <b>*</b></span>
                    <textarea
                      value={description}
                      onChange={(event) => handleDescription(event.target.value)}
                      minLength={MIN_DESCRIPTION}
                      maxLength={MAX_DESCRIPTION}
                      rows={6}
                      placeholder="Descreva o que foi executado, os ajustes realizados e o resultado obtido..."
                      disabled={saving || blocked || Boolean(success)}
                      required
                    />
                    <small className={fieldError ? 'is-error' : ''}>
                      {fieldError || `${description.length}/${MAX_DESCRIPTION} caracteres · mínimo de ${MIN_DESCRIPTION}`}
                    </small>
                  </label>
                </section>

                <section className="rnc-concluir-panel">
                  <div className="rnc-concluir-panel__head">
                    <div>
                      <span>COMPROVAÇÃO DA EXECUÇÃO</span>
                      <h2>Imagens da conclusão</h2>
                    </div>
                    <b>{images.length}/3 · OPCIONAL</b>
                  </div>

                  <div className="rnc-concluir-images">
                    {images.length < MAX_IMAGES && (
                      <label className="rnc-concluir-upload">
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          multiple
                          onChange={handleImages}
                          disabled={saving || blocked || Boolean(success)}
                        />
                        <span className="rnc-concluir-upload__icon">＋</span>
                        <strong>Adicionar evidências</strong>
                        <small>JPG, PNG ou WebP · até 12 MB por arquivo · máximo de 3 imagens</small>
                        <small>As imagens serão compactadas e armazenadas em WebP.</small>
                      </label>
                    )}

                    {images.length > 0 ? (
                      <div className={`rnc-concluir-image-grid has-${Math.min(images.length, 3)}`}>
                        {images.map((item, index) => (
                          <div className="rnc-concluir-image" key={item.preview}>
                            <button
                              type="button"
                              className="rnc-concluir-image__preview"
                              onClick={() => setZoomImage(item.preview)}
                              aria-label={`Ampliar evidência ${index + 1}`}
                            >
                              <img src={item.preview} alt={`Prévia da evidência ${index + 1}`} />
                            </button>
                            <span>EVIDÊNCIA {index + 1}</span>
                            <button
                              type="button"
                              className="rnc-concluir-image__remove"
                              onClick={() => removeImage(index)}
                              disabled={saving}
                            >
                              Remover
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="rnc-concluir-no-images">Nenhuma evidência selecionada. O envio de imagens é opcional.</div>
                    )}
                  </div>
                </section>

                <section className="rnc-concluir-review">
                  <div>
                    <small>Conclusão registrada por</small>
                    <strong>{user?.nick || 'Usuário não identificado'}</strong>
                    <span>O status da ação será classificado automaticamente conforme o prazo informado.</span>
                  </div>
                  <div className="rnc-concluir-actions">
                    <button type="button" onClick={() => navigate('/rnc')} disabled={saving}>Cancelar</button>
                    <button type="submit" className="is-primary" disabled={saving || blocked || Boolean(success)}>
                      Revisar conclusão
                    </button>
                  </div>
                </section>
              </form>
            )}

            {selectedAction && isActionClosed(selectedAction) && (
              <section className="rnc-concluir-card rnc-concluir-closed">
                <div className="rnc-concluir-card__head">
                  <div>
                    <span>Ação já finalizada</span>
                    <h2>{selectedAction.oque || `Ação #${selectedAction.id}`}</h2>
                  </div>
                  <span className={`rnc-concluir-status is-${actionStatusClass(selectedAction.status)}`}>
                    {getStatusLabel(selectedAction.status)}
                  </span>
                </div>
                <div className="rnc-concluir-plan-grid">
                  <div><small>Data da conclusão</small><strong>{formatDate(selectedAction.dt_conclusao)}</strong></div>
                  <div><small>Concluída por</small><strong>{selectedAction.usuario_conclusao || 'Não informado'}</strong></div>
                </div>
                {selectedAction.desc_conclusao && (
                  <div className="rnc-concluir-block">
                    <small>Detalhamento registrado</small>
                    <p>{selectedAction.desc_conclusao}</p>
                  </div>
                )}
                {selectedAction.imagens_conclusao?.length > 0 && (
                  <div className="rnc-concluir-evidence rnc-concluir-evidence--completed">
                    <div className="rnc-concluir-subhead">
                      <div><span>REGISTRO DE CONCLUSÃO</span><strong>Evidências anexadas</strong></div>
                      <small>{selectedAction.imagens_conclusao.length}</small>
                    </div>
                    <div className={`rnc-concluir-evidence-grid has-${Math.min(selectedAction.imagens_conclusao.length, MAX_IMAGES)}`}>
                      {selectedAction.imagens_conclusao.slice(0, MAX_IMAGES).map((path, index) => {
                        const url = actionImageUrl(path);
                        return (
                          <button type="button" key={path} onClick={() => setZoomImage(url)}>
                            <img src={url} alt={`Evidência da conclusão ${index + 1}`} />
                            <span>EVIDÊNCIA {index + 1}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>
            )}

            {plan && actions.length === 0 && (
              <div className="rnc-concluir-message is-error">
                O plano foi localizado, mas ainda não possui ações cadastradas. Cadastre pelo menos uma ação antes de realizar a conclusão.
              </div>
            )}

            {plan && actions.length > 0 && openActionsCount === 0 && (
              <div className="rnc-concluir-message is-success">
                Todas as ações foram concluídas. O banco de dados atualiza automaticamente o status final do plano.
              </div>
            )}
          </div>
        )}
      </main>

      {confirmOpen && rnc && plan && selectedAction && (
        <div
          className="rnc-concluir-confirm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !saving) setConfirmOpen(false);
          }}
        >
          <section
            className="rnc-concluir-confirm__dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rnc-concluir-confirm-title"
          >
            <header className="rnc-concluir-confirm__head">
              <div>
                <span>CONFIRMAÇÃO FINAL</span>
                <h2 id="rnc-concluir-confirm-title">Concluir ação #{selectedAction.id}?</h2>
                <p>Confira os dados antes de registrar a conclusão desta ação.</p>
              </div>
              <button type="button" onClick={() => setConfirmOpen(false)} disabled={saving} aria-label="Fechar confirmação">×</button>
            </header>

            <div className="rnc-concluir-confirm__body">
              <div className="rnc-concluir-confirm__grid">
                <div><small>RNC / Campo</small><strong>#{rnc.id} · {rnc.campo || 'Não informado'}</strong></div>
                <div><small>Ação</small><strong>{selectedAction.oque || `Ação #${selectedAction.id}`}</strong></div>
                <div><small>Responsável</small><strong>{selectedAction.quem || 'Não informado'}</strong></div>
                <div><small>Prazo previsto</small><strong>{formatDate(selectedAction.quando)}</strong></div>
                <div><small>Data da conclusão</small><strong>{formatDate(completionDate)}</strong></div>
                <div><small>Evidências</small><strong>{images.length} imagem(ns)</strong></div>
              </div>

              <div className="rnc-concluir-confirm__description">
                <small>Detalhamento informado</small>
                <p>{description.trim()}</p>
              </div>

              <div className="rnc-concluir-confirm__warning">
                Após confirmar, a conclusão será registrada na ação selecionada. O status será definido pelo prazo e o plano será atualizado automaticamente quando todas as ações estiverem concluídas.
              </div>
            </div>

            <footer className="rnc-concluir-confirm__actions">
              <button type="button" onClick={() => setConfirmOpen(false)} disabled={saving}>Voltar e revisar</button>
              <button type="button" className="is-primary" onClick={confirmConclusion} disabled={saving}>
                {saving ? 'Compactando e concluindo...' : 'Confirmar conclusão'}
              </button>
            </footer>
          </section>
        </div>
      )}

      {zoomImage && (
        <div className="rnc-concluir-lightbox" onClick={() => setZoomImage(null)}>
          <button type="button" onClick={() => setZoomImage(null)} aria-label="Fechar imagem">×</button>
          <img src={zoomImage} alt="Evidência ampliada" />
        </div>
      )}
    </div>
  );
};

export default RNCConcluir;
