import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../../lib/supabaseClient';
import { useRNCAuth } from '../../../lib/RNCAuthContext';
import RNCHeader from '../../../components/RNC/RNCHeader';
import RNCSideBar from '../../../components/RNC/RNCSideBar';
import './RNCGerenciar.css';

const STATUS = {
  PENDENTE: 'PENDENTE',
  ANDAMENTO: 'ANDAMENTO',
  ATRASADO: 'ATRASADO',
  CONCLUIDO: 'CONCLUIDO',
  CONCLUIDO_ATRASO: 'CONCLUIDO_ATRASO',
};

const STATUS_LABELS = {
  PENDENTE: 'PENDENTE',
  ANDAMENTO: 'EM ANDAMENTO',
  ATRASADO: 'ATRASADO',
  CONCLUIDO: 'CONCLUÍDO',
  CONCLUIDO_ATRASO: 'CONCLUÍDO COM ATRASO',
};

const CLOSED_STATUS = new Set([STATUS.CONCLUIDO, STATUS.CONCLUIDO_ATRASO]);
const BUCKET_RNC = 'rnc-imagens';
const BUCKET_FILES = 'rnc-arquivos';

const toArray = (value) => {
  if (Array.isArray(value)) return value.filter((item) => item !== null && item !== undefined && item !== '');
  if (value === null || value === undefined || value === '' || value === '[]' || value === '{}') return [];
  if (typeof value === 'number') return [value];
  if (typeof value !== 'string') return [];

  const text = value.trim();
  if (!text) return [];

  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : parsed == null ? [] : [parsed];
  } catch {
    return text.startsWith('{') && text.endsWith('}')
      ? text.slice(1, -1).split(',').map((item) => item.replace(/^"|"$/g, '').trim()).filter(Boolean)
      : [text];
  }
};

const normalizeStatus = (value) => String(value || '').trim().toUpperCase();
const getStatusLabel = (value) => STATUS_LABELS[normalizeStatus(value)] || normalizeStatus(value || 'NÃO INFORMADO');
const isClosed = (action) => CLOSED_STATUS.has(normalizeStatus(action?.status)) || Boolean(action?.dt_conclusao);

const getRncStatus = (item) => {
  if (!item?.plano) return STATUS.PENDENTE;
  const status = normalizeStatus(item.plano.status);
  if (Object.values(STATUS).includes(status)) return status;
  return STATUS.ANDAMENTO;
};

