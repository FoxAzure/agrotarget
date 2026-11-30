import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../../lib/supabaseClient';
import { useRNCAuth } from '../../../lib/RNCAuthContext';
import RNCHeader from '../../../components/RNC/RNCHeader';
import RNCSideBar from '../../../components/RNC/RNCSideBar';
import './RNCGerenciar.css';

const STATUS_LABELS = {
  PENDENTE: 'Pendente',
  ANDAMENTO: 'Andamento',
  CONCLUIDO: 'Concluído',
  CONCLUIDO_ATRASO: 'Concluído com atraso',
  ATRASADO: 'Atrasado',
};

const EMPTY_RNC_FORM = {
  cod_campo: '',
  campo: '',
  data_ocorrencia: '',
  id_area: '',
  area: '',
  desc_rnc: '',
  responsavel: '',
};

const EMPTY_PLAN_FORM = {
  desc_causa: '',
  desc_acao: '',
  dt_prazo: '',
  responsavel: '',
};

const EMPTY_CONCLUSION_FORM = {
  desc_conclusao: '',
  dt_conclusao: '',
};

const toArray = (value) => {
  if (Array.isArray(value)) return value;
  if (value === null || value === undefined || value === '' || value === '[]' || value === '{}') return [];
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

const toLocalDateTime = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).reduce((acc, part) => ({ ...acc, [part.type]: part.value }), {});
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
};

const getStatus = (item) => {
  if (!item?.plano) return 'PENDENTE';
  return item.plano.status || 'ANDAMENTO';
};

