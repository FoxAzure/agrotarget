import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import html2PDF from 'jspdf-html2canvas';
import * as XLSX from 'xlsx';
import { supabase } from '../../../lib/supabaseClient';
import RNCHeader from '../../../components/RNC/RNCHeader';
import RNCSideBar from '../../../components/RNC/RNCSideBar';
import { useRNCAuth } from '../../../lib/RNCAuthContext';
import agrovaleLogo from '../../../gallery/logo/agrovale.png';
import './RNCRelatorio.css';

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
const VALID_STATUS = new Set(Object.values(STATUS));
const DEFAULT_STATUS_FILTERS = [STATUS.PENDENTE, STATUS.ANDAMENTO, STATUS.ATRASADO];
const EMPTY_FILTERS = { id: '', campo: '', area: '', descricao: '' };

const upper = (value, fallback = 'NÃO INFORMADO') =>
  String(value == null || value === '' ? fallback : value).toLocaleUpperCase('pt-BR');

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
      return text
        .slice(1, -1)
        .split(',')
        .map((item) => item.replace(/^"|"$/g, '').trim())
        .filter(Boolean);
    }
    return [text];
  }
};

const normalizedStatus = (value) => String(value || '').trim().toUpperCase();
const getStatusLabel = (status) => STATUS_LABELS[normalizedStatus(status)] || upper(status);
const getPlanStatus = (plan) => {
  if (!plan) return STATUS.PENDENTE;

  const storedStatus = normalizedStatus(plan.status);
  const actions = Array.isArray(plan.acoes) ? plan.acoes : [];

  if (CLOSED_STATUS.has(storedStatus)) return storedStatus;
  if (storedStatus === STATUS.PENDENTE || storedStatus === STATUS.ATRASADO) return storedStatus;

  if (actions.some((action) =>
    !CLOSED_STATUS.has(normalizedStatus(action.status)) && getActionDeadline(action).tone === 'red'
  )) {
    return STATUS.ATRASADO;
  }

  if (VALID_STATUS.has(storedStatus)) return storedStatus;

  if (actions.length && actions.every((action) => CLOSED_STATUS.has(normalizedStatus(action.status)))) {
    return actions.some((action) => normalizedStatus(action.status) === STATUS.CONCLUIDO_ATRASO)
      ? STATUS.CONCLUIDO_ATRASO
      : STATUS.CONCLUIDO;
  }

  return plan.dt_conclusao ? STATUS.CONCLUIDO : STATUS.ANDAMENTO;
};

const brasiliaIso = (value = new Date()) =>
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

const safeFilePart = (value, fallback = 'SEM_CAMPO') =>
  String(value || fallback)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase() || fallback;

const getFileLabel = (path) => {
  const name = String(path || '').split('/').pop() || 'ARQUIVO';
  return name
    .replace(/^[0-9a-f-]{36}-/i, '')
    .replace(/[_-]+/g, ' ')
    .toLocaleUpperCase('pt-BR');
};

// Normaliza os campos adicionados ao fluxo de conclusão das ações.
// A RPC pode devolver aliases diferentes conforme a versão da função SQL.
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
    isCompleted: CLOSED_STATUS.has(normalizedStatus(action?.status)) || Boolean(date),
  };
};

