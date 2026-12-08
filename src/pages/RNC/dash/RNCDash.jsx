import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../../../lib/supabaseClient';
import RNCHeader from '../../../components/RNC/RNCHeader';
import RNCSideBar from '../../../components/RNC/RNCSideBar';
import { useRNCAuth } from '../../../lib/RNCAuthContext';
import './RNCDash.css';

const STATUS = {
  PENDENTE: 'PENDENTE',
  ANDAMENTO: 'ANDAMENTO',
  CONCLUIDO: 'CONCLUIDO',
  CONCLUIDO_ATRASO: 'CONCLUIDO_ATRASO',
  ATRASADO: 'ATRASADO',
};

const STATUS_LABELS = {
  PENDENTE: 'PENDENTE',
  ANDAMENTO: 'EM ANDAMENTO',
  CONCLUIDO: 'CONCLUÍDO',
  CONCLUIDO_ATRASO: 'CONCLUÍDO COM ATRASO',
  ATRASADO: 'ATRASADO',
};

const CLOSED_STATUS = new Set([STATUS.CONCLUIDO, STATUS.CONCLUIDO_ATRASO]);
const EMPTY_FILTERS = { id: '', campo: '', area: '', descricao: '' };
const VALID_STATUS = new Set(Object.values(STATUS));

const upper = (value, fallback = 'NÃO INFORMADO') =>
  String(value == null || value === '' ? fallback : value).toLocaleUpperCase('pt-BR');

const normalizedStatus = (value) => String(value || '').trim().toUpperCase();
const getStatusLabel = (status) => STATUS_LABELS[normalizedStatus(status)] || upper(status);
const statusFilterKey = (status) =>
  CLOSED_STATUS.has(normalizedStatus(status)) ? STATUS.CONCLUIDO : normalizedStatus(status);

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
    if (text.startsWith('{') && text.endsWith('}')) {
      return text.slice(1, -1)
        .split(',')
        .map((item) => item.replace(/^"|"$/g, '').trim())
        .filter(Boolean);
    }
    return [text];
  }
};

const dateOnly = (value) => (value ? String(value).slice(0, 10) : '');

const brasiliaIso = (value = new Date()) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(value);

const daysBetween = (fromDate, toDate) => {
  if (!fromDate || !toDate) return null;
  const from = new Date(`${fromDate}T12:00:00`);
  const to = new Date(`${toDate}T12:00:00`);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return null;
  return Math.round((to - from) / 86400000);
};

// Converte a data/hora da última atualização para o dia-calendário de Brasília.
const getDaysSinceUpdate = (value) => {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;

  const updateDay = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);

  return daysBetween(updateDay, brasiliaIso());
};

const formatDaysSinceUpdate = (days) => {
  if (days == null) return 'NÃO INFORMADA';
  if (days < 0) return 'DATA FUTURA';
  if (days === 0) return 'HOJE';
  return `HÁ ${days} ${days === 1 ? 'DIA' : 'DIAS'}`;
};

const isActionClosed = (action) =>
  CLOSED_STATUS.has(normalizedStatus(action?.status)) || Boolean(action?.dt_conclusao);

const getActionDeadline = (action) => {
  const status = normalizedStatus(action?.status || STATUS.ANDAMENTO);
  const dueDate = dateOnly(action?.quando);

  if (status === STATUS.CONCLUIDO_ATRASO) return { text: 'CONCLUÍDA COM ATRASO', tone: 'red' };
  if (status === STATUS.CONCLUIDO) return { text: 'CONCLUÍDA NO PRAZO', tone: 'green' };
  if (!dueDate) return { text: 'PRAZO NÃO INFORMADO', tone: 'neutral' };

  const days = daysBetween(brasiliaIso(), dueDate);
  if (days === null) return { text: 'PRAZO INVÁLIDO', tone: 'neutral' };
  if (status === STATUS.ATRASADO || days < 0) {
    return { text: `${Math.max(1, Math.abs(days))} DIA(S) EM ATRASO`, tone: 'red' };
  }
  if (days === 0) return { text: 'VENCE HOJE', tone: 'yellow' };
  return { text: `${days} DIA(S) RESTANTE(S)`, tone: days <= 3 ? 'yellow' : 'blue' };
};