const formatDate = (value, includeTime = false) => {
  if (!value) return 'NÃO INFORMADA';
  const raw = String(value);
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T12:00:00-03:00` : raw);
  if (Number.isNaN(date.getTime())) return raw;

  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    ...(includeTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(date);
};

const getFileName = (path) => {
  const name = String(path || '').split('/').pop() || 'ARQUIVO';
  return name.replace(/^[0-9a-f-]{36}-/i, '').replace(/[_-]+/g, ' ');
};

const parseRpcObject = (data) => {
  if (typeof data === 'string') {
    try {
      return JSON.parse(data);
    } catch {
      return null;
    }
  }
  if (Array.isArray(data)) return data[0] || null;
  return data && typeof data === 'object' ? data : null;
};

const uniquePaths = (paths) => [...new Set(toArray(paths).filter((path) => typeof path === 'string' && path.trim()))];

const RNCGerenciar = () => {
  const navigate = useNavigate();
  const { user, loading: authLoading, isAdmin } = useRNCAuth();

  const [isSidebarOpen, setSidebarOpen] = useState(false);
  const [records, setRecords] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [planLoading, setPlanLoading] = useState(false);
  const [planError, setPlanError] = useState('');
  const [planReloadKey, setPlanReloadKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('TODOS');
  const [mobilePickerOpen, setMobilePickerOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState(null);
  const [confirmText, setConfirmText] = useState('');
  const [zoomImage, setZoomImage] = useState(null);
  const [pendingStorageCleanup, setPendingStorageCleanup] = useState(null);

  const imageUrl = (path) => supabase.storage.from(BUCKET_RNC).getPublicUrl(path).data.publicUrl;
  const archiveUrl = (path) => supabase.storage.from(BUCKET_FILES).getPublicUrl(path).data.publicUrl;

  useEffect(() => {
    if (!authLoading && (!user || !isAdmin)) navigate('/rnc', { replace: true });
  }, [authLoading, user, isAdmin, navigate]);

  const loadData = useCallback(async (keepSelected = true) => {
    if (!user?.id || !isAdmin) return;

    setLoading(true);
    setError('');

    let recordsResult;
    let plansResult;
    try {
      [recordsResult, plansResult] = await Promise.all([
        supabase.rpc('rnc_listar_registros_publico'),
        supabase.rpc('rnc_listar_planos_publico'),
      ]);
    } catch (loadError) {
      setError(loadError?.message || 'NÃO FOI POSSÍVEL CONECTAR AO SUPABASE.');
      setLoading(false);
      return;
    }

    if (recordsResult.error) {
      setRecords([]);
      setSelectedId(null);
      setError(recordsResult.error.message || 'NÃO FOI POSSÍVEL CARREGAR AS RNCs.');
      setLoading(false);
      return;
    }

    const plansByRnc = new Map();
    if (!plansResult.error) {
      toArray(plansResult.data).forEach((plan) => {
        const rncId = Number(plan.id_rnc);
        if (!Number.isFinite(rncId) || plansByRnc.has(rncId)) return;
        plansByRnc.set(rncId, {
          ...plan,
          acoes: [],
          _acoesCarregadas: false,
        });
      });
    }

    const normalized = toArray(recordsResult.data)
      .map((item) => ({
        ...item,
        imagens: toArray(item.imagens),
        tags: toArray(item.tags),
        tags_detalhes: toArray(item.tags_detalhes),
        plano: plansByRnc.get(Number(item.id)) || null,
      }))
      .sort((a, b) =>
        new Date(b.data_criacao || b.data_ocorrencia || 0).getTime() - new Date(a.data_criacao || a.data_ocorrencia || 0).getTime()
        || Number(b.id) - Number(a.id)
      );

    setRecords(normalized);
    setSelectedId((current) =>
      keepSelected && normalized.some((item) => Number(item.id) === Number(current))
        ? current
        : normalized[0]?.id ?? null
    );

    if (plansResult.error) {
      setError('AS RNCs FORAM CARREGADAS, MAS NÃO FOI POSSÍVEL CONSULTAR OS PLANOS DE AÇÃO.');
    }

    setLoading(false);
  }, [user?.id, isAdmin]);

  useEffect(() => {
    if (authLoading) return;
    if (!user || !isAdmin) return;
    loadData(false);
  }, [authLoading, user, isAdmin, loadData]);

  const selected = useMemo(
    () => records.find((item) => Number(item.id) === Number(selectedId)) || null,
    [records, selectedId]
  );

  useEffect(() => {
    const rncId = Number(selected?.id);
    const planId = Number(selected?.plano?.id);

    if (!rncId || !planId) {
      setPlanLoading(false);
      setPlanError('');
      return undefined;
    }

    if (selected.plano?._acoesCarregadas) {
      setPlanLoading(false);
      setPlanError('');
      return undefined;
    }

    const userId = Number(user?.id);
    if (!Number.isFinite(userId) || userId <= 0) {
      setPlanLoading(false);
      setPlanError('NÃO FOI POSSÍVEL IDENTIFICAR O USUÁRIO ADMINISTRADOR.');
      return undefined;
    }

    let active = true;
    setPlanLoading(true);
    setPlanError('');

    const fetchPlan = async () => {
      const { data, error: rpcError } = await supabase.rpc('rnc_obter_plano_completo', {
        p_usuario_id: userId,
        p_rnc_id: rncId,
      });

      if (!active) return;

      if (rpcError) {
        setPlanError(rpcError.message || 'NÃO FOI POSSÍVEL CARREGAR AS AÇÕES DO PLANO.');
        setPlanLoading(false);
        return;
      }

      const completePlan = parseRpcObject(data);
      if (!completePlan?.id) {
        setPlanError('A CONSULTA NÃO RETORNOU UM PLANO VÁLIDO.');
        setPlanLoading(false);
        return;
      }

      const hydratedPlan = {
        ...selected.plano,
        ...completePlan,
        acoes: toArray(completePlan.acoes).filter((action) => action && typeof action === 'object'),
        arquivos_plano: toArray(completePlan.arquivos_plano),
        imagens_conclusao: toArray(completePlan.imagens_conclusao),
        _acoesCarregadas: true,
      };

      setRecords((current) => current.map((record) =>
        Number(record.id) === rncId ? { ...record, plano: hydratedPlan } : record
      ));
      setPlanLoading(false);
      setPlanError('');
    };

    fetchPlan().catch((exception) => {
      if (!active) return;
      setPlanError(exception?.message || 'ERRO AO CONSULTAR O PLANO DE AÇÃO.');
      setPlanLoading(false);
    });

    return () => { active = false; };
  }, [selected?.id, selected?.plano?.id, selected?.plano?._acoesCarregadas, user?.id, planReloadKey]);

  const filteredRecords = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('pt-BR');
    return records.filter((item) => {
      const status = getRncStatus(item);
      const statusMatch = statusFilter === 'TODOS'
        || (statusFilter === STATUS.CONCLUIDO && CLOSED_STATUS.has(status))
        || status === statusFilter;
      const textMatch = !term || [item.id, item.cod_campo, item.campo, item.area, item.desc_rnc]
        .some((value) => String(value || '').toLocaleLowerCase('pt-BR').includes(term));
      return statusMatch && textMatch;
    });
  }, [records, search, statusFilter]);

  const counts = useMemo(() => records.reduce((acc, item) => {
    const status = getRncStatus(item);
    acc.total += 1;
    if (status === STATUS.PENDENTE) acc.pendente += 1;
    else if (status === STATUS.ANDAMENTO) acc.andamento += 1;
    else if (status === STATUS.ATRASADO) acc.atrasado += 1;
    else if (CLOSED_STATUS.has(status)) acc.concluido += 1;
    return acc;
  }, { total: 0, pendente: 0, andamento: 0, atrasado: 0, concluido: 0 }), [records]);

  const selectRecord = (item) => {
    setSelectedId(item.id);
    setMobilePickerOpen(false);
    setError('');
    setSuccess('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const refresh = async () => {
    await loadData(true);
    setPlanReloadKey((current) => current + 1);
  };

  const openConfirm = (action) => {
    setConfirmAction(action);
    setConfirmText('');
    setError('');
  };

  const closeConfirm = () => {
    if (saving) return;
    setConfirmAction(null);
    setConfirmText('');
  };

  const removeStorageBundle = async (data) => {
    const payload = parseRpcObject(data) || {};
    const rncPaths = uniquePaths(payload.paths_rnc_imagens);
    const archivePaths = uniquePaths(payload.paths_arquivos);
    const failures = [];

    if (rncPaths.length) {
      const { error: storageError } = await supabase.storage.from(BUCKET_RNC).remove(rncPaths);
      if (storageError) failures.push(`${BUCKET_RNC}: ${storageError.message}`);
    }

    if (archivePaths.length) {
      const { error: storageError } = await supabase.storage.from(BUCKET_FILES).remove(archivePaths);
      if (storageError) failures.push(`${BUCKET_FILES}: ${storageError.message}`);
    }

    return { rncPaths, archivePaths, failures };
  };

  const runAdminRpc = async (name, params) => {
    const { data, error: rpcError } = await supabase.rpc(name, params);
    if (rpcError?.code === 'PGRST202') {
      throw new Error(
        `A função ${name} não está disponível no schema cache do Supabase. ` +
        'Execute o arquivo RNCGerenciar_ADMIN_CORRIGIDO.sql no SQL Editor do projeto e atualize a página. ' +
        `Detalhe técnico: ${rpcError.message || 'RPC não encontrada.'}`
      );
    }
    if (rpcError) throw rpcError;
    return data;
  };

  const retryStorageCleanup = async () => {
    if (!pendingStorageCleanup || saving) return;
    setSaving(true);
    setError('');
    try {
      const result = await removeStorageBundle({
        paths_rnc_imagens: pendingStorageCleanup.rncPaths,
        paths_arquivos: pendingStorageCleanup.archivePaths,
      });
      if (result.failures.length) {
        setError(`AINDA HÁ OBJETOS QUE NÃO PUDERAM SER REMOVIDOS: ${result.failures.join(' | ')}`);
      } else {
        setPendingStorageCleanup(null);
        setSuccess('LIMPEZA DO STORAGE CONCLUÍDA.');
      }
    } catch (cleanupError) {
      setError(cleanupError?.message || 'NÃO FOI POSSÍVEL REPETIR A LIMPEZA DO STORAGE.');
    } finally {
      setSaving(false);
    }
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction || !selected || saving) return;

    if (confirmAction.confirmPhrase && confirmText.trim() !== confirmAction.confirmPhrase) {
      setError(`DIGITE EXATAMENTE "${confirmAction.confirmPhrase}" PARA CONFIRMAR.`);
      return;
    }

    setSaving(true);
    setError('');
    setSuccess('');

    const userId = Number(user.id);
    let message = '';
    let rpcData = null;
    let deleteRnc = false;

    try {
      switch (confirmAction.type) {
        case 'remove-one':
          rpcData = await runAdminRpc('rnc_admin_v2_remover_anexo', {
            p_caminho: confirmAction.path,
            p_id: Number(confirmAction.entityId),
            p_tipo: confirmAction.attachmentType,
            p_usuario_id: userId,
          });
          message = 'ANEXO REMOVIDO COM SUCESSO.';
          break;

        case 'clear-attachments':
          rpcData = await runAdminRpc('rnc_admin_v2_limpar_anexos', {
            p_id: Number(confirmAction.entityId),
            p_tipo: confirmAction.attachmentType,
            p_usuario_id: userId,
          });
          message = 'ANEXOS DA SEÇÃO REMOVIDOS COM SUCESSO.';
          break;

        case 'reopen-action':
          rpcData = await runAdminRpc('rnc_admin_v2_reabrir_acao', {
            p_acao_id: Number(confirmAction.entityId),
            p_usuario_id: userId,
          });
          message = 'CONCLUSÃO REMOVIDA. A AÇÃO FOI REABERTA E O PLANO TEVE O STATUS RECALCULADO.';
          break;

        case 'delete-action':
          rpcData = await runAdminRpc('rnc_admin_v2_excluir_acao', {
            p_acao_id: Number(confirmAction.entityId),
            p_usuario_id: userId,
          });
          message = 'AÇÃO EXCLUÍDA. O STATUS DO PLANO FOI RECALCULADO.';
          break;

        case 'delete-plan':
          rpcData = await runAdminRpc('rnc_admin_v2_excluir_plano', {
            p_plano_id: Number(confirmAction.entityId),
            p_usuario_id: userId,
          });
          message = 'PLANO EXCLUÍDO. A RNC VOLTOU PARA PENDENTE.';
          break;

        case 'delete-rnc':
          rpcData = await runAdminRpc('rnc_admin_v2_excluir_rnc', {
            p_rnc_id: Number(confirmAction.entityId),
            p_usuario_id: userId,
          });
          message = `RNC #${confirmAction.entityId} EXCLUÍDA DEFINITIVAMENTE.`;
          deleteRnc = true;
          break;

        default:
          throw new Error('OPERAÇÃO ADMINISTRATIVA NÃO RECONHECIDA.');
      }

      const storageResult = await removeStorageBundle(rpcData);
      setConfirmAction(null);
      setConfirmText('');

      if (deleteRnc) setSelectedId(null);
      await loadData(!deleteRnc);

      if (storageResult.failures.length) {
        setPendingStorageCleanup({
          rncPaths: storageResult.rncPaths,
          archivePaths: storageResult.archivePaths,
        });
        setError(`DADOS ATUALIZADOS, MAS NÃO FOI POSSÍVEL REMOVER TODOS OS OBJETOS DO STORAGE. ${storageResult.failures.join(' | ')}`);
        setSuccess('');
      } else {
        setPendingStorageCleanup(null);
        setSuccess(message);
      }
    } catch (actionError) {
      setError(actionError?.message || 'NÃO FOI POSSÍVEL EXECUTAR A OPERAÇÃO ADMINISTRATIVA.');
    } finally {
      setSaving(false);
    }
  };

  const requestRemoveOne = (attachmentType, entityId, path, label) => openConfirm({
    type: 'remove-one',
    attachmentType,
    entityId,
    path,
    title: 'Remover anexo?',
    description: `O arquivo "${getFileName(path)}" será removido do registro e do Storage.`,
    confirmLabel: 'REMOVER ANEXO',
    itemLabel: label,
  });

  const requestClear = (attachmentType, entityId, count, label) => openConfirm({
    type: 'clear-attachments',
    attachmentType,
    entityId,
    title: `Limpar ${label.toLowerCase()}?`,
    description: `${count} anexo(s) serão removidos do registro e do Storage. Esta operação não altera o status da RNC, do plano ou da ação.`,
    confirmLabel: 'LIMPAR ANEXOS',
  });

  const requestReopenAction = (action) => openConfirm({
    type: 'reopen-action',
    entityId: action.id,
    title: `Reabrir ação #${action.id}?`,
    description: 'O detalhamento, a data, o usuário e as imagens da conclusão serão removidos. A ação será recalculada como EM ANDAMENTO ou ATRASADA conforme o prazo. A tarefa e os demais dados 5W2H serão preservados.',
    confirmLabel: 'REABRIR AÇÃO',
  });

  const requestDeleteAction = (action) => openConfirm({
    type: 'delete-action',
    entityId: action.id,
    title: `Excluir ação #${action.id}?`,
    description: 'A ação será excluída definitivamente, incluindo anexos e evidências de conclusão. O plano continuará existindo e terá o status recalculado.',
    confirmPhrase: 'EXCLUIR AÇÃO',
    confirmLabel: 'EXCLUIR AÇÃO',
  });

  const requestDeletePlan = () => openConfirm({
    type: 'delete-plan',
    entityId: selected?.plano?.id,
    title: `Excluir o plano da RNC #${selected?.id}?`,
    description: 'O plano, todas as ações, conclusões, imagens e arquivos vinculados serão excluídos. A RNC será mantida e voltará para PENDENTE, permitindo criar um novo plano.',
    confirmPhrase: 'EXCLUIR PLANO',
    confirmLabel: 'EXCLUIR PLANO',
  });

  const requestDeleteRnc = () => openConfirm({
    type: 'delete-rnc',
    entityId: selected?.id,
    title: `Excluir definitivamente a RNC #${selected?.id}?`,
    description: 'O registro da ocorrência, plano, ações, conclusões, imagens e arquivos relacionados serão excluídos. Esta operação não poderá ser desfeita.',
    confirmPhrase: String(selected?.id ?? ''),
    confirmLabel: 'EXCLUIR RNC DEFINITIVAMENTE',
  });

  const renderStatus = (status) => (
    <span className={`rnc-manage-status is-${normalizeStatus(status).toLowerCase()}`}>
      {getStatusLabel(status)}
    </span>
  );

  const renderFileList = (paths, type, entityId, title) => {
    const files = toArray(paths);
    if (!files.length) return <div className="rnc-manage-empty-inline">Nenhum arquivo anexado.</div>;

    return (
      <div className="rnc-manage-file-list">
        {files.map((path, index) => (
          <div className="rnc-manage-file" key={`${path}-${index}`}>
            <a href={archiveUrl(path)} target="_blank" rel="noreferrer" title={getFileName(path)}>
              <span className="rnc-manage-file-icon" aria-hidden="true">↗</span>
              <span className="rnc-manage-file-name">{getFileName(path)}</span>
            </a>
            <button
              type="button"
              className="rnc-manage-icon-button is-danger"
              onClick={() => requestRemoveOne(type, entityId, path, title)}
              aria-label={`Remover ${getFileName(path)}`}
              title="Remover arquivo"
            >×</button>
          </div>
        ))}
      </div>
    );
  };

  const renderImageList = (paths, type, entityId, source, title) => {
    const images = toArray(paths);
    if (!images.length) return <div className="rnc-manage-empty-inline">Nenhuma imagem anexada.</div>;

    const urlFor = source === 'rnc' ? imageUrl : archiveUrl;

    return (
      <div className="rnc-manage-image-grid">
        {images.map((path, index) => {
          const url = urlFor(path);
          return (
            <figure className="rnc-manage-image-item" key={`${path}-${index}`}>
              <button type="button" className="rnc-manage-image-preview" onClick={() => setZoomImage(url)}>
                <img src={url} alt={`${title} ${index + 1}`} loading="lazy" />
                <span>{String(index + 1).padStart(2, '0')}</span>
              </button>
              <button
                type="button"
                className="rnc-manage-image-remove"
                onClick={() => requestRemoveOne(type, entityId, path, title)}
                aria-label={`Remover imagem ${index + 1}`}
                title="Remover imagem"
              >×</button>
            </figure>
          );
        })}
      </div>
    );
  };

  if (authLoading || !user || !isAdmin) {
    return <div className="rnc-manage-loading">VALIDANDO ACESSO ADMINISTRATIVO...</div>;
  }

  const plan = selected?.plano || null;
  const actions = toArray(plan?.acoes);
  const totalActions = Number(plan?.total_acoes ?? actions.length ?? 0);
  const completedActions = actions.filter(isClosed).length;
  const progress = totalActions > 0 ? Math.round((completedActions / totalActions) * 100) : 0;

  return (
    <div className="rnc-manage-page">
      <RNCHeader onMenuOpen={() => setSidebarOpen(true)} />
      <RNCSideBar isOpen={isSidebarOpen} onClose={() => setSidebarOpen(false)} />

      <main className="rnc-manage-main">
        <section className="rnc-manage-heading">
          <div>
            <span className="rnc-manage-eyebrow">CENTRAL ADMINISTRATIVA · QUALIDADE AGRÍCOLA</span>
            <h1>Gerenciamento de RNCs</h1>
            <p>Consulte, corrija e faça a manutenção de cada ocorrência, plano, ação e evidência.</p>
          </div>
          <div className="rnc-manage-heading-actions">
            <button type="button" className="rnc-manage-button is-secondary" onClick={() => navigate('/rnc')}>VOLTAR À HOME</button>
            <button type="button" className="rnc-manage-button is-primary" onClick={refresh} disabled={loading || saving}>↻ ATUALIZAR</button>
          </div>
        </section>

        {error && <div className="rnc-manage-message is-error" role="alert"><strong>ATENÇÃO</strong><span>{error}</span>{pendingStorageCleanup && <button type="button" className="rnc-manage-button is-secondary" onClick={retryStorageCleanup} disabled={saving}>REPETIR LIMPEZA DO STORAGE</button>}</div>}
        {success && <div className="rnc-manage-message is-success" role="status"><strong>CONCLUÍDO</strong><span>{success}</span></div>}

        <section className="rnc-manage-stats" aria-label="Resumo das RNCs">
          <article><span>TOTAL DE RNCs</span><strong>{counts.total}</strong><small>REGISTROS CADASTRADOS</small></article>
          <article className="is-pending"><span>PENDENTES</span><strong>{counts.pendente}</strong><small>SEM PLANO DE AÇÃO</small></article>
          <article className="is-progress"><span>EM ACOMPANHAMENTO</span><strong>{counts.andamento + counts.atrasado}</strong><small>{counts.atrasado} ATRASADA(S)</small></article>
          <article className="is-complete"><span>CONCLUÍDAS</span><strong>{counts.concluido}</strong><small>COM OU SEM ATRASO</small></article>
        </section>

        <button type="button" className="rnc-manage-mobile-picker" onClick={() => setMobilePickerOpen(true)}>
          <span><strong>SELECIONAR RNC</strong><small>{selected ? `#${selected.id} · ${selected.campo || 'CAMPO NÃO INFORMADO'}` : 'NENHUMA RNC SELECIONADA'}</small></span>
          <b aria-hidden="true">⌕</b>
        </button>

        <div className="rnc-manage-layout">
          <aside className="rnc-manage-list-panel">
            <div className="rnc-manage-list-head">
              <div><span>BASE DE OCORRÊNCIAS</span><strong>Mapa de RNCs</strong><small>{filteredRecords.length} de {records.length} registros</small></div>
              <span className="rnc-manage-list-total">{records.length}</span>
            </div>
            <div className="rnc-manage-list-filters">
              <label className="rnc-manage-search"><span>BUSCAR</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nº, campo, área ou descrição..." /></label>
              <label className="rnc-manage-status-filter"><span>STATUS</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="TODOS">Todos os status</option><option value="PENDENTE">Pendente</option><option value="ANDAMENTO">Em andamento</option><option value="ATRASADO">Atrasado</option><option value="CONCLUIDO">Concluído</option></select></label>
            </div>
            <div className="rnc-manage-record-list">
              {loading ? <div className="rnc-manage-list-empty">CARREGANDO REGISTROS...</div> : filteredRecords.length ? filteredRecords.map((item) => {
                const status = getRncStatus(item);
                return (
                  <button type="button" key={item.id} className={Number(selectedId) === Number(item.id) ? 'is-selected' : ''} onClick={() => selectRecord(item)}>
                    <span className="rnc-manage-record-id">#{item.id}</span>
                    <span className="rnc-manage-record-copy"><strong>{String(item.campo || 'CAMPO NÃO INFORMADO').toUpperCase()}</strong><small>{String(item.area || 'ÁREA NÃO INFORMADA').toUpperCase()} · {formatDate(item.data_ocorrencia)}</small></span>
                    <span className={`rnc-manage-record-status is-${status.toLowerCase()}`}>{getStatusLabel(status)}</span>
                  </button>
                );
              }) : <div className="rnc-manage-list-empty">NENHUMA RNC ENCONTRADA.</div>}
            </div>
          </aside>

          <section className="rnc-manage-workspace">
            {!selected ? (
              <div className="rnc-manage-empty-state"><span>RNC</span><strong>Selecione uma ocorrência</strong><p>O painel exibirá os dados, o plano, as ações e todas as opções de manutenção.</p></div>
            ) : (
              <>
                <header className="rnc-manage-selected-head">
                  <div className="rnc-manage-selected-id"><span>OCORRÊNCIA SELECIONADA</span><strong>RNC #{selected.id}</strong></div>
                  <div className="rnc-manage-selected-details"><h2>{String(selected.campo || 'CAMPO NÃO INFORMADO').toUpperCase()}</h2><p>{String(selected.area || 'ÁREA NÃO INFORMADA').toUpperCase()} · ABERTA EM {formatDate(selected.data_ocorrencia)}</p></div>
                  {renderStatus(getRncStatus(selected))}
                </header>

                <section className="rnc-manage-panel">
                  <div className="rnc-manage-panel-heading">
                    <div><span className="rnc-manage-step">01</span><div><small>DADOS ORIGINAIS</small><h3>Ocorrência</h3></div></div>
                    <span className="rnc-manage-counter">{toArray(selected.imagens).length} FOTO(S)</span>
                  </div>
                  <div className="rnc-manage-data-grid">
                    <div><small>CÓDIGO DO CAMPO</small><strong>{selected.cod_campo || 'NÃO INFORMADO'}</strong></div>
                    <div><small>RESPONSÁVEL</small><strong>{selected.responsavel || 'NÃO INFORMADO'}</strong></div>
                    <div><small>REGISTRADO POR</small><strong>{selected.usuario_criacao || 'NÃO INFORMADO'}</strong></div>
                    <div><small>DATA DE CADASTRO</small><strong>{formatDate(selected.data_criacao, true)}</strong></div>
                    <div className="is-wide"><small>DESCRIÇÃO DA NÃO CONFORMIDADE</small><p>{selected.desc_rnc || 'SEM DESCRIÇÃO REGISTRADA.'}</p></div>
                  </div>
                  <div className="rnc-manage-section-subhead"><div><strong>Imagens da ocorrência</strong><small>Armazenadas no bucket {BUCKET_RNC}</small></div>{toArray(selected.imagens).length > 0 && <button type="button" className="rnc-manage-button is-danger-outline" onClick={() => requestClear('RNC_IMAGENS', selected.id, toArray(selected.imagens).length, 'imagens da ocorrência')}>LIMPAR TODAS</button>}</div>
                  {renderImageList(selected.imagens, 'RNC_IMAGEM', selected.id, 'rnc', 'EVIDÊNCIA DA OCORRÊNCIA')}
                </section>

                <section className="rnc-manage-panel">
                  <div className="rnc-manage-panel-heading">
                    <div><span className="rnc-manage-step">02</span><div><small>TRATATIVA E CAUSA RAIZ</small><h3>Plano de ação</h3></div></div>
                    {plan && <div className="rnc-manage-panel-actions"><span className="rnc-manage-counter">{totalActions} AÇÃO(ÕES)</span><button type="button" className="rnc-manage-button is-danger-outline" onClick={requestDeletePlan}>EXCLUIR PLANO</button></div>}
                  </div>

                  {!plan ? (
                    <div className="rnc-manage-no-plan"><span>—</span><div><strong>Esta RNC não possui plano de ação.</strong><p>Ela está no estágio inicial. Não há ações, conclusões ou anexos de plano para gerenciar.</p></div></div>
                  ) : (
                    <>
                      <div className="rnc-manage-plan-info">
                        <div className="rnc-manage-root-cause"><small>CAUSA RAIZ IDENTIFICADA</small><p>{plan.causa_raiz || 'NÃO INFORMADA'}</p></div>
                        <div className="rnc-manage-plan-meta">
                          <div><small>STATUS DO PLANO</small>{renderStatus(plan.status)}</div>
                          <div><small>CRIADO EM</small><strong>{formatDate(plan.dt_criacao, true)}</strong></div>
                          <div><small>ÚLTIMA ATUALIZAÇÃO</small><strong>{formatDate(plan.dt_atualizacao, true)}</strong></div>
                          <div><small>CONCLUSÃO DO PLANO</small><strong>{plan.dt_conclusao ? formatDate(plan.dt_conclusao) : 'EM ABERTO'}</strong></div>
                        </div>
                      </div>

                      <div className="rnc-manage-section-subhead"><div><strong>Arquivos anexados ao plano</strong><small>{toArray(plan.arquivos_plano).length} arquivo(s) · bucket {BUCKET_FILES}</small></div>{toArray(plan.arquivos_plano).length > 0 && <button type="button" className="rnc-manage-button is-danger-outline" onClick={() => requestClear('PLANO_ARQUIVOS', plan.id, toArray(plan.arquivos_plano).length, 'arquivos do plano')}>LIMPAR TODOS</button>}</div>
                      {renderFileList(plan.arquivos_plano, 'PLANO_ARQUIVO', plan.id, 'ARQUIVO DO PLANO')}

                      {toArray(plan.imagens_conclusao).length > 0 && (
                        <>
                          <div className="rnc-manage-section-subhead"><div><strong>Evidências antigas do plano</strong><small>Campo legado; as novas conclusões pertencem às ações</small></div><button type="button" className="rnc-manage-button is-danger-outline" onClick={() => requestClear('PLANO_IMAGENS', plan.id, toArray(plan.imagens_conclusao).length, 'imagens antigas do plano')}>LIMPAR TODAS</button></div>
                          {renderImageList(plan.imagens_conclusao, 'PLANO_IMAGEM', plan.id, 'archive', 'EVIDÊNCIA ANTIGA DO PLANO')}
                        </>
                      )}
                    </>
                  )}
                </section>

                {plan && (
                  <section className="rnc-manage-panel">
                    <div className="rnc-manage-panel-heading">
                      <div><span className="rnc-manage-step">03</span><div><small>DETALHAMENTO 5W2H E HISTÓRICO</small><h3>Ações e conclusões</h3></div></div>
                      {actions.length > 0 && <span className="rnc-manage-counter">{completedActions}/{actions.length} CONCLUÍDAS</span>}
                    </div>
                    {planLoading ? (
                      <div className="rnc-manage-loading-inline"><span className="rnc-manage-spinner"/> CARREGANDO AÇÕES E EVIDÊNCIAS...</div>
                    ) : planError ? (
                      <div className="rnc-manage-error-inline"><span>{planError}</span><button type="button" className="rnc-manage-button is-secondary" onClick={() => setPlanReloadKey((current) => current + 1)}>TENTAR NOVAMENTE</button></div>
                    ) : actions.length === 0 ? (
                      <div className="rnc-manage-empty-inline">O plano não possui ações cadastradas. Você pode excluir o plano para retornar a RNC ao estágio inicial.</div>
                    ) : (
                      <>
                        <div className="rnc-manage-progress"><div><span>PROGRESSO DAS AÇÕES</span><strong>{progress}%</strong></div><div className="rnc-manage-progress-track"><span style={{ width: `${progress}%` }}/></div></div>
                        <div className="rnc-manage-action-list">
                          {actions.map((action, index) => {
                            const actionImages = toArray(action.imagens_conclusao);
                            const actionFiles = toArray(action.arquivos_acao);
                            const closed = isClosed(action);
                            return (
                              <details className={`rnc-manage-action-card ${closed ? 'is-closed' : ''}`} key={action.id || index} open={index === 0}>
                                <summary>
                                  <span className="rnc-manage-action-index">{String(index + 1).padStart(2, '0')}</span>
                                  <span className="rnc-manage-action-title"><small>AÇÃO #{action.id || index + 1}</small><strong>{String(action.oque || 'AÇÃO NÃO INFORMADA').toUpperCase()}</strong></span>
                                  <span className={`rnc-manage-action-state is-${normalizeStatus(action.status).toLowerCase()}`}>{getStatusLabel(action.status)}</span>
                                  <span className="rnc-manage-chevron" aria-hidden="true"/>
                                </summary>

                                <div className="rnc-manage-action-body">
                                  <div className="rnc-manage-action-data">
                                    <div><small>RESPONSÁVEL</small><strong>{action.quem || 'NÃO INFORMADO'}</strong></div>
                                    <div><small>PRAZO</small><strong>{formatDate(action.quando)}</strong></div>
                                    <div><small>LOCAL</small><strong>{action.onde || 'NÃO INFORMADO'}</strong></div>
                                    <div><small>CRIADA EM</small><strong>{formatDate(action.dt_criacao, true)}</strong></div>
                                  </div>
                                  <div className="rnc-manage-5w2h">
                                    <article><small>POR QUE</small><p>{action.porque || 'NÃO INFORMADO'}</p></article>
                                    <article><small>COMO</small><p>{action.como || 'NÃO INFORMADO'}</p></article>
                                    <article><small>QUANTO</small><p>{action.quanto || 'NÃO INFORMADO'}</p></article>
                                  </div>

                                  {closed && (
                                    <section className="rnc-manage-conclusion">
                                      <div className="rnc-manage-conclusion-head"><div><span>REGISTRO DE CONCLUSÃO</span><strong>Conclusão da ação</strong></div><span className="rnc-manage-conclusion-mark">✓</span></div>
                                      <div className="rnc-manage-conclusion-meta">
                                        <div><small>DATA DE CONCLUSÃO</small><strong>{formatDate(action.dt_conclusao, true)}</strong></div>
                                        <div><small>CONCLUÍDA POR</small><strong>{action.usuario_conclusao || `USUÁRIO #${action.id_user_conclusao || 'N/I'}`}</strong></div>
                                      </div>
                                      <div className="rnc-manage-conclusion-description"><small>DETALHAMENTO</small><p>{action.desc_conclusao || 'SEM DETALHAMENTO REGISTRADO.'}</p></div>
                                      <div className="rnc-manage-section-subhead"><div><strong>Evidências da conclusão</strong><small>{actionImages.length} imagem(ns) · bucket {BUCKET_FILES}</small></div>{actionImages.length > 0 && <button type="button" className="rnc-manage-button is-danger-outline" onClick={() => requestClear('ACAO_IMAGENS', action.id, actionImages.length, `evidências da ação #${action.id}`)}>LIMPAR TODAS</button>}</div>
                                      {renderImageList(actionImages, 'ACAO_IMAGEM', action.id, 'archive', `CONCLUSÃO DA AÇÃO ${action.id}`)}
                                    </section>
                                  )}

                                  <div className="rnc-manage-section-subhead"><div><strong>Arquivos da ação</strong><small>{actionFiles.length} arquivo(s) · bucket {BUCKET_FILES}</small></div>{actionFiles.length > 0 && <button type="button" className="rnc-manage-button is-danger-outline" onClick={() => requestClear('ACAO_ARQUIVOS', action.id, actionFiles.length, `arquivos da ação #${action.id}`)}>LIMPAR TODOS</button>}</div>
                                  {renderFileList(actionFiles, 'ACAO_ARQUIVO', action.id, `ARQUIVO DA AÇÃO ${action.id}`)}

                                  <div className="rnc-manage-action-footer">
                                    {closed && <button type="button" className="rnc-manage-button is-warning" onClick={() => requestReopenAction(action)}>↶ REMOVER CONCLUSÃO / REABRIR</button>}
                                    <button type="button" className="rnc-manage-button is-danger-outline" onClick={() => requestDeleteAction(action)}>EXCLUIR AÇÃO</button>
                                  </div>
                                </div>
                              </details>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </section>
                )}

                <section className="rnc-manage-danger-zone">
                  <div className="rnc-manage-danger-icon">!</div>
                  <div className="rnc-manage-danger-copy"><span>OPERAÇÕES IRREVERSÍVEIS</span><h3>Excluir RNC definitivamente</h3><p>Remove a ocorrência, o plano, todas as ações, conclusões, imagens e arquivos vinculados.</p></div>
                  <button type="button" onClick={requestDeleteRnc}>EXCLUIR RNC</button>
                </section>
              </>
            )}
          </section>
        </div>
      </main>

      {mobilePickerOpen && (
        <div className="rnc-manage-modal" onMouseDown={(event) => event.target === event.currentTarget && setMobilePickerOpen(false)}>
          <section className="rnc-manage-picker" role="dialog" aria-modal="true" aria-label="Selecionar RNC">
            <header><div><span>MAPA ADMINISTRATIVO</span><h2>Selecionar RNC</h2></div><button type="button" onClick={() => setMobilePickerOpen(false)}>×</button></header>
            <div className="rnc-manage-picker-filters"><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por número, campo ou área..."/><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="TODOS">Todos os status</option><option value="PENDENTE">Pendente</option><option value="ANDAMENTO">Em andamento</option><option value="ATRASADO">Atrasado</option><option value="CONCLUIDO">Concluído</option></select></div>
            <div className="rnc-manage-picker-list">{filteredRecords.map((item) => <button type="button" key={item.id} onClick={() => selectRecord(item)}><strong>#{item.id}</strong><span><b>{String(item.campo || 'CAMPO NÃO INFORMADO').toUpperCase()}</b><small>{String(item.area || 'ÁREA NÃO INFORMADA').toUpperCase()} · {formatDate(item.data_ocorrencia)}</small></span><em>{getStatusLabel(getRncStatus(item))}</em></button>)}</div>
          </section>
        </div>
      )}

      {confirmAction && (
        <div className="rnc-manage-modal" onMouseDown={(event) => event.target === event.currentTarget && closeConfirm()}>
          <section className="rnc-manage-confirm" role="alertdialog" aria-modal="true" aria-labelledby="rnc-manage-confirm-title">
            <header><div><span>CONFIRMAÇÃO ADMINISTRATIVA</span><h2 id="rnc-manage-confirm-title">{confirmAction.title}</h2></div><button type="button" onClick={closeConfirm} disabled={saving}>×</button></header>
            <div className="rnc-manage-confirm-body"><p>{confirmAction.description}</p>{confirmAction.confirmPhrase && <label><span>PARA CONFIRMAR, DIGITE: <strong>{confirmAction.confirmPhrase}</strong></span><input value={confirmText} onChange={(event) => setConfirmText(event.target.value)} placeholder={confirmAction.confirmPhrase}/></label>}</div>
            <footer><button type="button" className="rnc-manage-button is-secondary" onClick={closeConfirm} disabled={saving}>CANCELAR</button><button type="button" className="rnc-manage-button is-danger" onClick={executeConfirmedAction} disabled={saving}>{saving ? 'PROCESSANDO...' : confirmAction.confirmLabel || 'CONFIRMAR'}</button></footer>
          </section>
        </div>
      )}

      {zoomImage && <div className="rnc-manage-lightbox" onClick={() => setZoomImage(null)}><button type="button" aria-label="Fechar imagem ampliada">×</button><img src={zoomImage} alt="Imagem ampliada"/></div>}
    </div>
  );
};

export default RNCGerenciar;