const RNCRelatorio = () => {
  const navigate = useNavigate();
  const { user } = useRNCAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const reportRef = useRef(null);

  const [isSidebarOpen, setSidebarOpen] = useState(false);
  const [records, setRecords] = useState([]);
  const [tagCatalog, setTagCatalog] = useState([]);
  const [areaCatalog, setAreaCatalog] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingXls, setExportingXls] = useState(false);
  const [planLoading, setPlanLoading] = useState(false);
  const [planLoadError, setPlanLoadError] = useState('');
  const [planReloadKey, setPlanReloadKey] = useState(0);
  const [error, setError] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [statusFilters, setStatusFilters] = useState(DEFAULT_STATUS_FILTERS);
  const [mobileListOpen, setMobileListOpen] = useState(false);
  const [tagModalOpen, setTagModalOpen] = useState(false);
  const [selectedTagIds, setSelectedTagIds] = useState([]);
  const [tagSearch, setTagSearch] = useState('');

  const loadData = async () => {
    setLoading(true);
    setError('');

    const [recordsResult, plansResult, tagsResult, areasResult] = await Promise.all([
      supabase.rpc('rnc_listar_registros_publico'),
      supabase.rpc('rnc_listar_planos_publico'),
      supabase.rpc('rnc_listar_tags_publico'),
      supabase.from('tb_r_areas').select('id,area,status').eq('status', 'ativo').order('area'),
    ]);

    if (recordsResult.error) {
      setError('NÃO FOI POSSÍVEL CARREGAR AS RNCS.');
      setRecords([]);
      setLoading(false);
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
        return {
          ...item,
          tags: toArray(item.tags_detalhes).length ? toArray(item.tags_detalhes) : toArray(item.tags),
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
    setSelectedId(normalized.find((item) => Number(item.id) === routeId)?.id || normalized[0]?.id || null);

    if (plansResult.error) {
      setError('AS RNCS FORAM CARREGADAS, MAS OS PLANOS DE AÇÃO NÃO PUDERAM SER CONSULTADOS.');
    } else if (tagsResult.error) {
      setError('AS RNCS FORAM CARREGADAS, MAS O CATÁLOGO DE TAGS NÃO PÔDE SER CONSULTADO.');
    } else if (areasResult.error) {
      setError('AS RNCS FORAM CARREGADAS, MAS O CATÁLOGO DE ÁREAS NÃO PÔDE SER CONSULTADO.');
    }

    setLoading(false);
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

  const filtered = useMemo(
    () => records.filter((item) => {
      const tags = normalizeTags(item);
      const statusKey = CLOSED_STATUS.has(normalizedStatus(item.status_rnc))
        ? STATUS.CONCLUIDO
        : normalizedStatus(item.status_rnc);

      return (
        statusFilters.includes(statusKey) &&
        (!filters.id || String(item.id).includes(filters.id.trim().replace('#', ''))) &&
        (!filters.campo || String(item.campo || '').toLocaleLowerCase('pt-BR').includes(filters.campo.trim().toLocaleLowerCase('pt-BR'))) &&
        (!filters.area || String(item.id_area) === filters.area) &&
        (selectedTagIds.length === 0 || selectedTagIds.every((tagId) => tags.some((tag) => Number(tag.id) === Number(tagId)))) &&
        (!filters.descricao || String(item.desc_rnc || '').toLocaleLowerCase('pt-BR').includes(filters.descricao.trim().toLocaleLowerCase('pt-BR')))
      );
    }),
    [records, filters, tagCatalog, statusFilters, selectedTagIds]
  );

  const selected = useMemo(
    () => records.find((item) => Number(item.id) === Number(selectedId)) || filtered[0] || records[0] || null,
    [records, filtered, selectedId]
  );

  // Carrega a RPC completa para que o relatório receba as colunas novas de conclusão
  // de cada ação: desc_conclusao, dt_conclusao, id_user_conclusao e imagens_conclusao.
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
      setPlanLoadError('NÃO FOI POSSÍVEL IDENTIFICAR O USUÁRIO PARA CARREGAR AS AÇÕES. ENTRE NOVAMENTE NO SISTEMA.');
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
  }, [selected?.id, selected?.plano?.id, user?.id, planReloadKey]);

  const retryPlanLoad = () => {
    setPlanLoadError('');
    setPlanReloadKey((current) => current + 1);
  };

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

  // Evidências da ocorrência continuam no bucket original rnc-imagens.
  const imageUrl = (path) => supabase.storage.from('rnc-imagens').getPublicUrl(path).data.publicUrl;

  // Evidências anexadas ao concluir ações são gravadas em rnc-arquivos.
  const actionConclusionImageUrl = (path) =>
    supabase.storage.from('rnc-arquivos').getPublicUrl(path).data.publicUrl;

  const selectRecord = (record) => {
    setSelectedId(record.id);
    setSearchParams({ rnc: String(record.id) });
    setMobileListOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const getFileBase = () => {
    if (!selected) return 'RNC';
    const year = String(selected.data_ocorrencia || selected.data_criacao || '').slice(0, 4) || new Date().getFullYear();
    return `RNC-${selected.id}_${safeFilePart(selected.campo)}_${year}`;
  };

  const selectedActions = Array.isArray(selected?.plano?.acoes) ? selected.plano.acoes : [];
  const completedActions = selectedActions
    .map((action, index) => ({ action, index, conclusion: getActionConclusion(action) }))
    .filter(({ conclusion }) => conclusion.isCompleted);
  const needsPlanHydration = Boolean(selected?.plano?.id && !selected.plano._acoesCarregadas);
  const planFiles = toArray(selected?.plano?.arquivos_plano);
  const occurrenceHasImages = (selected?.imagens?.length || 0) > 0;
  const planNumber = occurrenceHasImages ? '04' : '03';
  const conclusionNumber = occurrenceHasImages ? '05' : '04';

  const renderActionCard = (action, index) => {
    const deadline = getActionDeadline(action);
    const actionStatus = normalizedStatus(action.status || STATUS.ANDAMENTO).toLowerCase();

    return (
      <article className="rnc-report-action-card" key={action.id || index}>
        <header className="rnc-report-action-head">
          <div className="rnc-report-action-main">
            <span className="rnc-report-action-index">{String(index + 1).padStart(2, '0')}</span>
            <div className="rnc-report-action-title">
              <small>AÇÃO / TAREFA</small>
              <h4>{upper(action.oque)}</h4>
            </div>
          </div>
          <div className="rnc-report-action-side">
            <span className={`rnc-report-action-status is-${actionStatus}`}>
              {getStatusLabel(action.status || STATUS.ANDAMENTO)}
            </span>
            {action.dt_conclusao && <small>CONCLUÍDA EM {formatDate(action.dt_conclusao)}</small>}
          </div>
        </header>

        <div className="rnc-report-action-grid">
          <div><span>RESPONSÁVEL</span><strong>{upper(action.quem)}</strong></div>
          <div><span>PRAZO</span><strong>{formatDate(action.quando)}</strong></div>
          <div className={`is-${deadline.tone}`}><span>SITUAÇÃO DO PRAZO</span><strong>{deadline.text}</strong></div>
          <div><span>LOCAL</span><strong>{upper(action.onde)}</strong></div>
        </div>

        <div className="rnc-report-action-details">
          <div><span>POR QUE</span><p>{upper(action.porque)}</p></div>
          <div><span>COMO</span><p>{upper(action.como)}</p></div>
          {action.quanto != null && action.quanto !== '' && (
            <div><span>QUANTO</span><p>{upper(action.quanto)}</p></div>
          )}
        </div>
      </article>
    );
  };

  const renderConclusionCard = ({ action, index, conclusion }) => {
    const userLabel = conclusion.userName
      ? upper(conclusion.userName)
      : conclusion.userId != null
        ? `USUÁRIO #${conclusion.userId}`
        : 'NÃO INFORMADO';
    const images = conclusion.images;

    return (
      <article className="rnc-report-conclusion-card" key={action.id || index}>
        <header className="rnc-report-conclusion-card-head">
          <div className="rnc-report-conclusion-card-title">
            <span className="rnc-report-conclusion-index">{String(index + 1).padStart(2, '0')}</span>
            <div>
              <small>AÇÃO CONCLUÍDA</small>
              <h4>{upper(action.oque)}</h4>
            </div>
          </div>
          <span className={`rnc-report-action-status is-${normalizedStatus(action.status).toLowerCase()}`}>
            {getStatusLabel(action.status)}
          </span>
        </header>

        <div className="rnc-report-conclusion-card-meta">
          <div><span>DATA DA CONCLUSÃO</span><strong>{formatDate(conclusion.date)}</strong></div>
          <div><span>CONCLUÍDO POR</span><strong>{userLabel}</strong></div>
          <div><span>EVIDÊNCIAS</span><strong>{images.length} IMAGEM(NS)</strong></div>
        </div>

        <div className="rnc-report-conclusion-card-text">
          <span>O QUE FOI REALIZADO</span>
          <p>{upper(conclusion.description, 'DETALHAMENTO NÃO INFORMADO')}</p>
        </div>

        {images.length > 0 && (
          <div className={`rnc-report-images rnc-report-action-conclusion-images count-${Math.min(images.length, 3)}`}>
            {images.map((path, imageIndex) => (
              <figure key={`${path}-${imageIndex}`}>
                <img
                  src={actionConclusionImageUrl(path)}
                  alt={`Evidência da conclusão da ação ${index + 1}, imagem ${imageIndex + 1}`}
                  crossOrigin="anonymous"
                  loading="eager"
                />
                <figcaption>EVIDÊNCIA {imageIndex + 1}</figcaption>
              </figure>
            ))}
          </div>
        )}
      </article>
    );
  };

  const downloadPdf = async () => {
    if (!selected || !reportRef.current || exportingPdf || (selected.plano && (planLoading || needsPlanHydration || planLoadError))) return;

    setExportingPdf(true);
    setError('');

    try {
      await document.fonts?.ready;
      await Promise.all(Array.from(reportRef.current.querySelectorAll('img')).map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise((resolve) => {
              img.onload = resolve;
              img.onerror = resolve;
            })
      ));

      await html2PDF(reportRef.current, {
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait', compress: true },
        html2canvas: {
          scale: 3,
          useCORS: true,
          allowTaint: false,
          backgroundColor: '#fff',
          scrollX: 0,
          scrollY: -window.scrollY,
          logging: false,
          imageTimeout: 20000,
        },
        imageType: 'image/png',
        output: `${getFileBase()}.pdf`,
      });
    } catch (exception) {
      setError(upper(exception.message, 'NÃO FOI POSSÍVEL GERAR O PDF.'));
    } finally {
      setExportingPdf(false);
    }
  };

  const downloadXls = () => {
    if (!selected || exportingXls || (selected.plano && (planLoading || needsPlanHydration || planLoadError))) return;

    setExportingXls(true);
    setError('');

    try {
      const plan = selected.plano;
      const actions = plan?.acoes || [];
      const tags = normalizeTags(selected).map((tag) => tag.nome).join('; ');
      const status = getStatusLabel(selected.status_rnc);

      const dataRows = [{
        NUMERO_RNC: selected.id,
        CODIGO_CAMPO: upper(selected.cod_campo, ''),
        CAMPO: upper(selected.campo, ''),
        DATA_OCORRENCIA: formatDate(selected.data_ocorrencia),
        AREA: upper(selected.area, ''),
        DESCRICAO_RNC: upper(selected.desc_rnc, ''),
        RESPONSAVEL_RNC: upper(selected.responsavel, ''),
        REGISTRADO_POR: upper(selected.usuario_criacao, ''),
        STATUS_RNC: status,
        TAGS: tags,
        ID_PLANO: plan?.id || '',
        CAUSA_RAIZ: upper(plan?.causa_raiz, ''),
        STATUS_PLANO: plan ? getStatusLabel(plan.status) : '',
        DATA_CRIACAO_PLANO: plan?.dt_criacao ? formatDate(plan.dt_criacao, true) : '',
        ULTIMA_ATUALIZACAO_PLANO: plan?.dt_atualizacao ? formatDate(plan.dt_atualizacao, true) : '',
        DATA_CONCLUSAO_PLANO: plan?.dt_conclusao ? formatDate(plan.dt_conclusao, true) : '',
        QUANTIDADE_ACOES: actions.length,
        QUANTIDADE_ACOES_CONCLUIDAS: actions.filter((action) => getActionConclusion(action).isCompleted).length,
      }];

      const dataSheet = XLSX.utils.json_to_sheet(dataRows);
      dataSheet['!cols'] = Object.keys(dataRows[0]).map((key) => ({
        wch: key.includes('DESCRICAO') || key.includes('CAUSA') ? 55 : 23,
      }));
      dataSheet['!autofilter'] = { ref: dataSheet['!ref'] };

      const actionHeaders = [
        'NUMERO_RNC', 'ID_PLANO', 'ID_ACAO', 'ORDEM', 'ACAO_TAREFA', 'POR_QUE', 'COMO', 'ONDE',
        'RESPONSAVEL', 'PRAZO', 'SITUACAO_DO_PRAZO', 'STATUS_ACAO', 'QUANTO', 'DATA_CRIACAO',
        'ULTIMA_ATUALIZACAO', 'DATA_CONCLUSAO', 'ID_USUARIO_CONCLUSAO', 'DETALHAMENTO_CONCLUSAO',
        'QUANTIDADE_IMAGENS_CONCLUSAO',
      ];

      const actionRows = actions.map((action, index) => {
        const conclusion = getActionConclusion(action);
        return {
          NUMERO_RNC: selected.id,
          ID_PLANO: plan?.id || '',
          ID_ACAO: action.id,
          ORDEM: index + 1,
          ACAO_TAREFA: upper(action.oque, ''),
          POR_QUE: upper(action.porque, ''),
          COMO: upper(action.como, ''),
          ONDE: upper(action.onde, ''),
          RESPONSAVEL: upper(action.quem, ''),
          PRAZO: formatDate(action.quando),
          SITUACAO_DO_PRAZO: getActionDeadline(action).text,
          STATUS_ACAO: getStatusLabel(action.status),
          QUANTO: upper(action.quanto, ''),
          DATA_CRIACAO: action.dt_criacao ? formatDate(action.dt_criacao, true) : '',
          ULTIMA_ATUALIZACAO: action.dt_atualizacao ? formatDate(action.dt_atualizacao, true) : '',
          DATA_CONCLUSAO: conclusion.date ? formatDate(conclusion.date, true) : '',
          ID_USUARIO_CONCLUSAO: conclusion.userId ?? '',
          DETALHAMENTO_CONCLUSAO: upper(conclusion.description, ''),
          QUANTIDADE_IMAGENS_CONCLUSAO: conclusion.images.length,
        };
      });

      const actionsSheet = XLSX.utils.aoa_to_sheet([
        actionHeaders,
        ...actionRows.map((row) => actionHeaders.map((header) => row[header] ?? '')),
      ]);
      actionsSheet['!cols'] = actionHeaders.map((header) => ({
        wch: ['ACAO_TAREFA', 'POR_QUE', 'COMO', 'DETALHAMENTO_CONCLUSAO'].includes(header) ? 42 : 21,
      }));
      actionsSheet['!autofilter'] = { ref: actionsSheet['!ref'] };

      const reportRows = [
        ['GESTÃO DA QUALIDADE AGRÍCOLA'],
        ['RELATÓRIO DE NÃO CONFORMIDADE'],
        [],
        ['IDENTIFICAÇÃO'],
        ['RNC', selected.id, 'STATUS', status, 'DATA', formatDate(selected.data_ocorrencia)],
        ['CAMPO', upper(selected.campo), 'ÁREA', upper(selected.area), 'RESPONSÁVEL', upper(selected.responsavel)],
        [],
        ['DESCRIÇÃO DA NÃO CONFORMIDADE'],
        [upper(selected.desc_rnc)],
        [],
        ['PLANO DE AÇÃO'],
        [plan ? `CAUSA RAIZ: ${upper(plan.causa_raiz)}` : 'PLANO DE AÇÃO PENDENTE'],
      ];

      if (plan) {
        reportRows.push(
          ['STATUS DO PLANO', getStatusLabel(plan.status), 'CRIADO EM', plan.dt_criacao ? formatDate(plan.dt_criacao, true) : ''],
          ['ÚLTIMA ATUALIZAÇÃO', plan.dt_atualizacao ? formatDate(plan.dt_atualizacao, true) : '', 'CONCLUSÃO', plan.dt_conclusao ? formatDate(plan.dt_conclusao, true) : ''],
          [],
          ['AÇÕES CADASTRADAS', actions.length]
        );

        actions.forEach((action, index) => {
          const conclusion = getActionConclusion(action);
          reportRows.push(
            [],
            [`AÇÃO ${String(index + 1).padStart(2, '0')}`, upper(action.oque)],
            ['RESPONSÁVEL', upper(action.quem), 'PRAZO', formatDate(action.quando), 'SITUAÇÃO', getActionDeadline(action).text],
            ['STATUS', getStatusLabel(action.status), 'LOCAL', upper(action.onde)],
            ['POR QUE', upper(action.porque)],
            ['COMO', upper(action.como)],
            ['QUANTO', upper(action.quanto, '')],
            ['DETALHAMENTO DA CONCLUSÃO', upper(conclusion.description, '')],
            ['DATA DA CONCLUSÃO', conclusion.date ? formatDate(conclusion.date, true) : ''],
            ['IMAGENS DE CONCLUSÃO', conclusion.images.length]
          );
        });
      }

      const reportSheet = XLSX.utils.aoa_to_sheet(reportRows);
      reportSheet['!cols'] = [{ wch: 30 }, { wch: 48 }, { wch: 25 }, { wch: 30 }, { wch: 22 }, { wch: 35 }];

      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, dataSheet, 'DADOS');
      XLSX.utils.book_append_sheet(workbook, actionsSheet, 'ACOES');
      XLSX.utils.book_append_sheet(workbook, reportSheet, 'RELATORIO');
      XLSX.writeFile(workbook, `${getFileBase()}.xlsx`, { compression: true });
    } catch (exception) {
      setError(upper(exception.message, 'NÃO FOI POSSÍVEL GERAR A PLANILHA.'));
    } finally {
      setExportingXls(false);
    }
  };

  const clearFilters = () => {
    setFilters(EMPTY_FILTERS);
    setStatusFilters(DEFAULT_STATUS_FILTERS);
    setSelectedTagIds([]);
    setTagSearch('');
  };

  const isAllStatusFilter = statusFilters.length === 4;
  const toggleStatus = (status) => {
    setStatusFilters((current) =>
      current.length === 1 && current[0] === status ? DEFAULT_STATUS_FILTERS : [status]
    );
  };
  const selectAllStatuses = () =>
    setStatusFilters([STATUS.PENDENTE, STATUS.ANDAMENTO, STATUS.CONCLUIDO, STATUS.ATRASADO]);
  const toggleTagFilter = (tagId) => {
    const numericId = Number(tagId);
    setSelectedTagIds((current) =>
      current.includes(numericId) ? current.filter((id) => id !== numericId) : [...current, numericId]
    );
  };

  const filteredTagCatalog = tagCatalog.filter((tag) =>
    !tagSearch.trim() || String(tag.nome || '').toLocaleLowerCase('pt-BR').includes(tagSearch.trim().toLocaleLowerCase('pt-BR'))
  );

  return (
    <div className="rnc-report-page">
      <RNCHeader onMenuOpen={() => setSidebarOpen(true)} />
      <RNCSideBar isOpen={isSidebarOpen} onClose={() => setSidebarOpen(false)} />

      <main className="rnc-report-main">
        <section className="rnc-report-heading">
          <div>
            <span>RELATÓRIOS RNC</span>
            <h1>Visualização e exportação</h1>
            <p>Selecione uma ocorrência, confira o relatório e baixe em PDF ou Excel.</p>
          </div>
          <button type="button" onClick={() => navigate('/rnc')}>VOLTAR</button>
        </section>

        {error && <div className="rnc-report-error">{error}</div>}

        <section className="rnc-report-toolbar">
          <button type="button" className="rnc-report-filter-toggle" onClick={() => setFiltersOpen((current) => !current)}>
            <span><strong>Localizar RNC</strong><small>{filtered.length} de {records.length} registros</small></span>
            <b>{filtersOpen ? '−' : '+'}</b>
          </button>

          {filtersOpen && (
            <div className="rnc-report-filters">
              <label><span>Número</span><input value={filters.id} onChange={(event) => setFilters({ ...filters, id: event.target.value })} /></label>
              <label><span>Campo</span><input value={filters.campo} onChange={(event) => setFilters({ ...filters, campo: event.target.value })} /></label>
              <label>
                <span>Área</span>
                <select value={filters.area} onChange={(event) => setFilters({ ...filters, area: event.target.value })}>
                  <option value="">Todas</option>
                  {areaCatalog.map((area) => <option key={area.id} value={area.id}>{area.area}</option>)}
                </select>
              </label>
              <div className="rnc-report-tag-filter">
                <span>Tags</span>
                <button type="button" onClick={() => setTagModalOpen(true)}>
                  <strong>{selectedTagIds.length ? `${selectedTagIds.length} selecionada(s)` : 'Selecionar tags'}</strong><b>+</b>
                </button>
              </div>
              <label className="rnc-report-filter-description">
                <span>Descrição</span>
                <input value={filters.descricao} onChange={(event) => setFilters({ ...filters, descricao: event.target.value })} placeholder="Trecho da descrição" />
              </label>
              <button type="button" onClick={clearFilters}>LIMPAR</button>
            </div>
          )}

          {selectedTagIds.length > 0 && (
            <div className="rnc-report-selected-tags">
              {selectedTagIds.map((id) => {
                const tag = tagCatalog.find((item) => Number(item.id) === Number(id));
                return tag ? (
                  <button type="button" key={id} style={{ '--filter-tag': tag.cor || '#64748B' }} onClick={() => toggleTagFilter(id)}>
                    {upper(tag.nome)} <b>×</b>
                  </button>
                ) : null;
              })}
            </div>
          )}
        </section>

        <button type="button" className="rnc-report-mobile-selector" onClick={() => setMobileListOpen(true)}>
          <span><strong>Selecionar RNC</strong><small>{selected ? `#${selected.id} · ${upper(selected.campo)}` : 'Nenhuma RNC selecionada'}</small></span>
          <b>{filtered.length}</b>
        </button>

        <div className="rnc-report-layout">
          <aside className="rnc-report-list-panel">
            <div className="rnc-report-list-head">
              <div className="rnc-report-list-title">
                <div><strong>RNCs disponíveis</strong><small>Mais recentes primeiro</small></div>
                <span>{filtered.length}</span>
              </div>
              <div className="rnc-report-status-buttons" aria-label="Filtrar por status">
                <button type="button" className={`is-all ${isAllStatusFilter ? 'is-selected' : ''}`} onClick={selectAllStatuses} title="Exibir todos os status"><b>T</b><small>Todos</small></button>
                {[
                  [STATUS.PENDENTE, 'P', 'Pendente'],
                  [STATUS.ANDAMENTO, 'A', 'Andamento'],
                  [STATUS.CONCLUIDO, 'C', 'Concluído'],
                  [STATUS.ATRASADO, 'A', 'Atrasado'],
                ].map(([status, initial, label]) => (
                  <button
                    type="button"
                    key={status}
                    className={`is-${status.toLowerCase()} ${statusFilters.length === 1 && statusFilters[0] === status ? 'is-selected' : ''}`}
                    onClick={() => toggleStatus(status)}
                    aria-pressed={statusFilters.length === 1 && statusFilters[0] === status}
                    title={label}
                  ><b>{initial}</b><small>{label}</small></button>
                ))}
              </div>
            </div>

            <div className="rnc-report-list">
              {loading ? <div className="rnc-report-list-empty">Carregando...</div> : filtered.length ? filtered.map((item) => (
                <button type="button" key={item.id} className={Number(selected?.id) === Number(item.id) ? 'is-selected' : ''} onClick={() => selectRecord(item)}>
                  <span className="rnc-report-list-number">#{item.id}</span>
                  <span className="rnc-report-list-content"><strong>{upper(item.campo, 'CAMPO NÃO INFORMADO')}</strong><small>{upper(item.area, 'ÁREA NÃO INFORMADA')} · {formatDate(item.data_ocorrencia)}</small></span>
                  <span className={`rnc-report-list-status is-${String(item.status_rnc).toLowerCase()}`}>{getStatusLabel(item.status_rnc)}</span>
                </button>
              )) : <div className="rnc-report-list-empty">Nenhuma RNC encontrada.</div>}
            </div>
          </aside>

          <section className="rnc-report-viewer">
            <div className="rnc-report-actions">
              <div>
                <strong>{selected ? `RNC #${selected.id}` : 'Nenhuma RNC selecionada'}</strong>
                <small>{planLoading || needsPlanHydration ? 'CARREGANDO PLANO E AÇÕES...' : planLoadError ? 'FALHA AO CARREGAR O PLANO' : upper(selected?.campo, 'SELECIONE UMA OCORRÊNCIA')}</small>
              </div>
              <div>
                <button className="is-xls" type="button" onClick={downloadXls} disabled={!selected || exportingXls || planLoading || needsPlanHydration || Boolean(planLoadError)}>{exportingXls ? 'GERANDO...' : 'BAIXAR DADOS XLS'}</button>
                <button className="is-pdf" type="button" onClick={downloadPdf} disabled={!selected || exportingPdf || planLoading || needsPlanHydration || Boolean(planLoadError)}>{exportingPdf ? 'GERANDO PDF...' : 'SALVAR PDF'}</button>
              </div>
            </div>

            {selected ? (
              <div className="rnc-report-paper-wrap">
                <article className="rnc-report-paper" ref={reportRef}>
                  <header className="rnc-report-paper-header">
                    <div className="rnc-report-paper-title"><strong>GESTÃO DA QUALIDADE AGRÍCOLA</strong><h2>Relatório de Não Conformidade</h2></div>
                    <img src={agrovaleLogo} alt="Agrovale" />
                  </header>

                  <div className="rnc-report-meta">
                    <div><span>NÚMERO DA RNC</span><strong>#{selected.id}</strong></div>
                    <div><span>STATUS</span><strong className={`is-${String(selected.status_rnc).toLowerCase()}`}>{getStatusLabel(selected.status_rnc)}</strong></div>
                    <div><span>DATA DA OCORRÊNCIA</span><strong>{formatDate(selected.data_ocorrencia)}</strong></div>
                  </div>

                  <section className="rnc-report-section">
                    <div className="rnc-report-section-head"><span>01</span><h3>IDENTIFICAÇÃO DA OCORRÊNCIA</h3></div>
                    <div className="rnc-report-data-grid">
                      <div><span>CÓDIGO DO CAMPO</span><strong>{upper(selected.cod_campo)}</strong></div>
                      <div><span>CAMPO</span><strong>{upper(selected.campo)}</strong></div>
                      <div><span>ÁREA</span><strong>{upper(selected.area)}</strong></div>
                      <div><span>RESPONSÁVEL RNC</span><strong>{upper(selected.responsavel)}</strong></div>
                      <div><span>REGISTRADO POR</span><strong>{upper(selected.usuario_criacao)}</strong></div>
                      <div><span>DATA DE REGISTRO</span><strong>{formatDate(selected.data_criacao, true)}</strong></div>
                    </div>
                    {normalizeTags(selected).length > 0 && (
                      <div className="rnc-report-tags"><span>TAGS</span><div>{normalizeTags(selected).map((tag) => <b key={tag.id} style={{ '--report-tag': tag.cor }}>{tag.nome}</b>)}</div></div>
                    )}
                  </section>

                  <section className="rnc-report-section">
                    <div className="rnc-report-section-head"><span>02</span><h3>DESCRIÇÃO DA NÃO CONFORMIDADE</h3></div>
                    <div className="rnc-report-text">{upper(selected.desc_rnc, 'NÃO INFORMADA')}</div>
                  </section>

                  {occurrenceHasImages && (
                    <section className="rnc-report-section rnc-report-section-images">
                      <div className="rnc-report-section-head"><span>03</span><h3>EVIDÊNCIAS FOTOGRÁFICAS DA OCORRÊNCIA</h3></div>
                      <div className={`rnc-report-images count-${Math.min(selected.imagens.length, 3)}`}>
                        {selected.imagens.slice(0, 3).map((path, index) => (
                          <figure key={`${path}-${index}`}><img src={imageUrl(path)} alt={`Evidência ${index + 1}`} crossOrigin="anonymous" /><figcaption>IMAGEM {index + 1}</figcaption></figure>
                        ))}
                      </div>
                    </section>
                  )}

                  {selected.plano ? (
                    <section className="rnc-report-section rnc-report-plan">
                      <div className="rnc-report-section-head"><span>{planNumber}</span><h3>PLANO DE AÇÃO</h3></div>
                      <div className="rnc-report-plan-text"><span>CAUSA RAIZ IDENTIFICADA</span><p>{upper(selected.plano.causa_raiz)}</p></div>
                      <div className="rnc-report-plan-grid">
                        <div><span>STATUS DO PLANO</span><strong>{getStatusLabel(selected.plano.status || selected.status_rnc)}</strong></div>
                        <div><span>DATA DE CRIAÇÃO</span><strong>{formatDate(selected.plano.dt_criacao, true)}</strong></div>
                        <div><span>ÚLTIMA ATUALIZAÇÃO</span><strong>{formatDate(selected.plano.dt_atualizacao, true)}</strong></div>
                        <div><span>DATA DE CONCLUSÃO DO PLANO</span><strong>{selected.plano.dt_conclusao ? formatDate(selected.plano.dt_conclusao) : 'EM ABERTO'}</strong></div>
                      </div>

                      <div className="rnc-report-actions-block">
                        <div className="rnc-report-actions-heading">
                          <div><span>EXECUÇÃO DO PLANO</span><h4>AÇÕES DEFINIDAS</h4></div>
                          <strong>{selectedActions.length}</strong>
                        </div>
                        {planLoading || needsPlanHydration ? (
                          <div className="rnc-report-no-actions is-loading">CARREGANDO AS AÇÕES DO PLANO...</div>
                        ) : planLoadError ? (
                          <div className="rnc-report-no-actions is-error"><span>{upper(planLoadError)}</span><button type="button" onClick={retryPlanLoad}>TENTAR NOVAMENTE</button></div>
                        ) : selectedActions.length ? (
                          <div className="rnc-report-action-list">{selectedActions.map(renderActionCard)}</div>
                        ) : (
                          <div className="rnc-report-no-actions">NENHUMA AÇÃO CADASTRADA PARA ESTE PLANO.</div>
                        )}
                      </div>
                    </section>
                  ) : (
                    <section className="rnc-report-section rnc-report-plan-pending">
                      <div className="rnc-report-section-head"><span>{planNumber}</span><h3>PLANO DE AÇÃO</h3></div>
                      <div className="rnc-report-pending-box"><strong>PLANO DE AÇÃO PENDENTE</strong><p>ESTA RNC AINDA NÃO FOI RESPONDIDA. A CAUSA RAIZ E AS AÇÕES CORRETIVAS AINDA NÃO FORAM DEFINIDAS.</p></div>
                    </section>
                  )}

                  {completedActions.length > 0 && (
                    <section className="rnc-report-section rnc-report-conclusion">
                      <div className="rnc-report-section-head"><span>{conclusionNumber}</span><h3>CONCLUSÕES DAS AÇÕES</h3></div>
                      <p className="rnc-report-conclusion-intro">REGISTROS INDIVIDUAIS DE CONCLUSÃO, COM SEUS DETALHAMENTOS E EVIDÊNCIAS FOTOGRÁFICAS.</p>
                      <div className="rnc-report-conclusion-list">{completedActions.map(renderConclusionCard)}</div>
                    </section>
                  )}

                  <footer className="rnc-report-paper-footer">
                    <span>GESTÃO DA QUALIDADE AGRÍCOLA · AGROVALE</span>
                    <span>RNC #{selected.id} · GERADO EM {formatDate(new Date().toISOString(), true)}</span>
                  </footer>
                </article>
              </div>
            ) : (
              <div className="rnc-report-no-selection">Selecione uma RNC.</div>
            )}
          </section>
        </div>
      </main>

      {tagModalOpen && (
        <div className="rnc-report-tag-modal" onMouseDown={(event) => { if (event.target === event.currentTarget) setTagModalOpen(false); }}>
          <section className="rnc-report-tag-dialog" role="dialog" aria-modal="true" aria-label="Filtrar por tags">
            <header>
              <div><span>Classificação das ocorrências</span><h2>Filtrar por tags</h2><p>Selecione uma ou mais tags. A lista exibirá RNCs que possuam todas as tags escolhidas.</p></div>
              <button type="button" onClick={() => setTagModalOpen(false)}>×</button>
            </header>
            <div className="rnc-report-tag-search">
              <input type="search" value={tagSearch} onChange={(event) => setTagSearch(event.target.value)} placeholder="Buscar tag pelo nome..." />
              <span>{filteredTagCatalog.length} encontrada(s)</span>
            </div>
            <div className="rnc-report-tag-grid">
              {filteredTagCatalog.length ? filteredTagCatalog.map((tag) => {
                const active = selectedTagIds.includes(Number(tag.id));
                return <button type="button" key={tag.id} className={active ? 'is-selected' : ''} style={{ '--filter-tag': tag.cor || '#64748B' }} onClick={() => toggleTagFilter(tag.id)} aria-pressed={active}><span>{upper(tag.nome)}</span><b>{active ? '✓' : '+'}</b></button>;
              }) : <div className="rnc-report-tag-empty">Nenhuma tag encontrada.</div>}
            </div>
            <footer>
              <div><strong>{selectedTagIds.length}</strong><span>tag(s) selecionada(s)</span></div>
              <div>
                {selectedTagIds.length > 0 && <button type="button" className="is-clear" onClick={() => setSelectedTagIds([])}>LIMPAR</button>}
                <button type="button" className="is-confirm" onClick={() => setTagModalOpen(false)}>APLICAR FILTRO</button>
              </div>
            </footer>
          </section>
        </div>
      )}

      {mobileListOpen && (
        <div className="rnc-report-mobile-modal" onMouseDown={(event) => { if (event.target === event.currentTarget) setMobileListOpen(false); }}>
          <section className="rnc-report-mobile-dialog" role="dialog" aria-modal="true" aria-label="Selecionar RNC">
            <header>
              <div><span>Consulta de ocorrências</span><h2>Selecionar RNC</h2><p>Filtre pelo status e toque na ocorrência desejada.</p></div>
              <button type="button" onClick={() => setMobileListOpen(false)}>×</button>
            </header>
            <div className="rnc-report-mobile-status">
              <button type="button" className={`is-all ${isAllStatusFilter ? 'is-selected' : ''}`} onClick={selectAllStatuses}><b>T</b><small>Todos</small></button>
              {[
                [STATUS.PENDENTE, 'P', 'Pendente'],
                [STATUS.ANDAMENTO, 'A', 'Andamento'],
                [STATUS.CONCLUIDO, 'C', 'Concluído'],
                [STATUS.ATRASADO, 'A', 'Atrasado'],
              ].map(([status, initial, label]) => (
                <button type="button" key={status} className={`is-${status.toLowerCase()} ${statusFilters.length === 1 && statusFilters[0] === status ? 'is-selected' : ''}`} onClick={() => toggleStatus(status)} title={label}><b>{initial}</b><small>{label}</small></button>
              ))}
            </div>
            <div className="rnc-report-mobile-list">
              {filtered.length ? filtered.map((item) => (
                <button type="button" key={item.id} className={Number(selected?.id) === Number(item.id) ? 'is-selected' : ''} onClick={() => selectRecord(item)}>
                  <strong>#{item.id}</strong>
                  <span><b>{upper(item.campo, 'CAMPO NÃO INFORMADO')}</b><small>{upper(item.area, 'ÁREA NÃO INFORMADA')} · {formatDate(item.data_ocorrencia)}</small></span>
                  <em className={`is-${String(item.status_rnc).toLowerCase()}`}>{getStatusLabel(item.status_rnc)}</em>
                </button>
              )) : <div>Nenhuma RNC encontrada para o filtro selecionado.</div>}
            </div>
            <footer><button type="button" onClick={() => setMobileListOpen(false)}>FECHAR</button></footer>
          </section>
        </div>
      )}
    </div>
  );
};

export default RNCRelatorio;