const getPlanStatus = (plan) => {
  if (!plan) return STATUS.PENDENTE;

  const storedStatus = normalizedStatus(plan.status);
  const actions = Array.isArray(plan.acoes) ? plan.acoes : [];

  if (CLOSED_STATUS.has(storedStatus)) return storedStatus;
  if (storedStatus === STATUS.PENDENTE || storedStatus === STATUS.ATRASADO) return storedStatus;

  if (actions.some((action) =>
    !isActionClosed(action) && getActionDeadline(action).tone === 'red'
  )) return STATUS.ATRASADO;

  if (VALID_STATUS.has(storedStatus)) return storedStatus;

  if (actions.length && actions.every(isActionClosed)) {
    return actions.some((action) => normalizedStatus(action.status) === STATUS.CONCLUIDO_ATRASO)
      ? STATUS.CONCLUIDO_ATRASO
      : STATUS.CONCLUIDO;
  }

  return plan.dt_conclusao ? STATUS.CONCLUIDO : STATUS.ANDAMENTO;
};

const getActionConclusion = (action) => {
  const images = toArray(action?.imagens_conclusao ?? action?.imagensConclusao)
    .filter((path) => typeof path === 'string' && path.trim());
  const description =
    action?.desc_conclusao ?? action?.descricao_conclusao ?? action?.detalhamento_conclusao ?? '';
  const date = action?.dt_conclusao ?? action?.data_conclusao ?? null;
  const userName =
    action?.usuario_conclusao ?? action?.nome_usuario_conclusao ?? action?.user_conclusao ?? '';
  const userId = action?.id_user_conclusao ?? action?.usuario_id_conclusao ?? null;

  return {
    images,
    description: String(description || '').trim(),
    date,
    userName: String(userName || '').trim(),
    userId,
    isCompleted: isActionClosed(action) || Boolean(date),
  };
};

const normalizeSearch = (value) => String(value || '').trim().toLocaleLowerCase('pt-BR');

const RNCStatus = ({ status }) => (
  <span className={`rnc-dash__status is-${normalizedStatus(status).toLowerCase()}`}>
    {getStatusLabel(status)}
  </span>
);

