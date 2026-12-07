import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabaseClient';
import { useRNCAuth } from '../../lib/RNCAuthContext';
import RNCHeader from '../../components/RNC/RNCHeader';
import RNCSideBar from '../../components/RNC/RNCSideBar';
import RNCHomeModal from './RNCHomeModal';
import './RNCHome.css';

const STATUS = {
  PENDENTE: 'PENDENTE',
  ANDAMENTO: 'ANDAMENTO',
  CONCLUIDO: 'CONCLUIDO',
  CONCLUIDO_ATRASO: 'CONCLUIDO_ATRASO',
  ATRASADO: 'ATRASADO',
};

const STATUS_LABELS = {
  PENDENTE: 'Pendente',
  ANDAMENTO: 'Andamento',
  CONCLUIDO: 'Concluído',
  CONCLUIDO_ATRASO: 'Concluído com atraso',
  ATRASADO: 'Atrasado',
};

const EMPTY_FILTERS = {
  id: '',
  campo: '',
  area: '',
  descricao: '',
  showCompleted: false,
};

const CLOSED_STATUS = new Set([STATUS.CONCLUIDO, STATUS.CONCLUIDO_ATRASO]);

const toArray = (value) => {
  if (Array.isArray(value)) return value;
  if (value == null || value === '' || value === '[]' || value === '{}') return [];
  if (typeof value === 'number') return [value];
  if (typeof value !== 'string') return [];

  const text = value.trim();
  if (!text) return [];

  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return text.startsWith('{') && text.endsWith('}')
      ? text.slice(1, -1).split(',').map((item) => item.replace(/^"|"$/g, '').trim()).filter(Boolean)
      : [text];
  }
};

const getPlanStatus = (plan) => plan?.status || (plan ? STATUS.ANDAMENTO : STATUS.PENDENTE);

const getPlanProgress = (plan) => {
  const total = Number(plan?.total_acoes || plan?.acoes?.length || 0);
  const completed = Number(
    plan?.acoes_concluidas || plan?.acoes?.filter((action) => CLOSED_STATUS.has(String(action?.status || '').toUpperCase()) || Boolean(action?.dt_conclusao)).length || 0
  );
  const percent = total > 0 ? Math.round((completed / total) * 100) : 0;

  return {
    total,
    completed,
    percent,
    tone: percent === 100 ? 'green' : percent >= 90 ? 'yellow' : 'red',
  };
};

