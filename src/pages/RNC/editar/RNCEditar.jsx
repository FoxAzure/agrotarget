import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../../../lib/supabaseClient';
import { useRNCAuth } from '../../../lib/RNCAuthContext';
import RNCHeader from '../../../components/RNC/RNCHeader';
import RNCSideBar from '../../../components/RNC/RNCSideBar';
import './RNCEditar.css';

const MAX_IMAGES = 3;
const MAX_SOURCE_SIZE = 12 * 1024 * 1024;

const loadImage = (file) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
  image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Imagem inválida.')); };
  image.src = url;
});

const compressImage = async (file) => {
  const image = await loadImage(file);
  const scale = Math.min(1, 1600 / image.width, 1200 / image.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.72));
  if (!blob) throw new Error('Não foi possível compactar a imagem.');
  return blob;
};

const RNCEditar = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, loading: authLoading, canCreateRNC } = useRNCAuth();
  const searchTimer = useRef(null);
  const previewRef = useRef([]);
  const tagSearchRef = useRef(null);

  const [isSidebarOpen, setSidebarOpen] = useState(false);
  const [isTagModalOpen, setTagModalOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [areas, setAreas] = useState([]);
  const [availableTags, setAvailableTags] = useState([]);
  const [selectedTagIds, setSelectedTagIds] = useState([]);
  const [tagSearch, setTagSearch] = useState('');
  const [form, setForm] = useState(null);
  const [originalPaths, setOriginalPaths] = useState([]);
  const [keptPaths, setKeptPaths] = useState([]);
  const [newImages, setNewImages] = useState([]);
  const [fieldSearch, setFieldSearch] = useState('');
  const [selectedField, setSelectedField] = useState(null);
  const [fieldOptions, setFieldOptions] = useState([]);
  const [searchingFields, setSearchingFields] = useState(false);
  const [showFieldOptions, setShowFieldOptions] = useState(false);

  useEffect(() => {
    if (!authLoading && (!user || !canCreateRNC)) navigate('/rnc', { replace: true });
  }, [authLoading, user, canCreateRNC, navigate]);

  useEffect(() => {
    if (!user?.id || !canCreateRNC) return;

    const loadPage = async () => {
      setLoading(true);
      setError('');

      const [recordResult, areasResult, tagsResult] = await Promise.all([
        supabase.rpc('rnc_obter_registro_edicao', {
          p_usuario_id: user.id,
          p_registro_id: Number(id),
        }),
        supabase.rpc('rnc_listar_areas_ativas', { p_usuario_id: user.id }),
        supabase.rpc('rnc_listar_tags_edicao', {
          p_usuario_id: user.id,
          p_registro_id: Number(id),
        }),
      ]);

      if (recordResult.error || !recordResult.data?.length) {
        console.error(recordResult.error);
        setError('RNC não encontrada ou acesso não permitido.');
        setLoading(false);
        return;
      }

      if (areasResult.error) console.error(areasResult.error);
      if (tagsResult.error) console.error(tagsResult.error);

      const record = recordResult.data[0];
      const paths = record.imagens || [];

      setForm({
        data_ocorrencia: record.data_ocorrencia || '',
        id_area: record.id_area ? String(record.id_area) : '',
        responsavel: record.responsavel || '',
        desc_rnc: record.desc_rnc || '',
      });
      setSelectedField(record.cod_campo ? { cod_campo: record.cod_campo, campo: record.campo } : null);
      setFieldSearch(record.cod_campo ? `${record.cod_campo} - ${record.campo}` : '');
      setOriginalPaths(paths);
      setKeptPaths(paths);
      setSelectedTagIds((record.tags || []).map(Number));
      setAreas(areasResult.data || []);
      setAvailableTags(
        [...(tagsResult.data || [])].sort((a, b) =>
          String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR', { sensitivity: 'base' })
        )
      );
      setLoading(false);
    };

    loadPage();
  }, [id, user?.id, canCreateRNC]);

  useEffect(() => () => {
    window.clearTimeout(searchTimer.current);
    previewRef.current.forEach((item) => URL.revokeObjectURL(item.preview));
  }, []);

  useEffect(() => { previewRef.current = newImages; }, [newImages]);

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
    () => areas.find((item) => String(item.id) === String(form?.id_area)) || null,
    [areas, form?.id_area]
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

  const totalImages = keptPaths.length + newImages.length;
  const imageUrl = (path) => supabase.storage.from('rnc-imagens').getPublicUrl(path).data.publicUrl;
  const handleChange = ({ target: { name, value } }) => setForm((current) => ({ ...current, [name]: value }));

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
    setSelectedTagIds((current) =>
      current.includes(numericId)
        ? current.filter((item) => item !== numericId)
        : [...current, numericId]
    );
  };

  const handleFieldSearch = (value) => {
    setFieldSearch(value);
    setSelectedField(null);
    setShowFieldOptions(true);
    window.clearTimeout(searchTimer.current);
    if (!value.trim()) { setFieldOptions([]); return; }

    searchTimer.current = window.setTimeout(async () => {
      setSearchingFields(true);
      const { data, error: searchError } = await supabase.rpc('rnc_buscar_campos', {
        p_usuario_id: user.id,
        p_busca: value.trim(),
      });
      if (searchError) console.error(searchError);
      setFieldOptions(searchError ? [] : data || []);
      setSearchingFields(false);
    }, 280);
  };

  const selectField = (item) => {
    setSelectedField(item);
    setFieldSearch(`${item.cod_campo} - ${item.campo}`);
    setFieldOptions([]);
    setShowFieldOptions(false);
  };

  const clearField = () => { setSelectedField(null); setFieldSearch(''); setFieldOptions([]); };

  const handleImages = (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    setError('');
    if (totalImages + files.length > MAX_IMAGES) { setError('A RNC pode possuir no máximo 3 imagens.'); return; }
    const invalid = files.find((file) => !file.type.startsWith('image/') || file.size > MAX_SOURCE_SIZE);
    if (invalid) { setError('Use imagens JPG, PNG ou WebP com até 12 MB cada.'); return; }
    setNewImages((current) => [...current, ...files.map((file) => ({ file, preview: URL.createObjectURL(file) }))]);
  };

  const removeNewImage = (index) => {
    setNewImages((current) => {
      URL.revokeObjectURL(current[index].preview);
      return current.filter((_, itemIndex) => itemIndex !== index);
    });
  };

  const uploadNewImages = async () => {
    const paths = [];
    for (let index = 0; index < newImages.length; index += 1) {
      const compressed = await compressImage(newImages[index].file);
      if (compressed.size > 1024 * 1024) throw new Error(`A imagem ${index + 1} permaneceu acima de 1 MB após a compactação.`);
      const random = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${index}`;
      const path = `rnc/${id}/${random}.webp`;
      const { error: uploadError } = await supabase.storage.from('rnc-imagens').upload(path, compressed, {
        contentType: 'image/webp', cacheControl: '31536000', upsert: false,
      });
      if (uploadError) throw uploadError;
      paths.push(path);
    }
    return paths;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    if (form.desc_rnc.trim().length < 5) { setError('A descrição deve ter pelo menos 5 caracteres.'); return; }
    setSaving(true);

    try {
      const uploadedPaths = await uploadNewImages();
      const finalPaths = [...keptPaths, ...uploadedPaths];
      const { error: updateError } = await supabase.rpc('rnc_atualizar_registro', {
        p_usuario_id: user.id,
        p_registro_id: Number(id),
        p_cod_campo: selectedField?.cod_campo || null,
        p_campo: selectedField?.campo || null,
        p_data_ocorrencia: form.data_ocorrencia || null,
        p_id_area: form.id_area ? Number(form.id_area) : null,
        p_area: selectedArea?.area || null,
        p_desc_rnc: form.desc_rnc.trim(),
        p_responsavel: form.responsavel.trim() || null,
        p_imagens: finalPaths,
        p_tags: selectedTagIds,
      });
      if (updateError) throw updateError;

      const removedPaths = originalPaths.filter((path) => !keptPaths.includes(path));
      if (removedPaths.length) {
        const { error: removeError } = await supabase.storage.from('rnc-imagens').remove(removedPaths);
        if (removeError) console.error('RNC salva, mas houve erro ao excluir imagens antigas:', removeError);
      }
      navigate('/rnc', { replace: true, state: { message: `RNC #${id} atualizada com sucesso.` } });
    } catch (submitError) {
      console.error(submitError);
      setError(submitError.message || 'Não foi possível atualizar a RNC.');
    } finally { setSaving(false); }
  };

  if (authLoading || !user || !canCreateRNC || loading) {
    return (
      <div className="rnc-editar-loading">
        <span className="rnc-editar-loading__spinner" />
        <strong>Carregando RNC</strong>
        <small>Consultando os dados da ocorrência.</small>
      </div>
    );
  }

  if (!form) return (
    <div className="rnc-editar-page">
      <RNCHeader onMenuOpen={() => setSidebarOpen(true)} />
      <RNCSideBar isOpen={isSidebarOpen} onClose={() => setSidebarOpen(false)} />
      <main className="rnc-editar-error-page">
        <div className="rnc-editar-error-page__icon">!</div>
        <span className="rnc-editar-eyebrow">EDIÇÃO DE OCORRÊNCIA</span>
        <h1>Não foi possível abrir esta RNC</h1>
        <p>{error || 'RNC não encontrada.'}</p>
        <button type="button" onClick={() => navigate('/rnc')}><span>←</span> Voltar para ocorrências</button>
      </main>
    </div>
  );

  return (
    <div className="rnc-editar-page">
      <RNCHeader onMenuOpen={() => setSidebarOpen(true)} />
      <RNCSideBar isOpen={isSidebarOpen} onClose={() => setSidebarOpen(false)} />

      <main className="rnc-editar-main">
        <section className="rnc-editar-heading">
          <div className="rnc-editar-heading__copy">
            <span className="rnc-editar-eyebrow">QUALIDADE AGRÍCOLA · EDIÇÃO</span>
            <h1>Editar RNC <em>#{id}</em></h1>
            <p>Atualize os dados, a classificação e as imagens desta ocorrência.</p>
          </div>
          <button type="button" className="rnc-editar-heading__back" onClick={() => navigate('/rnc')}>
            <span aria-hidden="true">←</span> Voltar
          </button>
        </section>

        <section className="rnc-editar-overview" aria-label="Resumo da edição">
          <div className="rnc-editar-overview__item">
            <span className="rnc-editar-overview__icon">#</span>
            <div><small>REGISTRO</small><strong>RNC #{id}</strong></div>
          </div>
          <span className="rnc-editar-overview__divider" />
          <div className="rnc-editar-overview__item">
            <span className="rnc-editar-overview__icon">▧</span>
            <div><small>IMAGENS</small><strong>{totalImages} de {MAX_IMAGES}</strong></div>
          </div>
          <span className="rnc-editar-overview__divider" />
          <div className="rnc-editar-overview__item">
            <span className="rnc-editar-overview__icon">◇</span>
            <div><small>CLASSIFICAÇÃO</small><strong>{selectedTagIds.length} tag(s)</strong></div>
          </div>
        </section>

        {error && (
          <div className="rnc-editar-error" role="alert">
            <span className="rnc-editar-error__icon">!</span>
            <span>{error}</span>
          </div>
        )}

        <form className="rnc-editar-form" onSubmit={handleSubmit}>
          <section className="rnc-editar-panel">
            <div className="rnc-editar-panel__head">
              <div className="rnc-editar-panel__title-group">
                <span className="rnc-editar-panel__index">01</span>
                <div><small>IDENTIFICAÇÃO</small><strong>Dados da ocorrência</strong></div>
              </div>
              <span className="rnc-editar-panel__badge">RNC #{id}</span>
            </div>

            <div className="rnc-editar-grid">
              <label>
                <span>Data da ocorrência</span>
                <input type="date" name="data_ocorrencia" value={form.data_ocorrencia} onChange={handleChange} />
              </label>

              <label>
                <span>Área</span>
                <select name="id_area" value={form.id_area} onChange={handleChange}>
                  <option value="">Selecione, se aplicável</option>
                  {areas.map((item) => <option key={item.id} value={item.id}>{item.area}</option>)}
                </select>
              </label>

              <label className="rnc-editar-field-search">
                <span>Campo</span>
                <div className={`rnc-editar-field-input${selectedField ? ' is-selected' : ''}`}>
                  <input
                    value={fieldSearch}
                    onChange={(event) => handleFieldSearch(event.target.value)}
                    onFocus={() => setShowFieldOptions(true)}
                    placeholder="Digite o código ou nome do campo"
                    autoComplete="off"
                  />
                  {fieldSearch && <button type="button" onClick={clearField} aria-label="Limpar campo">×</button>}
                </div>
                {showFieldOptions && fieldSearch.trim() && !selectedField && (
                  <div className="rnc-editar-field-options">
                    {searchingFields ? <div className="rnc-editar-field-empty">Pesquisando campos...</div> : fieldOptions.length ? fieldOptions.map((item) => (
                      <button type="button" key={item.cod_campo} onClick={() => selectField(item)}>
                        <strong>{item.cod_campo}</strong><span>{item.campo}</span>{item.setor && <small>{item.setor}</small>}
                      </button>
                    )) : <div className="rnc-editar-field-empty">Nenhum campo encontrado.</div>}
                  </div>
                )}
                {selectedField && <small className="rnc-editar-field-confirmation">✓ Campo selecionado</small>}
              </label>

              <label>
                <span>Responsável</span>
                <input name="responsavel" value={form.responsavel} onChange={handleChange} maxLength={150} placeholder="Pessoa, equipe ou área responsável" />
              </label>
            </div>
          </section>

          <section className="rnc-editar-panel">
            <div className="rnc-editar-panel__head">
              <div className="rnc-editar-panel__title-group">
                <span className="rnc-editar-panel__index">02</span>
                <div><small>CLASSIFICAÇÃO</small><strong>Tags da ocorrência</strong></div>
              </div>
              <span className="rnc-editar-panel__badge is-green">{selectedTagIds.length} selecionada(s)</span>
            </div>

            <div className="rnc-editar-tags-summary">
              <div className="rnc-editar-tags-summary__content">
                {selectedTags.length === 0 ? (
                  <div className="rnc-editar-tags-summary__empty">
                    <span className="rnc-editar-tags-summary__empty-icon">◇</span>
                    <div>
                      <strong>Nenhuma tag adicionada</strong>
                      <span>Classifique esta ocorrência para facilitar sua identificação e consulta.</span>
                    </div>
                  </div>
                ) : (
                  <div className="rnc-editar-tags-summary__selected">
                    {selectedTags.map((tag) => (
                      <button
                        type="button"
                        key={tag.id}
                        style={{ '--tag-color': tag.cor || '#64748B' }}
                        onClick={() => toggleTag(tag.id)}
                        title={`Remover tag ${tag.nome}`}
                      >
                        <i /><span>{tag.nome}</span><b>×</b>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <button type="button" className="rnc-editar-tags-summary__add" onClick={openTagModal}>
                <span aria-hidden="true">+</span>{selectedTags.length ? 'Gerenciar tags' : 'Adicionar tags'}
              </button>
            </div>
          </section>

          <section className="rnc-editar-panel">
            <div className="rnc-editar-panel__head">
              <div className="rnc-editar-panel__title-group">
                <span className="rnc-editar-panel__index">03</span>
                <div><small>RELATO</small><strong>Descrição da não conformidade</strong></div>
              </div>
              <span className="rnc-editar-panel__badge is-required">Obrigatório</span>
            </div>

            <label className="rnc-editar-description">
              <span>Descreva o que foi identificado na ocorrência</span>
              <textarea
                name="desc_rnc"
                value={form.desc_rnc}
                onChange={handleChange}
                minLength={5}
                maxLength={2000}
                placeholder="Descreva a não conformidade encontrada, incluindo as informações relevantes para sua identificação..."
                required
              />
              <div className="rnc-editar-description__meta">
                <small>Utilize uma descrição objetiva e clara.</small>
                <small className={form.desc_rnc.length >= 1900 ? 'is-limit' : ''}>{form.desc_rnc.length}/2000 caracteres</small>
              </div>
            </label>
          </section>

          <section className="rnc-editar-panel">
            <div className="rnc-editar-panel__head">
              <div className="rnc-editar-panel__title-group">
                <span className="rnc-editar-panel__index">04</span>
                <div><small>EVIDÊNCIAS</small><strong>Imagens da ocorrência</strong></div>
              </div>
              <span className="rnc-editar-panel__badge">{totalImages}/{MAX_IMAGES} imagens</span>
            </div>

            <div className="rnc-editar-images">
              <div className="rnc-editar-images__intro">
                <div>
                  <strong>Fotos anexadas</strong>
                  <span>Remova imagens antigas ou adicione novas evidências. O limite é de 3 fotos.</span>
                </div>
                <div className="rnc-editar-images__counts">
                  <span><i className="is-current" /> {keptPaths.length} atual(is)</span>
                  <span><i className="is-new" /> {newImages.length} nova(s)</span>
                </div>
              </div>

              {totalImages === 0 ? (
                <div className="rnc-editar-no-images">
                  <span className="rnc-editar-no-images__icon">▧</span>
                  <strong>Nenhuma imagem anexada</strong>
                  <small>Adicione fotos para documentar a ocorrência.</small>
                </div>
              ) : (
                <div className="rnc-editar-image-grid">
                  {keptPaths.map((path, index) => (
                    <div className="rnc-editar-image" key={path}>
                      <img src={imageUrl(path)} alt={`Imagem atual ${index + 1} da RNC ${id}`} loading="lazy" />
                      <span className="rnc-editar-image__badge">Atual</span>
                      <button type="button" onClick={() => setKeptPaths((current) => current.filter((item) => item !== path))} disabled={saving}>
                        <span aria-hidden="true">×</span> Remover
                      </button>
                    </div>
                  ))}
                  {newImages.map((item, index) => (
                    <div className="rnc-editar-image is-new" key={item.preview}>
                      <img src={item.preview} alt={`Nova imagem ${index + 1} da RNC ${id}`} />
                      <span className="rnc-editar-image__badge is-new">Nova</span>
                      <button type="button" onClick={() => removeNewImage(index)} disabled={saving}>
                        <span aria-hidden="true">×</span> Remover
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {totalImages < MAX_IMAGES && (
                <label className="rnc-editar-upload">
                  <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={handleImages} disabled={saving} />
                  <span className="rnc-editar-upload__icon">+</span>
                  <strong>Adicionar imagens</strong>
                  <small>JPG, PNG ou WebP · até 12 MB por arquivo</small>
                  <span className="rnc-editar-upload__action">Selecionar arquivos</span>
                </label>
              )}
            </div>
          </section>

          <section className="rnc-editar-review">
            <div className="rnc-editar-review__user">
              <span className="rnc-editar-review__icon">✓</span>
              <div><small>ALTERAÇÃO REALIZADA POR</small><strong>{user.nick || 'Usuário conectado'}</strong></div>
            </div>
            <div className="rnc-editar-actions">
              <button type="button" className="is-secondary" onClick={() => navigate('/rnc')} disabled={saving}>Cancelar</button>
              <button type="submit" className="is-primary" disabled={saving}>
                {saving ? <><span className="rnc-editar-button-spinner" /> Compactando e salvando...</> : <><span aria-hidden="true">✓</span> Salvar alterações</>}
              </button>
            </div>
          </section>
        </form>
      </main>

      {isTagModalOpen && (
        <div className="rnc-editar-tag-modal" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeTagModal(); }}>
          <section className="rnc-editar-tag-modal__dialog" role="dialog" aria-modal="true" aria-labelledby="rnc-tag-modal-title">
            <header className="rnc-editar-tag-modal__head">
              <div>
                <span>CLASSIFICAÇÃO DA OCORRÊNCIA</span>
                <h2 id="rnc-tag-modal-title">Gerenciar tags</h2>
                <p>Selecione as classificações que devem permanecer nesta RNC.</p>
              </div>
              <button type="button" onClick={closeTagModal} aria-label="Fechar modal">×</button>
            </header>

            <div className="rnc-editar-tag-modal__search">
              <label htmlFor="rnc-editar-tag-search">Buscar classificação</label>
              <div>
                <input
                  id="rnc-editar-tag-search"
                  ref={tagSearchRef}
                  type="search"
                  value={tagSearch}
                  onChange={(event) => setTagSearch(event.target.value)}
                  placeholder="Digite o nome da tag..."
                  aria-label="Buscar tag"
                />
                <span>{filteredTags.length} encontrada(s)</span>
              </div>
            </div>

            <div className="rnc-editar-tag-modal__body">
              {filteredTags.length ? (
                <div className="rnc-editar-tag-modal__grid">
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
                        <i /><span>{tag.nome}</span>
                        {tag.status === 'inativo' && <small>Inativa</small>}
                        <b>{selected ? '✓' : '+'}</b>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="rnc-editar-tag-modal__empty">Nenhuma tag corresponde à busca.</div>
              )}
            </div>

            <footer className="rnc-editar-tag-modal__footer">
              <div><strong>{selectedTagIds.length}</strong><span>tag(s) selecionada(s)</span></div>
              <div>
                {selectedTagIds.length > 0 && <button type="button" className="is-clear" onClick={() => setSelectedTagIds([])}>Limpar seleção</button>}
                <button type="button" className="is-confirm" onClick={closeTagModal}>Concluir</button>
              </div>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
};

export default RNCEditar;