const RNCGerenciar = () => {
  const navigate = useNavigate();
  const { user, loading: authLoading, isAdmin } = useRNCAuth();

  const [isSidebarOpen, setSidebarOpen] = useState(false);
  const [records, setRecords] = useState([]);
  const [areas, setAreas] = useState([]);
  const [tags, setTags] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('TODOS');
  const [mobilePickerOpen, setMobilePickerOpen] = useState(false);
  const [tagModalOpen, setTagModalOpen] = useState(false);
  const [tagSearch, setTagSearch] = useState('');
  const [selectedTagIds, setSelectedTagIds] = useState([]);
  const [editSection, setEditSection] = useState(null);
  const [rncForm, setRncForm] = useState(EMPTY_RNC_FORM);
  const [planForm, setPlanForm] = useState(EMPTY_PLAN_FORM);
  const [conclusionForm, setConclusionForm] = useState(EMPTY_CONCLUSION_FORM);
  const [confirmAction, setConfirmAction] = useState(null);
  const [deleteCode, setDeleteCode] = useState('');
  const [zoomImage, setZoomImage] = useState(null);

  const imageUrl = (path) => supabase.storage.from('rnc-imagens').getPublicUrl(path).data.publicUrl;

  useEffect(() => {
    if (!authLoading && (!user || !isAdmin)) navigate('/rnc', { replace: true });
  }, [authLoading, user, isAdmin, navigate]);

  const loadData = async (keepSelected = true) => {
    if (!user?.id || !isAdmin) return;
    setLoading(true);
    setError('');

    const [mapResult, areasResult, tagsResult] = await Promise.all([
      supabase.rpc('rnc_admin_listar_mapa', { p_usuario_id: Number(user.id) }),
      supabase.rpc('rnc_listar_areas_ativas', { p_usuario_id: Number(user.id) }),
      supabase.rpc('rnc_listar_tags_publico'),
    ]);

    if (mapResult.error) {
      setError(mapResult.error.message || 'Não foi possível carregar o mapa das RNCs.');
      setRecords([]);
    } else {
      const normalized = (mapResult.data || []).map((item) => ({
        ...item,
        imagens: toArray(item.imagens),
        tags: toArray(item.tags),
        tags_detalhes: toArray(item.tags_detalhes),
        plano: item.plano || null,
      }));
      setRecords(normalized);
      setSelectedId((current) => keepSelected && normalized.some((item) => Number(item.id) === Number(current))
        ? current
        : normalized[0]?.id || null);
    }

    if (areasResult.error) setError((current) => current || 'Não foi possível carregar as áreas.');
    if (tagsResult.error) setError((current) => current || 'Não foi possível carregar as tags.');
    setAreas(areasResult.data || []);
    setTags(tagsResult.data || []);
    setLoading(false);
  };

  useEffect(() => { loadData(false); }, [user?.id, isAdmin]);

  const selected = useMemo(
    () => records.find((item) => Number(item.id) === Number(selectedId)) || null,
    [records, selectedId]
  );

  useEffect(() => {
    if (!selected) return;
    setRncForm({
      cod_campo: selected.cod_campo || '',
      campo: selected.campo || '',
      data_ocorrencia: selected.data_ocorrencia || '',
      id_area: selected.id_area ? String(selected.id_area) : '',
      area: selected.area || '',
      desc_rnc: selected.desc_rnc || '',
      responsavel: selected.responsavel || '',
    });
    setSelectedTagIds(toArray(selected.tags).map(Number).filter(Number.isFinite));
    setPlanForm(selected.plano ? {
      desc_causa: selected.plano.desc_causa || '',
      desc_acao: selected.plano.desc_acao || '',
      dt_prazo: selected.plano.dt_prazo || '',
      responsavel: selected.plano.responsavel || '',
    } : EMPTY_PLAN_FORM);
    setConclusionForm(selected.plano?.dt_conclusao ? {
      desc_conclusao: selected.plano.desc_conclusao || '',
      dt_conclusao: toLocalDateTime(selected.plano.dt_conclusao),
    } : EMPTY_CONCLUSION_FORM);
    setEditSection(null);
    setSuccess('');
    setError('');
  }, [selectedId, records]);

  const filteredRecords = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('pt-BR');
    return records.filter((item) => {
      const status = getStatus(item);
      const statusMatch = statusFilter === 'TODOS'
        || (statusFilter === 'CONCLUIDO' && ['CONCLUIDO', 'CONCLUIDO_ATRASO'].includes(status))
        || status === statusFilter;
      const textMatch = !term || [item.id, item.cod_campo, item.campo, item.area, item.desc_rnc]
        .some((value) => String(value || '').toLocaleLowerCase('pt-BR').includes(term));
      return statusMatch && textMatch;
    });
  }, [records, search, statusFilter]);

  const filteredTags = useMemo(() => {
    const term = tagSearch.trim().toLocaleLowerCase('pt-BR');
    return tags.filter((tag) => !term || String(tag.nome).toLocaleLowerCase('pt-BR').includes(term));
  }, [tags, tagSearch]);

  const formatDate = (value, includeTime = false) => {
    if (!value) return 'Não informada';
    const date = new Date(String(value).length === 10 ? `${value}T12:00:00` : value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric',
      ...(includeTime ? { hour: '2-digit', minute: '2-digit' } : {}),
    }).format(date);
  };

  const selectRecord = (item) => {
    setSelectedId(item.id);
    setMobilePickerOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const toggleTag = (tagId) => {
    const id = Number(tagId);
    setSelectedTagIds((current) => current.includes(id)
      ? current.filter((item) => item !== id)
      : [...current, id]);
  };

  const removeStorageFiles = async (paths) => {
    const valid = toArray(paths).filter(Boolean);
    if (!valid.length) return;
    const { error: removeError } = await supabase.storage.from('rnc-imagens').remove(valid);
    if (removeError) throw new Error(`Dados alterados, mas houve falha ao remover arquivos do Storage: ${removeError.message}`);
  };

  const runRpc = async (name, params) => {
    setSaving(true);
    setError('');
    setSuccess('');
    const { data, error: rpcError } = await supabase.rpc(name, params);
    if (rpcError) {
      setSaving(false);
      throw rpcError;
    }
    return data;
  };

  const saveRnc = async () => {
    if (!selected || rncForm.desc_rnc.trim().length < 5) {
      setError('A descrição deve ter pelo menos 5 caracteres.');
      return;
    }
    try {
      await runRpc('rnc_admin_atualizar_rnc', {
        p_usuario_id: Number(user.id), p_rnc_id: Number(selected.id),
        p_cod_campo: rncForm.cod_campo.trim() || null,
        p_campo: rncForm.campo.trim() || null,
        p_data_ocorrencia: rncForm.data_ocorrencia || null,
        p_id_area: rncForm.id_area ? Number(rncForm.id_area) : null,
        p_area: rncForm.area.trim() || null,
        p_desc_rnc: rncForm.desc_rnc.trim(),
        p_responsavel: rncForm.responsavel.trim() || null,
        p_tags: selectedTagIds,
      });
      setSuccess('✅ Dados gerais da RNC atualizados.');
      setEditSection(null);
      await loadData(true);
    } catch (actionError) {
      setError(actionError.message || 'Não foi possível atualizar a RNC.');
    } finally { setSaving(false); }
  };

  const savePlan = async () => {
    if (!selected?.plano) return;
    try {
      await runRpc('rnc_admin_atualizar_plano', {
        p_usuario_id: Number(user.id), p_plano_id: Number(selected.plano.id),
        p_desc_causa: planForm.desc_causa.trim(), p_desc_acao: planForm.desc_acao.trim(),
        p_dt_prazo: planForm.dt_prazo, p_responsavel: planForm.responsavel.trim(),
      });
      setSuccess('✅ Plano de ação atualizado.');
      setEditSection(null);
      await loadData(true);
    } catch (actionError) {
      setError(actionError.message || 'Não foi possível atualizar o plano.');
    } finally { setSaving(false); }
  };

  const saveConclusion = async () => {
    if (!selected?.plano?.dt_conclusao) return;
    try {
      await runRpc('rnc_admin_atualizar_conclusao', {
        p_usuario_id: Number(user.id), p_plano_id: Number(selected.plano.id),
        p_desc_conclusao: conclusionForm.desc_conclusao.trim(),
        p_dt_conclusao: conclusionForm.dt_conclusao,
      });
      setSuccess('✅ Conclusão atualizada.');
      setEditSection(null);
      await loadData(true);
    } catch (actionError) {
      setError(actionError.message || 'Não foi possível atualizar a conclusão.');
    } finally { setSaving(false); }
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction || !selected) return;
    const planId = selected.plano?.id;
    try {
      if (confirmAction.type === 'clear-rnc-images') {
        const data = await runRpc('rnc_admin_limpar_imagens_rnc', { p_usuario_id: Number(user.id), p_rnc_id: Number(selected.id) });
        await removeStorageFiles(data);
        setSuccess('✅ Imagens da ocorrência removidas.');
      }
      if (confirmAction.type === 'clear-conclusion-images') {
        const data = await runRpc('rnc_admin_limpar_imagens_conclusao', { p_usuario_id: Number(user.id), p_plano_id: Number(planId) });
        await removeStorageFiles(data);
        setSuccess('✅ Evidências da conclusão removidas.');
      }
      if (confirmAction.type === 'reset-conclusion') {
        const data = await runRpc('rnc_admin_resetar_conclusao', { p_usuario_id: Number(user.id), p_plano_id: Number(planId) });
        await removeStorageFiles(data?.[0]?.imagens_remover);
        setSuccess('✅ Conclusão resetada. O plano voltou ao fluxo de acompanhamento.');
      }
      if (confirmAction.type === 'delete-plan') {
        const data = await runRpc('rnc_admin_excluir_plano', { p_usuario_id: Number(user.id), p_plano_id: Number(planId) });
        await removeStorageFiles(data?.[0]?.imagens_remover);
        setSuccess('✅ Plano de ação excluído. A RNC voltou para Pendente.');
      }
      if (confirmAction.type === 'delete-rnc') {
        if (deleteCode !== String(selected.id)) {
          setError(`Digite ${selected.id} para confirmar a exclusão definitiva.`);
          setSaving(false);
          return;
        }
        const data = await runRpc('rnc_admin_excluir_rnc', { p_usuario_id: Number(user.id), p_rnc_id: Number(selected.id) });
        await removeStorageFiles([...(data?.[0]?.imagens_rnc_remover || []), ...(data?.[0]?.imagens_conclusao_remover || [])]);
        setSuccess(`✅ RNC #${selected.id} excluída definitivamente.`);
        setSelectedId(null);
      }
      setConfirmAction(null);
      setDeleteCode('');
      await loadData(confirmAction.type !== 'delete-rnc');
    } catch (actionError) {
      setError(actionError.message || 'Não foi possível executar a operação.');
    } finally { setSaving(false); }
  };

  if (authLoading || !user || !isAdmin) return <div className="rnc-manage-loading">Validando acesso administrativo...</div>;

  return (
    <div className="rnc-manage-page">
      <RNCHeader onMenuOpen={() => setSidebarOpen(true)} />
      <RNCSideBar isOpen={isSidebarOpen} onClose={() => setSidebarOpen(false)} />

      <main className="rnc-manage-main">
        <section className="rnc-manage-heading">
          <div><span>Administração RNC</span><h1>Gerenciar RNCs</h1><p>Consulte o mapa completo, corrija dados e execute ações administrativas.</p></div>
          <button type="button" onClick={() => navigate('/rnc')}>Voltar</button>
        </section>

        {error && <div className="rnc-manage-message is-error">{error}</div>}
        {success && <div className="rnc-manage-message is-success">{success}</div>}

        <button type="button" className="rnc-manage-mobile-picker" onClick={() => setMobilePickerOpen(true)}>
          <span><strong>Selecionar RNC</strong><small>{selected ? `#${selected.id} · ${selected.campo || 'Sem campo'}` : 'Nenhuma selecionada'}</small></span><b>🔎</b>
        </button>

        <div className="rnc-manage-layout">
          <aside className="rnc-manage-list-panel">
            <div className="rnc-manage-list-head"><div><strong>Mapa de RNCs</strong><small>{filteredRecords.length} de {records.length}</small></div><button type="button" onClick={() => loadData(true)}>↻</button></div>
            <div className="rnc-manage-search"><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Número, campo, área ou descrição..." /><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="TODOS">Todos</option><option value="PENDENTE">Pendentes</option><option value="ANDAMENTO">Andamento</option><option value="ATRASADO">Atrasados</option><option value="CONCLUIDO">Concluídos</option></select></div>
            <div className="rnc-manage-list">{loading ? <div>Carregando...</div> : filteredRecords.map((item) => <button type="button" key={item.id} className={Number(selectedId) === Number(item.id) ? 'is-selected' : ''} onClick={() => selectRecord(item)}><strong>#{item.id}</strong><span><b>{item.campo || 'Campo não informado'}</b><small>{item.area || 'Área não informada'} · {formatDate(item.data_ocorrencia)}</small></span><em className={`is-${getStatus(item).toLowerCase()}`}>{STATUS_LABELS[getStatus(item)]}</em></button>)}</div>
          </aside>

          <section className="rnc-manage-workspace">
            {!selected ? <div className="rnc-manage-empty">Selecione uma RNC para visualizar o mapa administrativo.</div> : <>
              <div className="rnc-manage-summary"><div><span>RNC selecionada</span><h2>#{selected.id} · {selected.campo || 'Sem campo'}</h2><p>{selected.area || 'Área não informada'} · criada por {selected.usuario_criacao || 'Não informado'}</p></div><span className={`rnc-manage-status is-${getStatus(selected).toLowerCase()}`}>{STATUS_LABELS[getStatus(selected)]}</span></div>

              <section className="rnc-manage-card">
                <header><div><span>01 · Ocorrência</span><h3>Dados gerais</h3></div><button type="button" onClick={() => setEditSection(editSection === 'rnc' ? null : 'rnc')}>✏️</button></header>
                {editSection === 'rnc' ? <div className="rnc-manage-form-grid"><label><span>Código do campo</span><input value={rncForm.cod_campo} onChange={(e) => setRncForm({ ...rncForm, cod_campo: e.target.value })} /></label><label><span>Campo</span><input value={rncForm.campo} onChange={(e) => setRncForm({ ...rncForm, campo: e.target.value })} /></label><label><span>Data</span><input type="date" value={rncForm.data_ocorrencia} onChange={(e) => setRncForm({ ...rncForm, data_ocorrencia: e.target.value })} /></label><label><span>Área</span><select value={rncForm.id_area} onChange={(e) => { const area = areas.find((item) => String(item.id) === e.target.value); setRncForm({ ...rncForm, id_area: e.target.value, area: area?.area || '' }); }}><option value="">Sem área</option>{areas.map((area) => <option key={area.id} value={area.id}>{area.area}</option>)}</select></label><label><span>Responsável</span><input value={rncForm.responsavel} onChange={(e) => setRncForm({ ...rncForm, responsavel: e.target.value })} /></label><label className="is-full"><span>Descrição</span><textarea value={rncForm.desc_rnc} onChange={(e) => setRncForm({ ...rncForm, desc_rnc: e.target.value })} /></label><div className="rnc-manage-tags-edit is-full"><span>Tags</span><div>{selectedTagIds.map((id) => { const tag = tags.find((item) => Number(item.id) === id); return tag ? <button type="button" key={id} style={{ '--tag-color': tag.cor }} onClick={() => toggleTag(id)}>{tag.nome} ×</button> : null; })}<button type="button" className="is-add" onClick={() => setTagModalOpen(true)}>+ Selecionar tags</button></div></div><div className="rnc-manage-save is-full"><button type="button" onClick={() => setEditSection(null)}>Cancelar</button><button type="button" className="is-primary" onClick={saveRnc} disabled={saving}>✅ Salvar dados</button></div></div> : <div className="rnc-manage-info-grid"><div><small>Código</small><strong>{selected.cod_campo || 'Não informado'}</strong></div><div><small>Campo</small><strong>{selected.campo || 'Não informado'}</strong></div><div><small>Área</small><strong>{selected.area || 'Não informada'}</strong></div><div><small>Data</small><strong>{formatDate(selected.data_ocorrencia)}</strong></div><div><small>Responsável</small><strong>{selected.responsavel || 'Não informado'}</strong></div><div><small>Registro</small><strong>{formatDate(selected.data_criacao, true)}</strong></div><div className="is-full"><small>Descrição</small><p>{selected.desc_rnc}</p></div><div className="rnc-manage-tags is-full"><small>Tags</small><div>{selected.tags_detalhes?.length ? selected.tags_detalhes.map((tag) => <span key={tag.id} style={{ '--tag-color': tag.cor }}>{tag.nome}</span>) : <em>Sem tags</em>}</div></div></div>}
              </section>

              <section className="rnc-manage-card"><header><div><span>02 · Evidências</span><h3>Imagens da ocorrência</h3></div><button type="button" className="is-danger" disabled={!selected.imagens.length} onClick={() => setConfirmAction({ type: 'clear-rnc-images', title: 'Limpar imagens da RNC?', text: 'As imagens da ocorrência serão removidas do banco e do Storage.' })}>🗑️</button></header>{selected.imagens.length ? <div className="rnc-manage-images">{selected.imagens.map((path, index) => <button type="button" key={path} onClick={() => setZoomImage(imageUrl(path))}><img src={imageUrl(path)} alt={`Evidência ${index + 1}`} /><span>Imagem {index + 1}</span></button>)}</div> : <div className="rnc-manage-no-data">Nenhuma imagem anexada.</div>}</section>

              <section className="rnc-manage-card"><header><div><span>03 · Tratativa</span><h3>Plano de ação</h3></div>{selected.plano && <div className="rnc-manage-head-actions"><button type="button" onClick={() => setEditSection(editSection === 'plan' ? null : 'plan')}>✏️</button><button type="button" className="is-danger" onClick={() => setConfirmAction({ type: 'delete-plan', title: 'Excluir plano de ação?', text: 'A RNC voltará ao status Pendente. A conclusão e suas evidências também serão removidas.' })}>🗑️</button></div>}</header>{!selected.plano ? <div className="rnc-manage-no-data">Esta RNC não possui plano de ação.</div> : editSection === 'plan' ? <div className="rnc-manage-form-grid"><label className="is-full"><span>Causa</span><textarea value={planForm.desc_causa} onChange={(e) => setPlanForm({ ...planForm, desc_causa: e.target.value })} /></label><label className="is-full"><span>Ação</span><textarea value={planForm.desc_acao} onChange={(e) => setPlanForm({ ...planForm, desc_acao: e.target.value })} /></label><label><span>Prazo</span><input type="date" value={planForm.dt_prazo} onChange={(e) => setPlanForm({ ...planForm, dt_prazo: e.target.value })} /></label><label><span>Responsável</span><input value={planForm.responsavel} onChange={(e) => setPlanForm({ ...planForm, responsavel: e.target.value })} /></label><div className="rnc-manage-save is-full"><button type="button" onClick={() => setEditSection(null)}>Cancelar</button><button type="button" className="is-primary" onClick={savePlan} disabled={saving}>✅ Salvar plano</button></div></div> : <div className="rnc-manage-info-grid"><div className="is-full"><small>Causa</small><p>{selected.plano.desc_causa}</p></div><div className="is-full"><small>Ação</small><p>{selected.plano.desc_acao}</p></div><div><small>Prazo</small><strong>{formatDate(selected.plano.dt_prazo)}</strong></div><div><small>Responsável</small><strong>{selected.plano.responsavel}</strong></div><div><small>Status</small><strong>{STATUS_LABELS[selected.plano.status]}</strong></div><div><small>Atualização</small><strong>{formatDate(selected.plano.dt_atualizacao, true)}</strong></div></div>}</section>

              {selected.plano?.dt_conclusao && <section className="rnc-manage-card"><header><div><span>04 · Encerramento</span><h3>Conclusão</h3></div><div className="rnc-manage-head-actions"><button type="button" onClick={() => setEditSection(editSection === 'conclusion' ? null : 'conclusion')}>✏️</button><button type="button" onClick={() => setConfirmAction({ type: 'reset-conclusion', title: 'Resetar conclusão?', text: 'O plano voltará para Andamento ou Atrasado e poderá ser concluído novamente.' })}>✅</button></div></header>{editSection === 'conclusion' ? <div className="rnc-manage-form-grid"><label className="is-full"><span>Detalhamento</span><textarea value={conclusionForm.desc_conclusao} onChange={(e) => setConclusionForm({ ...conclusionForm, desc_conclusao: e.target.value })} /></label><label><span>Data e hora</span><input type="datetime-local" value={conclusionForm.dt_conclusao} onChange={(e) => setConclusionForm({ ...conclusionForm, dt_conclusao: e.target.value })} /></label><div className="rnc-manage-save is-full"><button type="button" onClick={() => setEditSection(null)}>Cancelar</button><button type="button" className="is-primary" onClick={saveConclusion} disabled={saving}>✅ Salvar conclusão</button></div></div> : <div className="rnc-manage-info-grid"><div className="is-full"><small>Detalhamento</small><p>{selected.plano.desc_conclusao}</p></div><div><small>Concluído em</small><strong>{formatDate(selected.plano.dt_conclusao, true)}</strong></div><div><small>Concluído por</small><strong>{selected.plano.usuario_conclusao || 'Não informado'}</strong></div></div>}<div className="rnc-manage-subhead"><strong>Evidências da conclusão</strong><button type="button" className="is-danger" disabled={!selected.plano.imagens_conclusao?.length} onClick={() => setConfirmAction({ type: 'clear-conclusion-images', title: 'Limpar evidências da conclusão?', text: 'As imagens serão removidas do banco e do Storage, mantendo o encerramento.' })}>🗑️</button></div>{selected.plano.imagens_conclusao?.length ? <div className="rnc-manage-images">{selected.plano.imagens_conclusao.map((path, index) => <button type="button" key={path} onClick={() => setZoomImage(imageUrl(path))}><img src={imageUrl(path)} alt={`Conclusão ${index + 1}`} /><span>Evidência {index + 1}</span></button>)}</div> : <div className="rnc-manage-no-data">Sem evidências de conclusão.</div>}</section>}

              <section className="rnc-manage-danger-zone"><div><span>Zona de risco</span><h3>Excluir RNC definitivamente</h3><p>Remove o registro, plano, conclusão e todas as imagens vinculadas.</p></div><button type="button" onClick={() => setConfirmAction({ type: 'delete-rnc', title: `Excluir definitivamente a RNC #${selected.id}?`, text: 'Esta operação não poderá ser desfeita.' })}>🗑️ Excluir RNC</button></section>
            </>}
          </section>
        </div>
      </main>

      {mobilePickerOpen && <div className="rnc-manage-modal" onMouseDown={(e) => e.target === e.currentTarget && setMobilePickerOpen(false)}><section className="rnc-manage-picker"><header><div><span>Mapa administrativo</span><h2>Selecionar RNC</h2></div><button type="button" onClick={() => setMobilePickerOpen(false)}>×</button></header><div className="rnc-manage-search"><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar RNC..." /><select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option value="TODOS">Todos</option><option value="PENDENTE">Pendentes</option><option value="ANDAMENTO">Andamento</option><option value="ATRASADO">Atrasados</option><option value="CONCLUIDO">Concluídos</option></select></div><div className="rnc-manage-list">{filteredRecords.map((item) => <button type="button" key={item.id} onClick={() => selectRecord(item)}><strong>#{item.id}</strong><span><b>{item.campo}</b><small>{item.area} · {formatDate(item.data_ocorrencia)}</small></span><em>{STATUS_LABELS[getStatus(item)]}</em></button>)}</div></section></div>}

      {tagModalOpen && <div className="rnc-manage-modal" onMouseDown={(e) => e.target === e.currentTarget && setTagModalOpen(false)}><section className="rnc-manage-tag-dialog"><header><div><span>Classificação</span><h2>Selecionar tags</h2></div><button type="button" onClick={() => setTagModalOpen(false)}>×</button></header><div className="rnc-manage-tag-search"><input value={tagSearch} onChange={(e) => setTagSearch(e.target.value)} placeholder="Buscar tag..." /></div><div className="rnc-manage-tag-grid">{filteredTags.map((tag) => <button type="button" key={tag.id} className={selectedTagIds.includes(Number(tag.id)) ? 'is-selected' : ''} style={{ '--tag-color': tag.cor }} onClick={() => toggleTag(tag.id)}><span>{tag.nome}</span><b>{selectedTagIds.includes(Number(tag.id)) ? '✓' : '+'}</b></button>)}</div><footer><button type="button" onClick={() => setSelectedTagIds([])}>Limpar</button><button type="button" className="is-primary" onClick={() => setTagModalOpen(false)}>✅ Aplicar</button></footer></section></div>}

      {confirmAction && <div className="rnc-manage-modal"><section className="rnc-manage-confirm"><header><div><span>Ação administrativa</span><h2>{confirmAction.title}</h2></div><button type="button" onClick={() => { setConfirmAction(null); setDeleteCode(''); }} disabled={saving}>×</button></header><div className="rnc-manage-confirm-body"><p>{confirmAction.text}</p>{confirmAction.type === 'delete-rnc' && <label><span>Digite o número da RNC para confirmar</span><input value={deleteCode} onChange={(e) => setDeleteCode(e.target.value)} placeholder={String(selected?.id || '')} /></label>}</div><footer><button type="button" onClick={() => { setConfirmAction(null); setDeleteCode(''); }} disabled={saving}>Cancelar</button><button type="button" className="is-danger" onClick={executeConfirmedAction} disabled={saving}>{saving ? 'Processando...' : '🗑️ Confirmar ação'}</button></footer></section></div>}

      {zoomImage && <div className="rnc-manage-lightbox" onClick={() => setZoomImage(null)}><button type="button">×</button><img src={zoomImage} alt="Imagem ampliada" /></div>}
    </div>
  );
};

export default RNCGerenciar;