const RNCHome = () => {
  const navigate = useNavigate();
  const { user, canCreateRNC, isAdmin } = useRNCAuth();

  const [isSidebarOpen, setSidebarOpen] = useState(false);
  const [records, setRecords] = useState([]);
  const [tagCatalog, setTagCatalog] = useState([]);
  const [areaCatalog, setAreaCatalog] = useState([]);
  const [selected, setSelected] = useState(null);
  const [modalLoading, setModalLoading] = useState(false);
  const [modalError, setModalError] = useState('');
  const [zoomImage, setZoomImage] = useState(null);
  const [loading, setLoading] = useState(true);
  const [deletingPlan, setDeletingPlan] = useState(false);
  const [error, setError] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState(null);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [tagModalOpen, setTagModalOpen] = useState(false);
  const [tagSearch, setTagSearch] = useState('');
  const [selectedTagIds, setSelectedTagIds] = useState([]);

  const loadRecords = async () => {
    setLoading(true);
    setError('');

    const [recordsResult, plansResult, tagsResult, areasResult] = await Promise.all([
      supabase.rpc('rnc_listar_registros_publico'),
      supabase.rpc('rnc_listar_planos_publico'),
      supabase.rpc('rnc_listar_tags_publico'),
      supabase.from('tb_r_areas').select('id,area,status').eq('status', 'ativo').order('area'),
    ]);

    if (recordsResult.error) {
      setError('Não foi possível carregar as ocorrências.');
      setRecords([]);
    } else {
      const plans = new Map();

      (plansResult.data || []).forEach((plan) => {
        if (!plans.has(Number(plan.id_rnc))) plans.set(Number(plan.id_rnc), plan);
      });

      setRecords(
        (recordsResult.data || [])
          .map((item) => {
            const plano = plans.get(Number(item.id)) || null;

            return {
              ...item,
              tags: toArray(item.tags_detalhes).length ? toArray(item.tags_detalhes) : toArray(item.tags),
              plano,
              status_rnc: getPlanStatus(plano),
            };
          })
          .sort(
            (a, b) =>
              new Date(b.data_criacao || b.data_ocorrencia || 0) -
                new Date(a.data_criacao || a.data_ocorrencia || 0) ||
              Number(b.id) - Number(a.id)
          )
      );

      if (plansResult.error) {
        setError('As ocorrências foram carregadas, mas os planos de ação não puderam ser consultados.');
      }
    }

    if (tagsResult.error) {
      setError((current) => current || 'Não foi possível carregar o catálogo de tags.');
    }

    setTagCatalog(tagsResult.data || []);
    setAreaCatalog(areasResult.data || []);
    setLoading(false);
  };

  useEffect(() => {
    loadRecords();
  }, []);

  useEffect(() => {
    const close = (event) => {
      if (event.key !== 'Escape') return;
      if (zoomImage) setZoomImage(null);
      else if (tagModalOpen) setTagModalOpen(false);
      else setSelected(null);
    };

    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [zoomImage, tagModalOpen]);

  const normalizeTags = (item) => {
    const detailed = toArray(item?.tags_detalhes);
    const raw = toArray(item?.tags);
    const value = detailed.length ? detailed : raw;

    return value
      .map((tag) => {
        const isObject = tag && typeof tag === 'object' && !Array.isArray(tag);
        const rawId = isObject ? (tag.id ?? tag.tag_id ?? tag.tag) : tag;
        const id = Number(String(rawId ?? '').trim());

        if (!Number.isFinite(id)) return null;

        const catalogTag = tagCatalog.find((entry) => Number(entry.id) === id);

        return {
          id,
          nome: (isObject && (tag.nome || tag.tag_nome)) || catalogTag?.nome || `Tag #${id}`,
          cor: (isObject && tag.cor) || catalogTag?.cor || '#64748B',
        };
      })
      .filter(Boolean)
      .filter((tag, index, list) => list.findIndex((entry) => entry.id === tag.id) === index)
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' }));
  };

  const statusCounts = useMemo(
    () =>
      records.reduce(
        (acc, item) => {
          if (CLOSED_STATUS.has(item.status_rnc)) acc.CONCLUIDO += 1;
          else acc[item.status_rnc] = (acc[item.status_rnc] || 0) + 1;
          return acc;
        },
        { PENDENTE: 0, ANDAMENTO: 0, CONCLUIDO: 0, ATRASADO: 0 }
      ),
    [records]
  );

  const filtered = useMemo(
    () =>
      records.filter((item) => {
        const completed = CLOSED_STATUS.has(item.status_rnc);

        if (!filters.showCompleted && !statusFilter && completed) return false;
        if (statusFilter === STATUS.CONCLUIDO && !completed) return false;
        if (statusFilter && statusFilter !== STATUS.CONCLUIDO && item.status_rnc !== statusFilter) return false;

        const tags = normalizeTags(item);

        return (
          (!filters.id || String(item.id).includes(filters.id.trim().replace('#', ''))) &&
          (!filters.campo ||
            String(item.campo || '').toLocaleLowerCase('pt-BR').includes(filters.campo.trim().toLocaleLowerCase('pt-BR'))) &&
          (!filters.area || String(item.id_area) === filters.area) &&
          (selectedTagIds.length === 0 ||
            selectedTagIds.every((id) => tags.some((tag) => Number(tag.id) === Number(id)))) &&
          (!filters.descricao ||
            String(item.desc_rnc || '')
              .toLocaleLowerCase('pt-BR')
              .includes(filters.descricao.trim().toLocaleLowerCase('pt-BR')))
        );
      }),
    [records, filters, statusFilter, tagCatalog, selectedTagIds]
  );

  const filteredTags = useMemo(() => {
    const term = tagSearch.trim().toLocaleLowerCase('pt-BR');
    return tagCatalog.filter((tag) => !term || String(tag.nome || '').toLocaleLowerCase('pt-BR').includes(term));
  }, [tagCatalog, tagSearch]);

  const activeFilters =
    [filters.id, filters.campo, filters.area, filters.descricao].filter(Boolean).length +
    selectedTagIds.length +
    (filters.showCompleted ? 1 : 0);

  const imageUrl = (path) => supabase.storage.from('rnc-imagens').getPublicUrl(path).data.publicUrl;

  const formatDate = (value, time = false) => {
    if (!value) return 'Não informada';

    const date = new Date(String(value).length === 10 ? `${value}T12:00:00` : value);
    if (Number.isNaN(date.getTime())) return value;

    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      ...(time ? { hour: '2-digit', minute: '2-digit' } : {}),
    }).format(date);
  };

  const renderStatus = (status) => (
    <span className={`rnc-status rnc-status--${String(status || STATUS.PENDENTE).toLowerCase()}`}>
      {STATUS_LABELS[status] || status}
    </span>
  );

  const renderTags = (item, compact = false) => {
    const tags = normalizeTags(item);
    const visible = compact ? tags.slice(0, 3) : tags;
    const remaining = tags.length - visible.length;

    if (!tags.length) {
      return compact ? <span className="rnc-home__no-tags">Sem tags</span> : null;
    }

    return (
      <div className={`rnc-home__tags${compact ? ' is-compact' : ''}`}>
        {visible.map((tag) => (
          <span key={tag.id} style={{ '--tag-color': tag.cor }}>
            {tag.nome}
          </span>
        ))}
        {remaining > 0 && <span className="rnc-home__tags-more">+{remaining}</span>}
      </div>
    );
  };

  const openRecord = async (item) => {
    setSelected(item);
    setModalError('');

    if (!item.plano) return;

    if (!user?.id) {
      setModalError('Entre no sistema para consultar todas as ações deste plano.');
      return;
    }

    setModalLoading(true);

    const { data, error: detailError } = await supabase.rpc('rnc_obter_plano_completo', {
      p_usuario_id: Number(user.id),
      p_rnc_id: Number(item.id),
    });

    if (detailError) {
      setModalError(detailError.message || 'Não foi possível carregar as ações do plano.');
    } else {
      let completePlan = typeof data === 'string' ? JSON.parse(data) : data;
      if (Array.isArray(completePlan)) completePlan = completePlan[0] || null;

      const updated = { ...item, plano: completePlan, status_rnc: getPlanStatus(completePlan) };

      setSelected(updated);
      setRecords((current) =>
        current.map((record) =>
          Number(record.id) === Number(item.id)
            ? {
                ...record,
                plano: { ...record.plano, ...completePlan },
                status_rnc: getPlanStatus(completePlan),
              }
            : record
        )
      );
    }

    setModalLoading(false);
  };

  const toggleTag = (id) => {
    const value = Number(id);
    setSelectedTagIds((current) =>
      current.includes(value) ? current.filter((item) => item !== value) : [...current, value]
    );
  };

  const toggleStatusFilter = (status) => {
    setStatusFilter((current) => (current === status ? null : status));
    if (status === STATUS.CONCLUIDO) setFilters((current) => ({ ...current, showCompleted: true }));
  };

  const clearFilters = () => {
    setStatusFilter(null);
    setFilters(EMPTY_FILTERS);
    setSelectedTagIds([]);
    setTagSearch('');
  };

  const handleRespond = () => {
    if (!user) return navigate('/rnc/login');
    navigate(`/rnc/plano-acao?rnc=${selected.id}`, { state: { rnc: selected } });
  };

  const handleConcludeActions = () =>
    user && selected?.plano &&
    navigate(`/rnc/concluir?rnc=${selected.id}&plano=${selected.plano.id}`, { state: { rnc: selected } });

  const handleDeletePlan = async () => {
    if (!user || !isAdmin || !selected?.plano || deletingPlan) return;
    if (!window.confirm(`Excluir o plano de ação #${selected.plano.id} da RNC #${selected.id}?`)) return;

    setDeletingPlan(true);

    const { error: deleteError } = await supabase.rpc('rnc_excluir_plano_acao', {
      p_usuario_id: Number(user.id),
      p_plano_id: Number(selected.plano.id),
    });

    if (deleteError) {
      setError(deleteError.message || 'Não foi possível excluir o plano.');
    } else {
      setSelected(null);
      await loadRecords();
    }

    setDeletingPlan(false);
  };

  return (
    <div className="rnc-home">
      <RNCHeader onMenuOpen={() => setSidebarOpen(true)} />
      <RNCSideBar isOpen={isSidebarOpen} onClose={() => setSidebarOpen(false)} />

      <main className="rnc-home__main">
        <section className="rnc-home__welcome">
          <div>
            <span className="rnc-home__eyebrow">QUALIDADE AGRÍCOLA</span>
            <h1>Relatórios de Não Conformidade</h1>
            <p>Acompanhamento e tratativa das ocorrências registradas.</p>
          </div>
          {canCreateRNC && (
            <button type="button" className="rnc-home__new" onClick={() => navigate('/rnc/nova')}>
              <span aria-hidden="true">+</span> Nova RNC
            </button>
          )}
        </section>

        <section className="rnc-home__status-cards" aria-label="Resumo das ocorrências por status">
          {[
            [STATUS.PENDENTE, 'Pendentes', statusCounts.PENDENTE],
            [STATUS.ANDAMENTO, 'Em andamento', statusCounts.ANDAMENTO],
            [STATUS.CONCLUIDO, 'Concluídos', statusCounts.CONCLUIDO],
            [STATUS.ATRASADO, 'Atrasados', statusCounts.ATRASADO],
          ].map(([status, label, count]) => (
            <button
              type="button"
              key={status}
              className={`rnc-home__status-card rnc-home__status-card--${status.toLowerCase()} ${
                statusFilter === status ? 'is-active' : ''
              }`}
              onClick={() => toggleStatusFilter(status)}
              aria-pressed={statusFilter === status}
            >
              <span>{label}</span>
              <strong>{count}</strong>
              <small>{statusFilter === status ? 'FILTRO ATIVO' : ' '}</small>
            </button>
          ))}
        </section>

        <section className={`rnc-home__filters${filtersOpen ? ' is-open' : ''}`}>
          <button
            type="button"
            className="rnc-home__filters-toggle"
            onClick={() => setFiltersOpen((value) => !value)}
            aria-expanded={filtersOpen}
          >
            <span className="rnc-home__filters-heading">
              <strong>Filtros da lista</strong>
              <small>
                {activeFilters
                  ? `${activeFilters} filtro(s) aplicado(s)`
                  : 'Refine por RNC, campo, área, tags ou descrição'}
              </small>
            </span>
            <span className="rnc-home__filters-indicator" aria-hidden="true">
              {filtersOpen ? '−' : '+'}
            </span>
          </button>

          {filtersOpen && (
            <div className="rnc-home__filters-panel">
              <label>
                <span>Número da RNC</span>
                <input
                  value={filters.id}
                  onChange={(event) => setFilters({ ...filters, id: event.target.value })}
                  placeholder="Ex.: 125"
                />
              </label>

              <label>
                <span>Campo</span>
                <input
                  value={filters.campo}
                  onChange={(event) => setFilters({ ...filters, campo: event.target.value })}
                  placeholder="Nome do campo"
                />
              </label>

              <label>
                <span>Área</span>
                <select
                  value={filters.area}
                  onChange={(event) => setFilters({ ...filters, area: event.target.value })}
                >
                  <option value="">Todas as áreas</option>
                  {areaCatalog.map((area) => (
                    <option key={area.id} value={area.id}>
                      {area.area}
                    </option>
                  ))}
                </select>
              </label>

              <div className="rnc-home__tag-filter">
                <span>Tags</span>
                <button type="button" onClick={() => setTagModalOpen(true)}>
                  <strong>
                    {selectedTagIds.length ? `${selectedTagIds.length} selecionada(s)` : 'Selecionar tags'}
                  </strong>
                  <b aria-hidden="true">+</b>
                </button>
              </div>

              <label className="rnc-home__filter-description">
                <span>Descrição da ocorrência</span>
                <input
                  value={filters.descricao}
                  onChange={(event) => setFilters({ ...filters, descricao: event.target.value })}
                  placeholder="Digite um trecho da descrição"
                />
              </label>

              <label className="rnc-home__filter-check">
                <input
                  type="checkbox"
                  checked={filters.showCompleted}
                  onChange={(event) => setFilters({ ...filters, showCompleted: event.target.checked })}
                />
                <span>Exibir RNCs concluídas</span>
              </label>

              <button type="button" className="rnc-home__filters-clear" onClick={clearFilters}>
                Limpar filtros
              </button>
            </div>
          )}
        </section>

        <section className="rnc-home__records">
          <div className="rnc-home__records-head">
            <div>
              <span className="rnc-home__records-eyebrow">REGISTROS</span>
              <h2>Ocorrências</h2>
              <p>{filtered.length} de {records.length} registros encontrados</p>
            </div>
            <button type="button" className="rnc-home__refresh" onClick={loadRecords} disabled={loading}>
              <span aria-hidden="true">↻</span>
              {loading ? 'Carregando...' : 'Atualizar'}
            </button>
          </div>

          {error && <div className="rnc-home__error" role="alert">{error}</div>}

          {loading ? (
            <div className="rnc-home__empty">
              <span className="rnc-home__empty-icon" aria-hidden="true">…</span>
              <strong>Carregando ocorrências</strong>
              <small>As informações estão sendo consultadas.</small>
            </div>
          ) : filtered.length === 0 ? (
            <div className="rnc-home__empty">
              <span className="rnc-home__empty-icon" aria-hidden="true">⌕</span>
              <strong>Nenhuma ocorrência encontrada</strong>
              <small>Altere os filtros ou atualize a lista para tentar novamente.</small>
            </div>
          ) : (
            <div className="rnc-home__table-wrap">
              <div className="rnc-home__table-head">
                <span>RNC</span>
                <span>Foto</span>
                <span>Campo / Tags</span>
                <span>Área</span>
                <span>Ocorrência</span>
                <span>Data de abertura</span>
                <span>Status</span>
              </div>

              <div className="rnc-home__table-body">
                {filtered.map((item) => {
                  const progress = getPlanProgress(item.plano);
                  const statusClass = String(item.status_rnc || STATUS.PENDENTE).toLowerCase();

                  return (
                    <button
                      type="button"
                      className={`rnc-home__table-row is-${statusClass}`}
                      key={item.id}
                      onClick={() => openRecord(item)}
                      aria-label={`Abrir RNC ${item.id}, ${item.campo || 'campo não informado'}`}
                    >
                      <span className="rnc-home__cell rnc-home__cell--number">
                        <strong>#{item.id}</strong>
                      </span>

                      <span className="rnc-home__cell rnc-home__cell--photo">
                        {item.imagens?.[0] ? (
                          <img src={imageUrl(item.imagens[0])} alt={`RNC ${item.id}`} loading="lazy" />
                        ) : (
                          <i>SEM FOTO</i>
                        )}
                      </span>

                      <span className="rnc-home__cell rnc-home__cell--field">
                        <strong>{String(item.campo || 'CAMPO NÃO INFORMADO').toUpperCase()}</strong>
                        {item.area && <small>{String(item.area).toUpperCase()}</small>}
                        <div className="rnc-home__field-tags">{renderTags(item, true)}</div>
                      </span>

                      <span className="rnc-home__cell rnc-home__cell--area">
                        {String(item.area || '—').toUpperCase()}
                      </span>

                      <span className="rnc-home__cell rnc-home__cell--occurrence">
                        <strong>{String(item.desc_rnc || 'SEM DESCRIÇÃO').toUpperCase()}</strong>
                      </span>

                      <span className="rnc-home__cell rnc-home__cell--date">
                        {formatDate(item.data_ocorrencia)}
                      </span>

                      <span className="rnc-home__cell rnc-home__cell--status">
                        {renderStatus(item.status_rnc)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      </main>

      <RNCHomeModal
        selected={selected}
        modalLoading={modalLoading}
        modalError={modalError}
        user={user}
        isAdmin={isAdmin}
        canCreateRNC={canCreateRNC}
        deletingPlan={deletingPlan}
        onClose={() => {
          setSelected(null);
          setModalError('');
        }}
        onReport={() => navigate(`/rnc/relatorios?rnc=${selected.id}`, { state: { rnc: selected } })}
        onRespond={handleRespond}
        onConcludeActions={handleConcludeActions}
        onDeletePlan={handleDeletePlan}
        onEdit={() => navigate(`/rnc/editar/${selected.id}`)}
        onZoomImage={setZoomImage}
        imageUrl={imageUrl}
        formatDate={formatDate}
        renderStatus={renderStatus}
        renderTags={renderTags}
        normalizeTags={normalizeTags}
      />

      {tagModalOpen && (
        <div
          className="rnc-home__tag-modal"
          onMouseDown={(event) => event.target === event.currentTarget && setTagModalOpen(false)}
        >
          <section className="rnc-home__tag-dialog">
            <header>
              <div>
                <span>CLASSIFICAÇÃO</span>
                <h2>Selecionar tags</h2>
                <p>Escolha uma ou mais classificações para refinar a lista.</p>
              </div>
              <button type="button" onClick={() => setTagModalOpen(false)} aria-label="Fechar seleção de tags">
                ×
              </button>
            </header>

            <div className="rnc-home__tag-toolbar">
              <label>
                <span>Buscar tag</span>
                <input
                  value={tagSearch}
                  onChange={(event) => setTagSearch(event.target.value)}
                  placeholder="Digite o nome da tag..."
                />
              </label>
              <div>
                <strong>{selectedTagIds.length}</strong>
                <span>selecionada(s)</span>
              </div>
            </div>

            {selectedTagIds.length > 0 && (
              <div className="rnc-home__tag-selected">
                {selectedTagIds.map((id) => {
                  const tag = tagCatalog.find((item) => Number(item.id) === Number(id));
                  return tag ? (
                    <button
                      type="button"
                      key={id}
                      style={{ '--tag-color': tag.cor || '#64748B' }}
                      onClick={() => toggleTag(id)}
                    >
                      {tag.nome}<b>×</b>
                    </button>
                  ) : null;
                })}
              </div>
            )}

            <div className="rnc-home__tag-grid">
              {filteredTags.length ? (
                filteredTags.map((tag) => {
                  const active = selectedTagIds.includes(Number(tag.id));

                  return (
                    <button
                      type="button"
                      key={tag.id}
                      className={active ? 'is-selected' : ''}
                      style={{ '--tag-color': tag.cor || '#64748B' }}
                      onClick={() => toggleTag(tag.id)}
                    >
                      <i />
                      <span>{tag.nome}</span>
                      <b>{active ? '✓' : '+'}</b>
                    </button>
                  );
                })
              ) : (
                <div className="rnc-home__tag-empty">Nenhuma tag encontrada.</div>
              )}
            </div>

            <footer>
              <button
                type="button"
                className="is-clear"
                onClick={() => {
                  setSelectedTagIds([]);
                  setTagSearch('');
                }}
              >
                Limpar seleção
              </button>
              <button type="button" className="is-confirm" onClick={() => setTagModalOpen(false)}>
                Aplicar filtro
              </button>
            </footer>
          </section>
        </div>
      )}

      {zoomImage && (
        <div className="rnc-lightbox" onClick={() => setZoomImage(null)}>
          <button type="button" aria-label="Fechar imagem ampliada">×</button>
          <img src={zoomImage} alt="Imagem ampliada da RNC" />
        </div>
      )}
    </div>
  );
};

export default RNCHome;
