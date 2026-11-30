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

const loadImage = (file) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file);
  const image = new Image();

  image.onload = () => {
    URL.revokeObjectURL(url);
    resolve(image);
  };

  image.onerror = () => {
    URL.revokeObjectURL(url);
    reject(new Error('Imagem inválida.'));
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

const getBrasiliaDateTimeLocal = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date()).reduce((acc, part) => {
    acc[part.type] = part.value;
    return acc;
  }, {});

  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
};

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
  const [description, setDescription] = useState('');
  const [completionDateTime, setCompletionDateTime] = useState(getBrasiliaDateTimeLocal);
  const [images, setImages] = useState([]);
  const [zoomImage, setZoomImage] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [fieldError, setFieldError] = useState('');

  const maxCompletionDateTime = useMemo(() => getBrasiliaDateTimeLocal(), []);

  const imageUrl = (path) => supabase.storage
    .from('rnc-imagens')
    .getPublicUrl(path).data.publicUrl;

  useEffect(() => {
    if (!authLoading && !user) {
      navigate('/rnc/login', { replace: true });
    }
  }, [authLoading, user, navigate]);

  useEffect(() => {
    if (!user?.id) return;

    if (!Number.isInteger(rncId) || rncId <= 0 || !Number.isInteger(planId) || planId <= 0) {
      setError('A RNC ou o plano informado na rota é inválido.');
      setBlocked(true);
      setLoading(false);
      return;
    }

    const loadPage = async () => {
      setLoading(true);
      setError('');
      setBlocked(false);

      const [recordsResult, plansResult] = await Promise.all([
        supabase.rpc('rnc_listar_registros_publico'),
        supabase.rpc('rnc_listar_planos_publico'),
      ]);

      if (recordsResult.error || plansResult.error) {
        setError('Não foi possível carregar os dados da RNC e do plano de ação.');
        setBlocked(true);
        setLoading(false);
        return;
      }

      const selectedRnc = (recordsResult.data || [])
        .find((item) => Number(item.id) === rncId);

      const selectedPlan = (plansResult.data || [])
        .find((item) => Number(item.id) === planId && Number(item.id_rnc) === rncId);

      if (!selectedRnc) {
        setError(`A RNC #${rncId} não foi encontrada.`);
        setBlocked(true);
      } else if (!selectedPlan) {
        setError(`O plano de ação #${planId} não pertence à RNC #${rncId} ou não foi encontrado.`);
        setBlocked(true);
      } else if (
        ['CONCLUIDO', 'CONCLUIDO_ATRASO'].includes(selectedPlan.status)
        || selectedPlan.dt_conclusao
      ) {
        setError(`O plano de ação #${planId} já foi concluído.`);
        setBlocked(true);
      }

      setRnc(selectedRnc || null);
      setPlan(selectedPlan || null);
      setLoading(false);
    };

    loadPage();
  }, [user?.id, rncId, planId]);

  useEffect(() => {
    previewsRef.current = images;
  }, [images]);

  useEffect(() => () => {
    previewsRef.current.forEach((item) => URL.revokeObjectURL(item.preview));
  }, []);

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

  const formatDate = (value, includeTime = false) => {
    if (!value) return 'Não informada';

    const date = new Date(String(value).length === 10 ? `${value}T12:00:00` : value);
    if (Number.isNaN(date.getTime())) return value;

    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      ...(includeTime ? { hour: '2-digit', minute: '2-digit' } : {}),
    }).format(date);
  };

  const handleDescription = (value) => {
    setDescription(value);
    setFieldError('');
    setError('');
  };

  const handleImages = (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    setError('');

    if (images.length + files.length > MAX_IMAGES) {
      setError('A conclusão pode possuir no máximo 3 imagens.');
      return;
    }

    const invalid = files.find((file) => (
      !file.type.startsWith('image/') || file.size > MAX_SOURCE_SIZE
    ));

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
      URL.revokeObjectURL(current[index].preview);
      return current.filter((_, itemIndex) => itemIndex !== index);
    });
  };

  const validate = () => {
    const trimmed = description.trim();

    if (trimmed.length < MIN_DESCRIPTION) {
      setFieldError(`Informe o detalhamento da conclusão com pelo menos ${MIN_DESCRIPTION} caracteres.`);
      return false;
    }

    if (!completionDateTime) {
      setError('Informe a data e a hora da conclusão.');
      return false;
    }

    if (completionDateTime > getBrasiliaDateTimeLocal()) {
      setError('A data e a hora da conclusão não podem estar no futuro.');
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

      const random = crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${index}`;
      const path = `rnc-conclusao/${planId}/${random}.webp`;

      const { error: uploadError } = await supabase.storage
        .from('rnc-imagens')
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
    await supabase.storage.from('rnc-imagens').remove(paths);
  };

  const confirmConclusion = async () => {
    if (!validate() || saving || blocked || !rnc || !plan || !user) return;

    setSaving(true);
    setError('');
    setSuccess('');

    let uploadedPaths = [];

    try {
      uploadedPaths = await uploadImages();

      const { data, error: conclusionError } = await supabase.rpc('rnc_concluir_plano_acao', {
        p_usuario_id: Number(user.id),
        p_plano_id: Number(planId),
        p_desc_conclusao: description.trim(),
        p_dt_conclusao: completionDateTime,
        p_imagens_conclusao: uploadedPaths,
      });

      if (conclusionError) throw conclusionError;

      const result = Array.isArray(data) ? data[0] : data;
      const finalStatus = result?.status_final === 'CONCLUIDO_ATRASO'
        ? 'concluído com atraso'
        : 'concluído';

      setConfirmOpen(false);
      setSuccess(`Plano de ação #${planId} ${finalStatus} com sucesso.`);

      window.setTimeout(() => {
        navigate('/rnc', {
          replace: true,
          state: {
            message: `RNC #${rncId} concluída com sucesso.`,
          },
        });
      }, 1500);
    } catch (submitError) {
      await removeUploadedImages(uploadedPaths);
      setConfirmOpen(false);
      setError(submitError.message || 'Não foi possível concluir o plano de ação.');
    } finally {
      setSaving(false);
    }
  };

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
            <span>RNC · Encerramento</span>
            <h1>Concluir plano de ação</h1>
            <p>Revise a tratativa, detalhe o resultado alcançado e anexe evidências, se necessário.</p>
          </div>
          <button type="button" onClick={() => navigate('/rnc')} disabled={saving}>Voltar</button>
        </section>

        {loading ? (
          <section className="rnc-concluir-state">Carregando dados da RNC...</section>
        ) : (
          <div className="rnc-concluir-content">
            {error && <div className="rnc-concluir-message is-error" role="alert">{error}</div>}
            {success && <div className="rnc-concluir-message is-success" role="status">{success}</div>}

            {rnc && (
              <section className="rnc-concluir-card">
                <div className="rnc-concluir-card__head">
                  <div>
                    <span>Ocorrência selecionada</span>
                    <h2>{rnc.campo || 'Campo não informado'}</h2>
                  </div>
                  <strong>#{rnc.id}</strong>
                </div>

                <div className="rnc-concluir-info-grid">
                  <div><small>Código do campo</small><strong>{rnc.cod_campo || 'Não informado'}</strong></div>
                  <div><small>Área</small><strong>{rnc.area || 'Não informada'}</strong></div>
                  <div><small>Data da ocorrência</small><strong>{formatDate(rnc.data_ocorrencia)}</strong></div>
                  <div><small>Responsável RNC</small><strong>{rnc.responsavel || 'Não informado'}</strong></div>
                  <div><small>Registrado por</small><strong>{rnc.usuario_criacao || 'Não informado'}</strong></div>
                </div>

                <div className="rnc-concluir-block">
                  <small>Descrição da não conformidade</small>
                  <p>{rnc.desc_rnc}</p>
                </div>
              </section>
            )}

            {plan && (
              <section className="rnc-concluir-card rnc-concluir-plan">
                <div className="rnc-concluir-section-title">
                  <div>
                    <span>Tratativa em andamento</span>
                    <h2>Plano de ação #{plan.id}</h2>
                  </div>
                  <span className="rnc-concluir-status">{plan.status === 'ATRASADO' ? 'Atrasado' : 'Andamento'}</span>
                </div>

                <div className="rnc-concluir-plan-text">
                  <small>Causa identificada</small>
                  <p>{plan.desc_causa}</p>
                </div>

                <div className="rnc-concluir-plan-text">
                  <small>Ação definida</small>
                  <p>{plan.desc_acao}</p>
                </div>

                <div className="rnc-concluir-plan-grid">
                  <div><small>Responsável pela ação</small><strong>{plan.responsavel || 'Não informado'}</strong></div>
                  <div><small>Prazo</small><strong>{formatDate(plan.dt_prazo)}</strong></div>
                  <div><small>Criação do plano</small><strong>{formatDate(plan.dt_criacao, true)}</strong></div>
                  <div><small>Conclusão registrada em</small><strong>{formatDate(completionDateTime, true)}</strong></div>
                </div>
              </section>
            )}

            <form className="rnc-concluir-form" onSubmit={openConfirmation} noValidate>
              <section className="rnc-concluir-panel">
                <div className="rnc-concluir-panel__head">
                  <div>
                    <span>Resultado da tratativa</span>
                    <h2>Detalhamento da conclusão</h2>
                  </div>
                  <b>Obrigatório</b>
                </div>

                <label className="rnc-concluir-datetime">
                  <span>Data e hora da conclusão <b>*</b></span>
                  <input
                    type="datetime-local"
                    value={completionDateTime}
                    max={maxCompletionDateTime}
                    onChange={(event) => {
                      setCompletionDateTime(event.target.value);
                      setError('');
                    }}
                    disabled={saving || blocked || Boolean(success)}
                    required
                  />
                  <small>É permitido informar uma conclusão retroativa, mas não uma data futura.</small>
                </label>

                <label className="rnc-concluir-description">
                  <span>Descreva o que foi realizado e o resultado obtido</span>
                  <textarea
                    value={description}
                    onChange={(event) => handleDescription(event.target.value)}
                    minLength={MIN_DESCRIPTION}
                    maxLength={MAX_DESCRIPTION}
                    rows={8}
                    placeholder="Ex.: A tabela de manejo da irrigação foi corrigida, revisada e validada pela equipe responsável..."
                    disabled={saving || blocked || Boolean(success)}
                    required
                  />
                  <small className={fieldError ? 'is-error' : ''}>
                    {fieldError || `${description.length}/${MAX_DESCRIPTION} caracteres`}
                  </small>
                </label>
              </section>

              <section className="rnc-concluir-panel">
                <div className="rnc-concluir-panel__head">
                  <div>
                    <span>Evidências da conclusão</span>
                    <h2>Imagens comprobatórias</h2>
                  </div>
                  <b>{images.length}/3 · Opcional</b>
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
                      <strong>Selecionar evidências</strong>
                      <small>JPG, PNG ou WebP com até 12 MB. O sistema compactará para WebP.</small>
                    </label>
                  )}

                  {images.length > 0 ? (
                    <div className="rnc-concluir-image-grid">
                      {images.map((item, index) => (
                        <div className="rnc-concluir-image" key={item.preview}>
                          <button type="button" className="rnc-concluir-image__preview" onClick={() => setZoomImage(item.preview)} aria-label={`Ampliar evidência ${index + 1}`}>
                            <img src={item.preview} alt={`Prévia da evidência ${index + 1}`} />
                          </button>
                          <span>Evidência {index + 1}</span>
                          <button type="button" className="rnc-concluir-image__remove" onClick={() => removeImage(index)} disabled={saving}>Remover</button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rnc-concluir-no-images">Nenhuma evidência anexada. O envio de imagens é opcional.</div>
                  )}
                </div>
              </section>

              <section className="rnc-concluir-review">
                <div>
                  <small>Conclusão registrada por</small>
                  <strong>{user?.nick || 'Usuário não identificado'}</strong>
                  <span>O status final será definido automaticamente pelo prazo.</span>
                </div>
                <div className="rnc-concluir-actions">
                  <button type="button" onClick={() => navigate('/rnc')} disabled={saving}>Cancelar</button>
                  <button type="submit" className="is-primary" disabled={saving || blocked || Boolean(success) || !rnc || !plan}>
                    Revisar e concluir
                  </button>
                </div>
              </section>
            </form>
          </div>
        )}
      </main>

      {confirmOpen && rnc && plan && (
        <div className="rnc-concluir-confirm" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !saving) setConfirmOpen(false);
        }}>
          <section className="rnc-concluir-confirm__dialog" role="dialog" aria-modal="true" aria-labelledby="rnc-concluir-confirm-title">
            <header className="rnc-concluir-confirm__head">
              <div>
                <span>Confirmação final</span>
                <h2 id="rnc-concluir-confirm-title">Concluir RNC #{rnc.id}?</h2>
                <p>Revise os dados abaixo. Após a confirmação, o plano não poderá ser concluído novamente.</p>
              </div>
              <button type="button" onClick={() => setConfirmOpen(false)} disabled={saving} aria-label="Fechar confirmação">×</button>
            </header>

            <div className="rnc-concluir-confirm__body">
              <div className="rnc-concluir-confirm__grid">
                <div><small>Campo</small><strong>{rnc.campo || 'Não informado'}</strong></div>
                <div><small>Plano</small><strong>#{plan.id}</strong></div>
                <div><small>Responsável</small><strong>{plan.responsavel || 'Não informado'}</strong></div>
                <div><small>Prazo</small><strong>{formatDate(plan.dt_prazo)}</strong></div>
                <div><small>Data da conclusão</small><strong>{formatDate(completionDateTime, true)}</strong></div>
                <div><small>Evidências</small><strong>{images.length} imagem(ns)</strong></div>
              </div>

              <div className="rnc-concluir-confirm__description">
                <small>Detalhamento informado</small>
                <p>{description.trim()}</p>
              </div>

              <div className="rnc-concluir-confirm__warning">
                Ao confirmar, o banco registrará a data atual de Brasília e classificará automaticamente como concluído ou concluído com atraso.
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