const RNCDash = () => {
  const { user } = useRNCAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [isSidebarOpen, setSidebarOpen] = useState(false);
  const [records, setRecords] = useState([]);
  const [tagCatalog, setTagCatalog] = useState([]);
  const [areaCatalog, setAreaCatalog] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [selectorOpen, setSelectorOpen] = useState(false);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [statusFilter, setStatusFilter] = useState('TODOS');
  const [selectedTagIds, setSelectedTagIds] = useState([]);
  const [tagSearch, setTagSearch] = useState('');

  const [planLoading, setPlanLoading] = useState(false);
  const [planLoadError, setPlanLoadError] = useState('');
  const [planReloadKey, setPlanReloadKey] = useState(0);
  const [zoomImage, setZoomImage] = useState(null);

  const loadData = async () => {
    setLoading(true);
    setError('');
    setNotice('');

    try {
      const [recordsResult, plansResult, tagsResult, areasResult] = await Promise.all([
        supabase.rpc('rnc_listar_registros_publico'),
        supabase.rpc('rnc_listar_planos_publico'),
        supabase.rpc('rnc_listar_tags_publico'),
        supabase.from('tb_r_areas').select('id,area,status').eq('status', 'ativo').order('area'),
      ]);

      if (recordsResult.error) {
        setRecords([]);
        setError('NÃO FOI POSSÍVEL CARREGAR AS RNCS. VERIFIQUE SUA CONEXÃO E TENTE NOVAMENTE.');
        return;
      }

      const planRows = Array.isArray(plansResult.data) ? plansResult.data : [];
      const plansByRnc = new Map();

      planRows.forEach((plan) => {
        const rncId = Number(plan.id_rnc);
        if (!Number.isFinite(rncId) || plansByRnc.has(rncId)) return;
        plansByRnc.set(rncId, {
          ...plan,
          acoes: Array.isArray(plan.acoes) ? plan.acoes : toArray(plan.acoes),
          _acoesCarregadas: false,
        });
      });

      const normalized = (recordsResult.data || [])
        .map((item) => {
          const plano = plansByRnc.get(Number(item.id)) || null;
          const detailedTags = toArray(item.tags_detalhes);
          return {
            ...item,
            tags: detailedTags.length ? detailedTags : toArray(item.tags),
            plano,
            status_rnc: getPlanStatus(plano),
          };
        })
        .sort((a, b) =>
          new Date(b.data_criacao || b.data_ocorrencia || 0) -
            new Date(a.data_criacao || a.data_ocorrencia || 0) || Number(b.id) - Number(a.id)
        );

      setRecords(normalized);
      setTagCatalog(tagsResult.data || []);
      setAreaCatalog(areasResult.data || []);

      const routeId = Number(searchParams.get('rnc'));
      const initialRecord = normalized.find((item) => Number(item.id) === routeId) || normalized[0] || null;
      setSelectedId(initialRecord?.id ?? null);
      if (!searchParams.get('rnc') && initialRecord?.id != null) {
        setSearchParams({ rnc: String(initialRecord.id) }, { replace: true });
      }

      if (plansResult.error) {
        setNotice('AS RNCS FORAM CARREGADAS, MAS OS PLANOS DE AÇÃO NÃO PUDERAM SER CONSULTADOS.');
      } else if (tagsResult.error || areasResult.error) {
        setNotice('AS RNCS FORAM CARREGADAS, MAS PARTE DOS FILTROS AUXILIARES NÃO ESTÁ DISPONÍVEL.');
      }
    } catch (exception) {
      setError(exception?.message || 'OCORREU UM ERRO AO CARREGAR AS RNCS.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // A consulta inicial deve ocorrer somente na montagem da página.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const normalizeTags = (item) => {
    const detailed = toArray(item?.tags_detalhes);
    const raw = toArray(item?.tags);
    const values = detailed.length ? detailed : raw;

    return values
      .map((tag) => {
        const isObject = tag && typeof tag === 'object' && !Array.isArray(tag);
        const rawId = isObject ? (tag.id ?? tag.tag_id ?? tag.tag) : tag;
        const id = Number(String(rawId ?? '').trim());
        if (!Number.isFinite(id)) return null;

        const catalogTag = tagCatalog.find((entry) => Number(entry.id) === id);
        return {
          id,
          nome: upper((isObject && (tag.nome || tag.tag_nome)) || catalogTag?.nome || `TAG #${id}`),
          cor: (isObject && tag.cor) || catalogTag?.cor || '#64748B',
        };
      })
      .filter(Boolean)
      .filter((tag, index, list) => list.findIndex((entry) => entry.id === tag.id) === index)
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' }));
  };

  const selected = useMemo(
    () => records.find((item) => Number(item.id) === Number(selectedId)) || records[0] || null,
    [records, selectedId]
  );

  useEffect(() => {
    const selectedRncId = Number(selected?.id);
    const hasPlan = Boolean(selected?.plano?.id);

    if (!selectedRncId || !hasPlan) {
      setPlanLoading(false);
      setPlanLoadError('');
      return undefined;
    }

    if (selected.plano._acoesCarregadas) {
      setPlanLoading(false);
      setPlanLoadError('');
      return undefined;
    }

    const userId = Number(user?.id);
    if (!Number.isFinite(userId) || userId <= 0) {
      setPlanLoading(false);
      setPlanLoadError('NÃO FOI POSSÍVEL IDENTIFICAR O USUÁRIO PARA CARREGAR AS AÇÕES COMPLETAS. ENTRE NOVAMENTE NO SISTEMA.');
      return undefined;
    }

    let cancelled = false;
    setPlanLoading(true);
    setPlanLoadError('');

    const fetchCompletePlan = async () => {
      const { data, error: rpcError } = await supabase.rpc('rnc_obter_plano_completo', {
        p_usuario_id: userId,
        p_rnc_id: selectedRncId,
      });

      if (cancelled) return;
      if (rpcError) {
        setPlanLoading(false);
        setPlanLoadError(rpcError.message || 'NÃO FOI POSSÍVEL CARREGAR O PLANO E SUAS AÇÕES.');
        return;
      }

      let completePlan;
      try {
        completePlan = typeof data === 'string' ? JSON.parse(data) : data;
      } catch {
        setPlanLoading(false);
        setPlanLoadError('A RPC RETORNOU UM PLANO EM FORMATO INVÁLIDO.');
        return;
      }

      if (Array.isArray(completePlan)) completePlan = completePlan[0] || null;
      if (!completePlan || typeof completePlan !== 'object') {
        setPlanLoading(false);
        setPlanLoadError('A RPC NÃO RETORNOU OS DADOS DO PLANO.');
        return;
      }

      const completeActions = toArray(completePlan.acoes)
        .filter((action) => action && typeof action === 'object' && !Array.isArray(action));
      const hydratedPlan = {
        ...selected.plano,
        ...completePlan,
        acoes: completeActions,
        _acoesCarregadas: true,
      };

      setRecords((current) => current.map((record) =>
        Number(record.id) === selectedRncId
          ? { ...record, plano: hydratedPlan, status_rnc: getPlanStatus(hydratedPlan) }
          : record
      ));
      setPlanLoading(false);
      setPlanLoadError('');
    };

    fetchCompletePlan().catch((exception) => {
      if (cancelled) return;
      setPlanLoading(false);
      setPlanLoadError(exception?.message || 'ERRO AO CARREGAR O PLANO DE AÇÃO.');
    });

    return () => { cancelled = true; };
  }, [selected?.id, selected?.plano?.id, selected?.plano?._acoesCarregadas, user?.id, planReloadKey]);

  useEffect(() => {
    if (!selectorOpen && !zoomImage) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setSelectorOpen(false);
        setZoomImage(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectorOpen, zoomImage]);

  const formatDate = (value, includeTime = false) => {
    if (!value) return 'NÃO INFORMADA';
    const date = new Date(String(value).length === 10 ? `${value}T12:00:00` : value);
    if (Number.isNaN(date.getTime())) return upper(value);

    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      ...(includeTime ? { hour: '2-digit', minute: '2-digit' } : {}),
    }).format(date);
  };

  const imageUrl = (path) => supabase.storage.from('rnc-imagens').getPublicUrl(path).data.publicUrl;

  const selectRecord = (record) => {
    setSelectedId(record.id);
    setSearchParams({ rnc: String(record.id) });
    setSelectorOpen(false);
    setZoomImage(null);
    setPlanLoadError('');
  };

  const filteredRecords = useMemo(() => {
    const idTerm = normalizeSearch(filters.id).replace('#', '');
    const fieldTerm = normalizeSearch(filters.campo);
    const descriptionTerm = normalizeSearch(filters.descricao);

    return records.filter((item) => {
      const tags = normalizeTags(item);
      const statusKey = statusFilterKey(item.status_rnc);
      return (
        (statusFilter === 'TODOS' || statusKey === statusFilter) &&
        (!idTerm || String(item.id).includes(idTerm)) &&
        (!fieldTerm || normalizeSearch(item.campo).includes(fieldTerm)) &&
        (!filters.area || String(item.id_area) === String(filters.area)) &&
        (!descriptionTerm || normalizeSearch(item.desc_rnc).includes(descriptionTerm)) &&
        (selectedTagIds.length === 0 || selectedTagIds.every((tagId) => tags.some((tag) => Number(tag.id) === Number(tagId))))
      );
    });
  }, [records, filters, statusFilter, selectedTagIds, tagCatalog]);

  const clearFilters = () => {
    setFilters(EMPTY_FILTERS);
    setStatusFilter('TODOS');
    setSelectedTagIds([]);
    setTagSearch('');
  };

  const toggleTagFilter = (tagId) => {
    const numericId = Number(tagId);
    setSelectedTagIds((current) =>
      current.includes(numericId)
        ? current.filter((id) => id !== numericId)
        : [...current, numericId]
    );
  };

  const filteredTagCatalog = tagCatalog.filter((tag) =>
    !normalizeSearch(tagSearch) || normalizeSearch(tag.nome).includes(normalizeSearch(tagSearch))
  );

  const selectedPlan = selected?.plano || null;
  const daysSincePlanUpdate = getDaysSinceUpdate(selectedPlan?.dt_atualizacao);
  const selectedActions = Array.isArray(selectedPlan?.acoes) ? selectedPlan.acoes : [];
  const completedActions = selectedActions.filter(isActionClosed);
  const actionProgress = selectedActions.length
    ? Math.round((completedActions.length / selectedActions.length) * 100)
    : 0;
  const selectedTags = selected ? normalizeTags(selected) : [];
  const occurrenceImages = toArray(selected?.imagens)
    .filter((path) => typeof path === 'string' && path.trim())
    .slice(0, 3);
  const needsPlanHydration = Boolean(selectedPlan?.id && !selectedPlan._acoesCarregadas);

  const renderAction = (action, index) => {
    const deadline = getActionDeadline(action);
    const conclusion = getActionConclusion(action);
    const status = normalizedStatus(action.status || (conclusion.isCompleted ? STATUS.CONCLUIDO : STATUS.ANDAMENTO));

    return (
      <article className={`rnc-dash__action is-${deadline.tone}`} key={action.id || `${selected?.id}-${index}`}>
        <div className="rnc-dash__action-main">
          <strong title={upper(action.oque)}>{upper(action.oque, 'AÇÃO NÃO INFORMADA')}</strong>
          <small>RESPONSÁVEL: {upper(action.quem, 'NÃO INFORMADO')}</small>
        </div>
        <div className="rnc-dash__action-side">
          <small className={`rnc-dash__action-state is-${status.toLowerCase()}`}>
            {getStatusLabel(status)}
          </small>
          <span className={`rnc-dash__deadline is-${deadline.tone}`}>{deadline.text}</span>
        </div>
      </article>
    );
  };

  return (
    <div className="rnc-dash">
      <RNCHeader onMenuOpen={() => setSidebarOpen(true)} />
      <RNCSideBar isOpen={isSidebarOpen} onClose={() => setSidebarOpen(false)} />

      <main className="rnc-dash__main">
        {error ? (
          <section className="rnc-dash__state is-error">
            <strong>NÃO FOI POSSÍVEL EXIBIR O DASHBOARD</strong>
            <p>{error}</p>
          </section>
        ) : loading ? (
          <section className="rnc-dash__state is-loading">
            <span className="rnc-dash__loader" />
            <strong>CARREGANDO RNC</strong>
            <p>Consultando ocorrência e plano de ação.</p>
          </section>
        ) : !selected ? (
          <section className="rnc-dash__state">
            <strong>NENHUMA RNC CADASTRADA</strong>
            <p>Não há ocorrência disponível para apresentação.</p>
          </section>
        ) : (
          <>
            {notice && <div className="rnc-dash__notice" role="status">{notice}</div>}

            <header className="rnc-dash__record-head">
              <div className="rnc-dash__record-identity">
                <div className="rnc-dash__number-wrap">
                  <button
                    type="button"
                    className="rnc-dash__number"
                    onClick={() => setSelectorOpen(true)}
                    aria-label={`Localizar outra RNC. RNC atual ${selected.id}`}
                    title="Clique para localizar outra RNC"
                  >
                    #{selected.id}
                  </button>
                </div>
                <div className="rnc-dash__record-title">
                  <h1>
                    {selected.cod_campo ? `${upper(selected.cod_campo, '')} – ` : ''}
                    {upper(selected.campo, 'CAMPO NÃO INFORMADO')}
                  </h1>
                  <p>{upper(selected.area, 'ÁREA NÃO INFORMADA')} <span>·</span> OCORRÊNCIA EM {formatDate(selected.data_ocorrencia)}</p>
                </div>
              </div>
              <RNCStatus status={selected.status_rnc} />
            </header>

            <section className="rnc-dash__facts" aria-label="Identificação da ocorrência">
              <div><small>RESPONSÁVEL RNC</small><strong>{upper(selected.responsavel)}</strong></div>
              <div><small>REGISTRADO POR</small><strong>{upper(selected.usuario_criacao)}</strong></div>
              <div><small>DATA DA OCORRÊNCIA</small><strong>{formatDate(selected.data_ocorrencia)}</strong></div>
              <div><small>DATA DO REGISTRO</small><strong>{formatDate(selected.data_criacao, true)}</strong></div>
            </section>

            <section className="rnc-dash__content">
              <div className="rnc-dash__occurrence-column">
                <article className="rnc-dash__panel rnc-dash__description-panel">
                  <header className="rnc-dash__panel-head">
                    <div><span>01</span><h2>Descrição da não conformidade</h2></div>
                  </header>
                  <p className="rnc-dash__description">{upper(selected.desc_rnc, 'DESCRIÇÃO NÃO INFORMADA.')}</p>
                  {selectedTags.length > 0 && (
                    <div className="rnc-dash__tags">
                      <div>{selectedTags.map((tag) => (
                        <b key={tag.id} style={{ '--tag-color': tag.cor }}>{tag.nome}</b>
                      ))}</div>
                    </div>
                  )}
                </article>

                <article className="rnc-dash__panel rnc-dash__evidence-panel">
                  <header className="rnc-dash__panel-head">
                    <div><span>02</span><h2>Evidências da ocorrência</h2></div>
                    <small>{occurrenceImages.length} {occurrenceImages.length === 1 ? 'IMAGEM' : 'IMAGENS'}</small>
                  </header>
                  {occurrenceImages.length > 0 ? (
                    <div className={`rnc-dash__evidence-grid has-${occurrenceImages.length}`}>
                      {occurrenceImages.map((path, index) => {
                        const url = imageUrl(path);
                        return (
                          <button
                            type="button"
                            key={`${path}-${index}`}
                            onClick={() => setZoomImage({ url, label: `EVIDÊNCIA ${index + 1} · RNC #${selected.id}` })}
                            aria-label={`Ampliar evidência ${index + 1}`}
                          >
                            <img src={url} alt={`Evidência ${index + 1} da RNC ${selected.id}`} loading="eager" />
                            <span>{String(index + 1).padStart(2, '0')}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="rnc-dash__no-evidence">NENHUMA IMAGEM ANEXADA A ESTA OCORRÊNCIA.</div>
                  )}
                </article>
              </div>

              <article className="rnc-dash__panel rnc-dash__plan-panel">
                <header className="rnc-dash__panel-head rnc-dash__plan-head">
                  <div><span>03</span><h2>Plano de ação</h2></div>
                  {selectedPlan && <RNCStatus status={getPlanStatus(selectedPlan)} />}
                </header>

                {planLoading || needsPlanHydration ? (
                  <div className="rnc-dash__plan-state is-loading">
                    <span className="rnc-dash__loader" />
                    <strong>CARREGANDO PLANO E AÇÕES</strong>
                  </div>
                ) : planLoadError ? (
                  <div className="rnc-dash__plan-state is-error">
                    <strong>NÃO FOI POSSÍVEL CARREGAR O PLANO</strong>
                    <p>{upper(planLoadError)}</p>
                    <button type="button" onClick={() => setPlanReloadKey((current) => current + 1)}>TENTAR NOVAMENTE</button>
                  </div>
                ) : selectedPlan ? (
                  <>
                    <div className="rnc-dash__plan-overview">
                      <div className="rnc-dash__progress">
                        <div className="rnc-dash__progress-label">
                          <small>EXECUÇÃO DO PLANO</small>
                          <strong>{actionProgress}%</strong>
                        </div>
                        <div className="rnc-dash__progress-track" aria-label={`${actionProgress}% das ações concluídas`}>
                          <span style={{ width: `${actionProgress}%` }} />
                        </div>
                        <small>{completedActions.length} DE {selectedActions.length} AÇÕES CONCLUÍDAS</small>
                      </div>
                      <div className="rnc-dash__root-cause">
                        <small>CAUSA RAIZ IDENTIFICADA</small>
                        <p>{upper(selectedPlan.causa_raiz || selectedPlan.desc_causa)}</p>
                      </div>
                    </div>

                    <div className="rnc-dash__plan-meta">
                      <div><small>CRIADO EM</small><strong>{formatDate(selectedPlan.dt_criacao, true)}</strong></div>
                      <div><small>ÚLTIMA ATUALIZAÇÃO</small><strong>{formatDate(selectedPlan.dt_atualizacao, true)}</strong></div>
                      <div className="is-update-age"><small>TEMPO DESDE A ATUALIZAÇÃO</small><strong>{formatDaysSinceUpdate(daysSincePlanUpdate)}</strong></div>
                      <div><small>CONCLUSÃO DO PLANO</small><strong>{selectedPlan.dt_conclusao ? formatDate(selectedPlan.dt_conclusao, true) : 'EM ABERTO'}</strong></div>
                    </div>

                    <div className="rnc-dash__actions-heading">
                      <div><small>04 / EXECUÇÃO</small><h3>Ações e prazos</h3></div>
                      <strong>{selectedActions.length}</strong>
                    </div>

                    {selectedActions.length > 0 ? (
                      <div className="rnc-dash__action-list">{selectedActions.map(renderAction)}</div>
                    ) : (
                      <div className="rnc-dash__actions-empty">NENHUMA AÇÃO CADASTRADA PARA ESTE PLANO.</div>
                    )}
                  </>
                ) : (
                  <div className="rnc-dash__plan-state is-pending">
                    <span className="rnc-dash__pending-mark">!</span>
                    <strong>PLANO DE AÇÃO PENDENTE</strong>
                    <p>Esta ocorrência ainda não possui causa raiz ou ações corretivas cadastradas.</p>
                  </div>
                )}
              </article>
            </section>

            <footer className="rnc-dash__footer">
              <span>GESTÃO DA QUALIDADE AGRÍCOLA · AGROVALE</span>
              <span>RNC #{selected.id} · REGISTRADA EM {formatDate(selected.data_criacao || selected.data_ocorrencia)}</span>
            </footer>
          </>
        )}
      </main>

      {selectorOpen && (
        <div
          className="rnc-dash__selector-backdrop"
          onMouseDown={(event) => event.target === event.currentTarget && setSelectorOpen(false)}
        >
          <section className="rnc-dash__selector" role="dialog" aria-modal="true" aria-labelledby="rnc-dash-selector-title">
            <header className="rnc-dash__selector-head">
              <div>
                <span>CONSULTA DE OCORRÊNCIAS</span>
                <h2 id="rnc-dash-selector-title">Localizar RNC</h2>
                <p>Pesquise e selecione a ocorrência que deseja apresentar.</p>
              </div>
              <button type="button" onClick={() => setSelectorOpen(false)} aria-label="Fechar seletor">×</button>
            </header>

            <div className="rnc-dash__selector-filters">
              <label className="is-number">
                <span>NÚMERO DA RNC</span>
                <input value={filters.id} onChange={(event) => setFilters((current) => ({ ...current, id: event.target.value }))} placeholder="Ex.: 125" inputMode="numeric" />
              </label>
              <label>
                <span>CAMPO</span>
                <input value={filters.campo} onChange={(event) => setFilters((current) => ({ ...current, campo: event.target.value }))} placeholder="Buscar campo" />
              </label>
              <label>
                <span>ÁREA</span>
                <select value={filters.area} onChange={(event) => setFilters((current) => ({ ...current, area: event.target.value }))}>
                  <option value="">Todas as áreas</option>
                  {areaCatalog.map((area) => <option key={area.id} value={area.id}>{area.area}</option>)}
                </select>
              </label>
              <label className="is-description">
                <span>DESCRIÇÃO</span>
                <input value={filters.descricao} onChange={(event) => setFilters((current) => ({ ...current, descricao: event.target.value }))} placeholder="Palavra ou trecho da ocorrência" />
              </label>
              <button type="button" className="rnc-dash__clear-filters" onClick={clearFilters}>LIMPAR</button>
            </div>

            <div className="rnc-dash__selector-status" aria-label="Filtrar por status">
              <button type="button" className={statusFilter === 'TODOS' ? 'is-active' : ''} onClick={() => setStatusFilter('TODOS')}>TODOS</button>
              {[
                [STATUS.PENDENTE, 'PENDENTES'],
                [STATUS.ANDAMENTO, 'EM ANDAMENTO'],
                [STATUS.CONCLUIDO, 'CONCLUÍDAS'],
                [STATUS.ATRASADO, 'ATRASADAS'],
              ].map(([status, label]) => (
                <button type="button" key={status} className={`is-${status.toLowerCase()} ${statusFilter === status ? 'is-active' : ''}`} onClick={() => setStatusFilter(status)}>
                  {label}
                </button>
              ))}
            </div>

            {tagCatalog.length > 0 && (
              <section className="rnc-dash__selector-tags">
                <div className="rnc-dash__selector-tags-head">
                  <span>FILTRAR POR TAG</span>
                  <input value={tagSearch} onChange={(event) => setTagSearch(event.target.value)} placeholder="Buscar tag" />
                </div>
                <div className="rnc-dash__selector-tags-list">
                  {filteredTagCatalog.map((tag) => {
                    const active = selectedTagIds.includes(Number(tag.id));
                    return (
                      <button type="button" key={tag.id} className={active ? 'is-active' : ''} style={{ '--tag-color': tag.cor || '#64748B' }} onClick={() => toggleTagFilter(tag.id)} aria-pressed={active}>
                        {upper(tag.nome)}{active && <b>✓</b>}
                      </button>
                    );
                  })}
                  {filteredTagCatalog.length === 0 && <small>NENHUMA TAG ENCONTRADA.</small>}
                </div>
              </section>
            )}

            <div className="rnc-dash__selector-results-head">
              <strong>OCORRÊNCIAS</strong>
              <span>{filteredRecords.length} encontrada(s)</span>
            </div>

            <div className="rnc-dash__selector-list">
              {filteredRecords.length > 0 ? filteredRecords.map((item) => {
                const itemTags = normalizeTags(item);
                const isSelected = Number(item.id) === Number(selected?.id);
                return (
                  <button type="button" key={item.id} className={`rnc-dash__selector-item ${isSelected ? 'is-current' : ''}`} onClick={() => selectRecord(item)}>
                    <span className="rnc-dash__selector-number">#{item.id}</span>
                    <span className="rnc-dash__selector-item-main">
                      <strong>{upper(item.campo, 'CAMPO NÃO INFORMADO')}</strong>
                      <small>{upper(item.area, 'ÁREA NÃO INFORMADA')} <i>·</i> {formatDate(item.data_ocorrencia)}</small>
                      <em>{upper(item.desc_rnc, 'DESCRIÇÃO NÃO INFORMADA')}</em>
                      {itemTags.length > 0 && (
                        <span className="rnc-dash__selector-item-tags">
                          {itemTags.slice(0, 3).map((tag) => <b key={tag.id} style={{ '--tag-color': tag.cor }}>{tag.nome}</b>)}
                          {itemTags.length > 3 && <b className="is-more">+{itemTags.length - 3}</b>}
                        </span>
                      )}
                    </span>
                    <span className="rnc-dash__selector-item-status"><RNCStatus status={item.status_rnc} /></span>
                    {isSelected && <span className="rnc-dash__current-mark">ATUAL</span>}
                  </button>
                );
              }) : (
                <div className="rnc-dash__selector-empty">
                  <strong>NENHUMA RNC ENCONTRADA</strong>
                  <span>Altere ou limpe os filtros para ampliar a busca.</span>
                </div>
              )}
            </div>

            <footer className="rnc-dash__selector-footer">
              <span>ORDENADO DA MAIS RECENTE PARA A MAIS ANTIGA</span>
              <button type="button" onClick={() => setSelectorOpen(false)}>FECHAR</button>
            </footer>
          </section>
        </div>
      )}

      {zoomImage && (
        <div className="rnc-dash__lightbox" onMouseDown={(event) => event.target === event.currentTarget && setZoomImage(null)}>
          <button type="button" onClick={() => setZoomImage(null)} aria-label="Fechar imagem">×</button>
          <figure>
            <img src={zoomImage.url} alt={zoomImage.label || 'Imagem ampliada da RNC'} />
            <figcaption>{zoomImage.label || 'EVIDÊNCIA DA RNC'}</figcaption>
          </figure>
        </div>
      )}
    </div>
  );
};

export default RNCDash;
