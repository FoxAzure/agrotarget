import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../../lib/supabaseClient';
import { useRNCAuth } from '../../../lib/RNCAuthContext';
import RNCHeader from '../../../components/RNC/RNCHeader';
import RNCSideBar from '../../../components/RNC/RNCSideBar';
import './RNCNova.css';

const MAX_IMAGES = 3;
const MAX_SOURCE_SIZE = 12 * 1024 * 1024;

const todayIso = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const EMPTY_FORM = {
  data_ocorrencia: todayIso(),
  id_area: '',
  responsavel: '',
  desc_rnc: '',
};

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
  const scale = Math.min(1, 1600 / image.width, 1200 / image.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));

  const context = canvas.getContext('2d');
  if (!context) throw new Error('Não foi possível preparar a imagem para compactação.');

  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.72));
  if (!blob) throw new Error('Não foi possível compactar a imagem.');

  return blob;
};

const RNCNova = () => {
  const navigate = useNavigate();
  const { user, loading: authLoading, canCreateRNC } = useRNCAuth();
  const searchTimer = useRef(null);
  const previewsRef = useRef([]);
  const tagSearchRef = useRef(null);

  const [isSidebarOpen, setSidebarOpen] = useState(false);
  const [isTagModalOpen, setTagModalOpen] = useState(false);
  const [areas, setAreas] = useState([]);
  const [availableTags, setAvailableTags] = useState([]);
  const [selectedTagIds, setSelectedTagIds] = useState([]);
  const [tagSearch, setTagSearch] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [fieldSearch, setFieldSearch] = useState('');
  const [fieldOptions, setFieldOptions] = useState([]);
  const [selectedField, setSelectedField] = useState(null);
  const [searchingFields, setSearchingFields] = useState(false);
  const [showFieldOptions, setShowFieldOptions] = useState(false);
  const [loadingPage, setLoadingPage] = useState(true);
  const [images, setImages] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!authLoading && (!user || !canCreateRNC)) navigate('/rnc', { replace: true });
  }, [authLoading, user, canCreateRNC, navigate]);

  useEffect(() => {
    if (!user?.id || !canCreateRNC) return;

    const loadPage = async () => {
      setLoadingPage(true);
      setError('');

      const [areasResult, tagsResult] = await Promise.all([
        supabase.rpc('rnc_listar_areas_ativas', { p_usuario_id: user.id }),
        supabase.rpc('rnc_listar_tags_publico'),
      ]);

      if (areasResult.error) setError('Não foi possível carregar as áreas.');
      if (tagsResult.error) setError((current) => current || 'Não foi possível carregar as tags.');

      setAreas(areasResult.data || []);
      setAvailableTags([...(tagsResult.data || [])].sort((a, b) =>
        String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR', { sensitivity: 'base' })
      ));
      setLoadingPage(false);
    };

    loadPage();
  }, [user?.id, canCreateRNC]);

  useEffect(() => () => {
    window.clearTimeout(searchTimer.current);
    previewsRef.current.forEach((item) => URL.revokeObjectURL(item.preview));
  }, []);

  useEffect(() => {
    previewsRef.current = images;
  }, [images]);

  useEffect(() => {
    if (!isTagModalOpen) return undefined;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.setTimeout(() => tagSearchRef.current?.focus(), 30);

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setTagModalOpen(false);
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isTagModalOpen]);

  const selectedArea = useMemo(
    () => areas.find((item) => String(item.id) === String(form.id_area)) || null,
    [areas, form.id_area]
  );

  const selectedTags = useMemo(
    () => availableTags.filter((tag) => selectedTagIds.includes(Number(tag.id))),
    [availableTags, selectedTagIds]
  );

  const filteredTags = useMemo(() => {
    const term = tagSearch.trim().toLocaleLowerCase('pt-BR');
    const list = term
      ? availableTags.filter((tag) => String(tag.nome || '').toLocaleLowerCase('pt-BR').includes(term))
      : availableTags;

    return [...list].sort((a, b) =>
      String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR', { sensitivity: 'base' })
    );
  }, [availableTags, tagSearch]);

  const handleChange = ({ target: { name, value } }) => {
    setForm((current) => ({ ...current, [name]: value }));
  };

  const openTagModal = () => {
    setTagSearch('');
    setTagModalOpen(true);
  };

  const closeTagModal = () => {
    setTagSearch('');
    setTagModalOpen(false);
  };

  const toggleTag = (tagId) => {
    const numericId = Number(tagId);

    setSelectedTagIds((current) => current.includes(numericId)
      ? current.filter((item) => item !== numericId)
      : [...current, numericId]);
  };

  const handleFieldSearch = (value) => {
    setFieldSearch(value);
    setSelectedField(null);
    setShowFieldOptions(true);
    window.clearTimeout(searchTimer.current);

    if (!value.trim()) {
      setFieldOptions([]);
      return;
    }

    searchTimer.current = window.setTimeout(async () => {
      setSearchingFields(true);

      const { data, error: fieldError } = await supabase.rpc('rnc_buscar_campos', {
        p_usuario_id: user.id,
        p_busca: value.trim(),
      });

      setFieldOptions(fieldError ? [] : data || []);
      setSearchingFields(false);
    }, 280);
  };

  const selectField = (item) => {
    setSelectedField(item);
    setFieldSearch(`${item.cod_campo} - ${item.campo}`);
    setFieldOptions([]);
    setShowFieldOptions(false);
  };

  const clearField = () => {
    setSelectedField(null);
    setFieldSearch('');
    setFieldOptions([]);
  };

  const handleImages = (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    setError('');

    if (images.length + files.length > MAX_IMAGES) {
      setError('Você pode anexar no máximo 3 imagens por RNC.');
      return;
    }

    const invalid = files.find((file) => !file.type.startsWith('image/') || file.size > MAX_SOURCE_SIZE);
    if (invalid) {
      setError('Use imagens JPG, PNG ou WebP com até 12 MB cada.');
      return;
    }

    setImages((current) => [...current, ...files.map((file) => ({
      file,
      preview: URL.createObjectURL(file),
    }))]);
  };

  const removeImage = (index) => {
    setImages((current) => {
      URL.revokeObjectURL(current[index].preview);
      return current.filter((_, itemIndex) => itemIndex !== index);
    });
  };

  const uploadImages = async (registroId) => {
    const paths = [];

    for (let index = 0; index < images.length; index += 1) {
      const compressed = await compressImage(images[index].file);

      if (compressed.size > 1024 * 1024) {
        throw new Error(`A imagem ${index + 1} permaneceu acima de 1 MB após a compactação.`);
      }

      const random = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${index}`;
      const path = `rnc/${registroId}/${random}.webp`;
      const { error: uploadError } = await supabase.storage.from('rnc-imagens').upload(path, compressed, {
        contentType: 'image/webp',
        cacheControl: '31536000',
        upsert: false,
      });

      if (uploadError) throw uploadError;
      paths.push(path);
    }

    return paths;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');

    if (form.desc_rnc.trim().length < 5) {
      setError('A descrição deve ter pelo menos 5 caracteres.');
      return;
    }

    setSaving(true);
    let registroId = null;
    let uploadedPaths = [];

    try {
      const { data, error: createError } = await supabase.rpc('rnc_criar_registro', {
        p_usuario_id: user.id,
        p_cod_campo: selectedField?.cod_campo || null,
        p_campo: selectedField?.campo || null,
        p_data_ocorrencia: form.data_ocorrencia || null,
        p_id_area: form.id_area ? Number(form.id_area) : null,
        p_area: selectedArea?.area || null,
        p_desc_rnc: form.desc_rnc.trim(),
        p_responsavel: form.responsavel.trim() || null,
      });

      if (createError) throw createError;
      registroId = Number(data);

      uploadedPaths = images.length ? await uploadImages(registroId) : [];

      const { error: finalizeError } = await supabase.rpc('rnc_atualizar_registro', {
        p_usuario_id: user.id,
        p_registro_id: registroId,
        p_cod_campo: selectedField?.cod_campo || null,
        p_campo: selectedField?.campo || null,
        p_data_ocorrencia: form.data_ocorrencia || null,
        p_id_area: form.id_area ? Number(form.id_area) : null,
        p_area: selectedArea?.area || null,
        p_desc_rnc: form.desc_rnc.trim(),
        p_responsavel: form.responsavel.trim() || null,
        p_imagens: uploadedPaths,
        p_tags: selectedTagIds,
      });

      if (finalizeError) throw finalizeError;

      navigate('/rnc', {
        replace: true,
        state: { message: `RNC #${registroId} criada com sucesso.` },
      });
    } catch (submitError) {
      console.error(submitError);
      if (uploadedPaths.length) await supabase.storage.from('rnc-imagens').remove(uploadedPaths);
      setError(submitError.message || 'Não foi possível registrar a RNC.');
    } finally {
      setSaving(false);
    }
  };

  if (authLoading || !user || !canCreateRNC || loadingPage) {
    return (
      <div className="rnc-nova-loading">
        <span className="rnc-nova-loading__spinner" aria-hidden="true" />
        <strong>Validando acesso</strong>
        <small>Preparando o formulário de registro.</small>
      </div>
    );
  }

  return (
    <div className="rnc-nova-page">
      <RNCHeader onMenuOpen={() => setSidebarOpen(true)} />
      <RNCSideBar isOpen={isSidebarOpen} onClose={() => setSidebarOpen(false)} />

      <main className="rnc-nova-main">
        <section className="rnc-nova-heading">
          <div className="rnc-nova-heading__copy">
            <span className="rnc-nova-eyebrow">QUALIDADE AGRÍCOLA · NOVO REGISTRO</span>
            <h1>Registrar RNC</h1>
            <p>Registre a ocorrência com as informações disponíveis. Apenas a descrição é obrigatória.</p>
          </div>

          <button type="button" className="rnc-nova-heading__back" onClick={() => navigate('/rnc')}>
            <span aria-hidden="true">←</span>
            Voltar para ocorrências
          </button>
        </section>

        {error && (
          <div className="rnc-nova-error" role="alert">
            <span className="rnc-nova-error__icon" aria-hidden="true">!</span>
            <span>{error}</span>
          </div>
        )}

        <form className="rnc-nova-form" onSubmit={handleSubmit}>
          <section className="rnc-nova-panel">
            <div className="rnc-nova-panel__head">
              <div className="rnc-nova-panel__title-group">
                <span className="rnc-nova-panel__index">01</span>
                <div>
                  <small>IDENTIFICAÇÃO</small>
                  <strong>Dados da ocorrência</strong>
                </div>
              </div>
              <span className="rnc-nova-panel__badge">Dados gerais</span>
            </div>

            <div className="rnc-nova-grid">
              <label>
                <span>Data da ocorrência</span>
                <input
                  type="date"
                  name="data_ocorrencia"
                  value={form.data_ocorrencia}
                  max={todayIso()}
                  onChange={handleChange}
                />
              </label>

              <label>
                <span>Área</span>
                <select name="id_area" value={form.id_area} onChange={handleChange}>
                  <option value="">Selecione, se aplicável</option>
                  {areas.map((item) => (
                    <option key={item.id} value={item.id}>{item.area}</option>
                  ))}
                </select>
              </label>

              <label className="rnc-nova-field-search">
                <span>Campo</span>
                <div className={`rnc-nova-field-input${selectedField ? ' is-selected' : ''}`}>
                  <input
                    value={fieldSearch}
                    onChange={(event) => handleFieldSearch(event.target.value)}
                    onFocus={() => setShowFieldOptions(true)}
                    placeholder="Digite o código ou nome do campo"
                    autoComplete="off"
                    aria-autocomplete="list"
                    aria-expanded={showFieldOptions && Boolean(fieldSearch.trim())}
                  />
                  {fieldSearch && (
                    <button type="button" onClick={clearField} aria-label="Limpar campo selecionado">×</button>
                  )}
                </div>

                {showFieldOptions && fieldSearch.trim() && (
                  <div className="rnc-nova-field-options" role="listbox">
                    {searchingFields ? (
                      <div className="rnc-nova-field-empty">Pesquisando campos...</div>
                    ) : fieldOptions.length ? (
                      fieldOptions.map((item) => (
                        <button
                          type="button"
                          role="option"
                          aria-selected={selectedField?.cod_campo === item.cod_campo}
                          key={item.cod_campo}
                          onClick={() => selectField(item)}
                        >
                          <strong>{item.cod_campo}</strong>
                          <span>{item.campo}</span>
                          {item.setor && <small>{item.setor}</small>}
                        </button>
                      ))
                    ) : (
                      <div className="rnc-nova-field-empty">Nenhum campo encontrado.</div>
                    )}
                  </div>
                )}
                {selectedField && <small className="rnc-nova-field-confirmation">Campo selecionado</small>}
              </label>

              <label>
                <span>Responsável</span>
                <input
                  name="responsavel"
                  value={form.responsavel}
                  onChange={handleChange}
                  maxLength={150}
                  placeholder="Pessoa, equipe ou área responsável"
                />
              </label>
            </div>
          </section>

          <section className="rnc-nova-panel">
            <div className="rnc-nova-panel__head">
              <div className="rnc-nova-panel__title-group">
                <span className="rnc-nova-panel__index">02</span>
                <div>
                  <small>CLASSIFICAÇÃO</small>
                  <strong>Tags da ocorrência</strong>
                </div>
              </div>
              <span className="rnc-nova-panel__badge">{selectedTagIds.length} selecionada(s)</span>
            </div>

            <div className="rnc-nova-tags-summary">
              <div className="rnc-nova-tags-summary__content">
                {selectedTags.length === 0 ? (
                  <div className="rnc-nova-tags-summary__empty">
                    <span className="rnc-nova-tags-summary__empty-icon" aria-hidden="true">＋</span>
                    <div>
                      <strong>Nenhuma tag adicionada</strong>
                      <span>Classifique a ocorrência para facilitar a consulta e a identificação posterior.</span>
                    </div>
                  </div>
                ) : (
                  <div className="rnc-nova-tags-summary__selected">
                    {selectedTags.map((tag) => (
                      <button
                        type="button"
                        key={tag.id}
                        style={{ '--tag-color': tag.cor || '#64748B' }}
                        onClick={() => toggleTag(tag.id)}
                        title={`Remover tag ${tag.nome}`}
                      >
                        <span>{tag.nome}</span>
                        <b>×</b>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button type="button" className="rnc-nova-tags-summary__add" onClick={openTagModal}>
                <span aria-hidden="true">＋</span>
                {selectedTags.length ? 'Gerenciar tags' : 'Adicionar tags'}
              </button>
            </div>
          </section>

          <section className="rnc-nova-panel">
            <div className="rnc-nova-panel__head">
              <div className="rnc-nova-panel__title-group">
                <span className="rnc-nova-panel__index">03</span>
                <div>
                  <small>RELATO</small>
                  <strong>Descrição da RNC</strong>
                </div>
              </div>
              <span className="rnc-nova-panel__badge is-required">Obrigatório</span>
            </div>

            <label className="rnc-nova-description">
              <span>Descreva a não conformidade encontrada</span>
              <textarea
                name="desc_rnc"
                value={form.desc_rnc}
                onChange={handleChange}
                minLength={5}
                maxLength={2000}
                required
                placeholder="Descreva o que foi identificado, onde ocorreu e quais condições foram observadas..."
              />
              <div className="rnc-nova-description__meta">
                <small>Informe os detalhes relevantes para a compreensão da ocorrência.</small>
                <small className={form.desc_rnc.length > 1800 ? 'is-limit' : ''}>{form.desc_rnc.length}/2000</small>
              </div>
            </label>
          </section>

          <section className="rnc-nova-panel">
            <div className="rnc-nova-panel__head">
              <div className="rnc-nova-panel__title-group">
                <span className="rnc-nova-panel__index">04</span>
                <div>
                  <small>EVIDÊNCIAS</small>
                  <strong>Imagens da ocorrência</strong>
                </div>
              </div>
              <span className="rnc-nova-panel__badge">{images.length}/{MAX_IMAGES} imagens</span>
            </div>

            <div className="rnc-nova-images">
              <label className={`rnc-nova-upload${images.length >= MAX_IMAGES ? ' is-disabled' : ''}`}>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={handleImages}
                  disabled={images.length >= MAX_IMAGES || saving}
                />
                <span className="rnc-nova-upload__icon" aria-hidden="true">＋</span>
                <strong>{images.length >= MAX_IMAGES ? 'Limite de imagens atingido' : 'Selecionar imagens'}</strong>
                <small>JPG, PNG ou WebP · Até 12 MB por arquivo · Compactação automática</small>
                <span className="rnc-nova-upload__action">Procurar arquivos</span>
              </label>

              {images.length > 0 && (
                <div className="rnc-nova-image-grid">
                  {images.map((item, index) => (
                    <div className="rnc-nova-image" key={item.preview}>
                      <img src={item.preview} alt={`Prévia da imagem ${index + 1}`} />
                      <div className="rnc-nova-image__footer">
                        <span>Imagem {String(index + 1).padStart(2, '0')}</span>
                        <button type="button" onClick={() => removeImage(index)} disabled={saving}>
                          Remover
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          <section className="rnc-nova-review">
            <div className="rnc-nova-review__identity">
              <span className="rnc-nova-review__avatar" aria-hidden="true">{String(user.nick || 'U').trim().charAt(0).toUpperCase()}</span>
              <div>
                <small>REGISTRO REALIZADO POR</small>
                <strong>{user.nick || 'Usuário identificado'}</strong>
                <span>Confira as informações antes de registrar a ocorrência.</span>
              </div>
            </div>

            <div className="rnc-nova-actions">
              <button type="button" onClick={() => navigate('/rnc')} disabled={saving}>Cancelar</button>
              <button type="submit" className="is-primary" disabled={saving}>
                {saving ? (
                  <><span className="rnc-nova-button-spinner" aria-hidden="true" />Compactando e enviando...</>
                ) : (
                  <><span aria-hidden="true">✓</span>Registrar RNC</>
                )}
              </button>
            </div>
          </section>
        </form>
      </main>

      {isTagModalOpen && (
        <div
          className="rnc-nova-tag-modal"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeTagModal();
          }}
        >
          <section className="rnc-nova-tag-modal__dialog" role="dialog" aria-modal="true" aria-labelledby="rnc-nova-tag-title">
            <header className="rnc-nova-tag-modal__head">
              <div>
                <span>CLASSIFICAÇÃO DA OCORRÊNCIA</span>
                <h2 id="rnc-nova-tag-title">Adicionar tags</h2>
                <p>Selecione uma ou mais classificações para esta RNC.</p>
              </div>
              <button type="button" onClick={closeTagModal} aria-label="Fechar modal">×</button>
            </header>

            <div className="rnc-nova-tag-modal__search">
              <label>
                <span>Buscar classificação</span>
                <input
                  ref={tagSearchRef}
                  type="search"
                  value={tagSearch}
                  onChange={(event) => setTagSearch(event.target.value)}
                  placeholder="Digite o nome da tag..."
                  aria-label="Buscar tag"
                />
              </label>
              <span className="rnc-nova-tag-modal__result-count">{filteredTags.length} encontrada(s)</span>
            </div>

            <div className="rnc-nova-tag-modal__body">
              {filteredTags.length ? (
                <div className="rnc-nova-tag-modal__grid">
                  {filteredTags.map((tag) => {
                    const selected = selectedTagIds.includes(Number(tag.id));

                    return (
                      <button
                        type="button"
                        key={tag.id}
                        className={selected ? 'is-selected' : ''}
                        style={{ '--tag-color': tag.cor || '#64748B' }}
                        onClick={() => toggleTag(tag.id)}
                        aria-pressed={selected}
                      >
                        <span className="rnc-nova-tag-modal__dot" />
                        <span>{tag.nome}</span>
                        <b>{selected ? '✓' : '+'}</b>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="rnc-nova-tag-modal__empty">Nenhuma tag corresponde à busca.</div>
              )}
            </div>

            <footer className="rnc-nova-tag-modal__footer">
              <div>
                <strong>{selectedTagIds.length}</strong>
                <span>tag(s) selecionada(s)</span>
              </div>
              <div>
                {selectedTagIds.length > 0 && (
                  <button type="button" className="is-clear" onClick={() => setSelectedTagIds([])}>
                    Limpar seleção
                  </button>
                )}
                <button type="button" className="is-confirm" onClick={closeTagModal}>Concluir</button>
              </div>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
};

export default RNCNova;
