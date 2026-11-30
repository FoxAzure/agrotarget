import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabaseClient';
import { useRNCAuth } from '../../lib/RNCAuthContext';
import RNCHeader from '../../components/RNC/RNCHeader';
import RNCSideBar from '../../components/RNC/RNCSideBar';
import RNCHomeModal from './RNCHomeModal';
import './RNCHome.css';

const STATUS = { PENDENTE:'PENDENTE', ANDAMENTO:'ANDAMENTO', CONCLUIDO:'CONCLUIDO', CONCLUIDO_ATRASO:'CONCLUIDO_ATRASO', ATRASADO:'ATRASADO' };
const STATUS_LABELS = { PENDENTE:'Pendente', ANDAMENTO:'Andamento', CONCLUIDO:'Concluído', CONCLUIDO_ATRASO:'Concluído com atraso', ATRASADO:'Atrasado' };
const EMPTY_FILTERS = { id:'', campo:'', area:'', descricao:'', showCompleted:false };

const toArray = (value) => {
  if (Array.isArray(value)) return value;
  if (value == null || value === '' || value === '[]' || value === '{}') return [];
  if (typeof value === 'number') return [value];
  if (typeof value !== 'string') return [];
  const text = value.trim();
  if (!text) return [];
  try { const parsed = JSON.parse(text); return Array.isArray(parsed) ? parsed : [parsed]; }
  catch { return text.startsWith('{') && text.endsWith('}') ? text.slice(1,-1).split(',').map(i=>i.replace(/^"|"$/g,'').trim()).filter(Boolean) : [text]; }
};

const brasiliaIso = (value = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone:'America/Sao_Paulo', year:'numeric', month:'2-digit', day:'2-digit' }).format(value);
const getPlanStatus = (plan) => {
  if (!plan) return STATUS.PENDENTE;
  if ([STATUS.CONCLUIDO,STATUS.CONCLUIDO_ATRASO].includes(plan.status)) {
    if (plan.dt_conclusao && plan.dt_prazo) return brasiliaIso(new Date(plan.dt_conclusao)) > plan.dt_prazo ? STATUS.CONCLUIDO_ATRASO : STATUS.CONCLUIDO;
    return plan.status;
  }
  return plan.dt_prazo && plan.dt_prazo < brasiliaIso() ? STATUS.ATRASADO : STATUS.ANDAMENTO;
};
const getDeadlineInfo = (plan) => {
  if (!plan?.dt_prazo) return { text:'PRAZO NÃO INFORMADO', tone:'neutral' };
  if ([STATUS.CONCLUIDO,STATUS.CONCLUIDO_ATRASO].includes(plan.status)) return plan.status === STATUS.CONCLUIDO_ATRASO ? { text:'CONCLUÍDO APÓS O PRAZO', tone:'warning' } : { text:'CONCLUÍDO DENTRO DO PRAZO', tone:'success' };
  const days = Math.round((new Date(`${plan.dt_prazo}T12:00:00`) - new Date(`${brasiliaIso()}T12:00:00`))/86400000);
  if (days < 0) return { text:`${Math.abs(days)} DIA${Math.abs(days)===1?'':'S'} EM ATRASO`, tone:'danger' };
  if (days === 0) return { text:'PRAZO VENCE HOJE', tone:'warning' };
  return { text:`${days} DIA${days===1?'':'S'} RESTANTE${days===1?'':'S'}`, tone:days<=3?'warning':'success' };
};

const RNCHome = () => {
  const navigate = useNavigate();
  const { user, canCreateRNC, isAdmin } = useRNCAuth();
  const [isSidebarOpen,setSidebarOpen]=useState(false), [records,setRecords]=useState([]), [tagCatalog,setTagCatalog]=useState([]), [areaCatalog,setAreaCatalog]=useState([]), [selected,setSelected]=useState(null), [zoomImage,setZoomImage]=useState(null), [loading,setLoading]=useState(true), [deletingPlan,setDeletingPlan]=useState(false), [error,setError]=useState(''), [filtersOpen,setFiltersOpen]=useState(false), [statusFilter,setStatusFilter]=useState(null), [filters,setFilters]=useState(EMPTY_FILTERS), [tagModalOpen,setTagModalOpen]=useState(false), [tagSearch,setTagSearch]=useState(''), [selectedTagIds,setSelectedTagIds]=useState([]);

  const loadRecords = async () => {
    setLoading(true); setError('');
    const [recordsResult,plansResult,tagsResult,areasResult] = await Promise.all([
      supabase.rpc('rnc_listar_registros_publico'), supabase.rpc('rnc_listar_planos_publico'), supabase.rpc('rnc_listar_tags_publico'), supabase.from('tb_r_areas').select('id,area,status').eq('status','ativo').order('area')
    ]);
    if (recordsResult.error) { setError('Não foi possível carregar as ocorrências.'); setRecords([]); }
    else {
      const plans = new Map(); (plansResult.data||[]).forEach(plan=>{ if(!plans.has(Number(plan.id_rnc))) plans.set(Number(plan.id_rnc),plan); });
      setRecords((recordsResult.data||[]).map(item=>{const plano=plans.get(Number(item.id))||null;return {...item,tags:toArray(item.tags_detalhes).length?toArray(item.tags_detalhes):toArray(item.tags),plano,status_rnc:getPlanStatus(plano)}}).sort((a,b)=>new Date(b.data_criacao||b.data_ocorrencia||0)-new Date(a.data_criacao||a.data_ocorrencia||0)||Number(b.id)-Number(a.id)));
      if (plansResult.error) setError('As ocorrências foram carregadas, mas os planos de ação não puderam ser consultados.');
    }
    if(tagsResult.error) setError(current=>current||'Não foi possível carregar o catálogo de tags.');
    setTagCatalog(tagsResult.data||[]); setAreaCatalog(areasResult.data||[]); setLoading(false);
  };
  useEffect(()=>{loadRecords()},[]);
  useEffect(()=>{const close=e=>{if(e.key!=='Escape')return;if(zoomImage)setZoomImage(null);else if(tagModalOpen)setTagModalOpen(false);else setSelected(null)};document.addEventListener('keydown',close);return()=>document.removeEventListener('keydown',close)},[zoomImage,tagModalOpen]);

  const normalizeTags = (item) => {
    const detailed=toArray(item?.tags_detalhes), raw=toArray(item?.tags), value=detailed.length?detailed:raw;
    return value.map(tag=>{const obj=tag&&typeof tag==='object'&&!Array.isArray(tag),rawId=obj?(tag.id??tag.tag_id??tag.tag):tag,id=Number(String(rawId??'').trim());if(!Number.isFinite(id))return null;const cat=tagCatalog.find(entry=>Number(entry.id)===id);return{id,nome:(obj&&(tag.nome||tag.tag_nome))||cat?.nome||`Tag #${id}`,cor:(obj&&tag.cor)||cat?.cor||'#64748B'}}).filter(Boolean).filter((tag,index,list)=>list.findIndex(entry=>entry.id===tag.id)===index).sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR',{sensitivity:'base'}));
  };
  const statusCounts=useMemo(()=>records.reduce((acc,item)=>{if([STATUS.CONCLUIDO,STATUS.CONCLUIDO_ATRASO].includes(item.status_rnc))acc.CONCLUIDO+=1;else acc[item.status_rnc]=(acc[item.status_rnc]||0)+1;return acc},{PENDENTE:0,ANDAMENTO:0,CONCLUIDO:0,ATRASADO:0}),[records]);
  const filtered=useMemo(()=>records.filter(item=>{const completed=[STATUS.CONCLUIDO,STATUS.CONCLUIDO_ATRASO].includes(item.status_rnc);if(!filters.showCompleted&&!statusFilter&&completed)return false;if(statusFilter===STATUS.CONCLUIDO&&!completed)return false;if(statusFilter&&statusFilter!==STATUS.CONCLUIDO&&item.status_rnc!==statusFilter)return false;const tags=normalizeTags(item);return(!filters.id||String(item.id).includes(filters.id.trim().replace('#','')))&&(!filters.campo||String(item.campo||'').toLocaleLowerCase('pt-BR').includes(filters.campo.trim().toLocaleLowerCase('pt-BR')))&&(!filters.area||String(item.id_area)===filters.area)&&(selectedTagIds.length===0||selectedTagIds.every(id=>tags.some(tag=>Number(tag.id)===Number(id))))&&(!filters.descricao||String(item.desc_rnc||'').toLocaleLowerCase('pt-BR').includes(filters.descricao.trim().toLocaleLowerCase('pt-BR')))}),[records,filters,statusFilter,tagCatalog,selectedTagIds]);
  const filteredTags=useMemo(()=>{const term=tagSearch.trim().toLocaleLowerCase('pt-BR');return tagCatalog.filter(tag=>!term||String(tag.nome||'').toLocaleLowerCase('pt-BR').includes(term))},[tagCatalog,tagSearch]);
  const activeFilters=[filters.id,filters.campo,filters.area,filters.descricao].filter(Boolean).length+selectedTagIds.length+(filters.showCompleted?1:0);
  const imageUrl=path=>supabase.storage.from('rnc-imagens').getPublicUrl(path).data.publicUrl;
  const formatDate=(value,time=false)=>{if(!value)return'Não informada';const date=new Date(String(value).length===10?`${value}T12:00:00`:value);if(Number.isNaN(date.getTime()))return value;return new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric',...(time?{hour:'2-digit',minute:'2-digit'}:{})}).format(date)};
  const renderStatus=status=><span className={`rnc-status rnc-status--${status.toLowerCase()}`}>{STATUS_LABELS[status]||status}</span>;
  const renderTags=(item,compact=false)=>{const tags=normalizeTags(item),visible=compact?tags.slice(0,3):tags,remaining=tags.length-visible.length;if(!tags.length)return compact?<span className="rnc-home__no-tags">Sem tags</span>:null;return <div className={`rnc-home__tags${compact?' is-compact':''}`}>{visible.map(tag=><span key={tag.id} style={{'--tag-color':tag.cor}}>{tag.nome}</span>)}{remaining>0&&<span className="rnc-home__tags-more">+{remaining}</span>}</div>};
  const toggleTag=id=>{const value=Number(id);setSelectedTagIds(current=>current.includes(value)?current.filter(item=>item!==value):[...current,value])};
  const toggleStatusFilter=status=>{setStatusFilter(current=>current===status?null:status);if(status===STATUS.CONCLUIDO)setFilters(current=>({...current,showCompleted:true}))};
  const clearFilters=()=>{setStatusFilter(null);setFilters(EMPTY_FILTERS);setSelectedTagIds([]);setTagSearch('')};
  const handleRespond=()=>{if(!user)return navigate('/rnc/login');navigate(`/rnc/plano-acao?rnc=${selected.id}`,{state:{rnc:selected}})};
  const handleObservation=()=>user&&selected?.plano&&navigate(`/rnc/observacao?rnc=${selected.id}&plano=${selected.plano.id}`,{state:{rnc:selected}});
  const handleConclude=()=>user&&selected?.plano&&navigate(`/rnc/concluir?rnc=${selected.id}&plano=${selected.plano.id}`,{state:{rnc:selected}});
  const handleDeletePlan=async()=>{if(!user||!isAdmin||!selected?.plano||deletingPlan)return;if(!window.confirm(`Excluir o plano de ação #${selected.plano.id} da RNC #${selected.id}?`))return;setDeletingPlan(true);const{error:deleteError}=await supabase.rpc('rnc_excluir_plano_acao',{p_usuario_id:Number(user.id),p_plano_id:Number(selected.plano.id)});if(deleteError)setError(deleteError.message||'Não foi possível excluir o plano.');else{setSelected(null);await loadRecords()}setDeletingPlan(false)};

  return <div className="rnc-home"><RNCHeader onMenuOpen={()=>setSidebarOpen(true)}/><RNCSideBar isOpen={isSidebarOpen} onClose={()=>setSidebarOpen(false)}/><main className="rnc-home__main">
    <section className="rnc-home__welcome"><div><span>Qualidade Agrícola</span><h1>Relatórios de Não Conformidade</h1><p>Consulte as ocorrências e acompanhe os respectivos planos de ação.</p></div>{canCreateRNC&&<button className="rnc-home__new" onClick={()=>navigate('/rnc/nova')}>+ Nova RNC</button>}</section>
    <section className="rnc-home__status-cards">{[[STATUS.PENDENTE,'Pendentes',statusCounts.PENDENTE],[STATUS.ANDAMENTO,'Andamento',statusCounts.ANDAMENTO],[STATUS.CONCLUIDO,'Concluídos',statusCounts.CONCLUIDO],[STATUS.ATRASADO,'Atrasados',statusCounts.ATRASADO]].map(([status,label,count])=><button key={status} className={`rnc-home__status-card rnc-home__status-card--${status.toLowerCase()} ${statusFilter===status?'is-active':''}`} onClick={()=>toggleStatusFilter(status)}><span>{label}</span><strong>{count}</strong><small>{statusFilter===status?'Filtro ativo':'Filtrar lista'}</small></button>)}</section>
    <section className="rnc-home__filters"><button className="rnc-home__filters-toggle" onClick={()=>setFiltersOpen(current=>!current)}><span><strong>Filtros da lista</strong><small>{activeFilters?`${activeFilters} filtro(s) aplicado(s)`:'Número, campo, área, tags e descrição'}</small></span><b>{filtersOpen?'−':'+'}</b></button>{filtersOpen&&<div className="rnc-home__filters-panel"><label><span>Número da RNC</span><input value={filters.id} onChange={e=>setFilters({...filters,id:e.target.value})} placeholder="Ex.: 1"/></label><label><span>Campo</span><input value={filters.campo} onChange={e=>setFilters({...filters,campo:e.target.value})} placeholder="Nome do campo"/></label><label><span>Área</span><select value={filters.area} onChange={e=>setFilters({...filters,area:e.target.value})}><option value="">Todas as áreas</option>{areaCatalog.map(area=><option key={area.id} value={area.id}>{area.area}</option>)}</select></label><div className="rnc-home__tag-filter"><span>Tags</span><button type="button" onClick={()=>setTagModalOpen(true)}><strong>{selectedTagIds.length?`${selectedTagIds.length} selecionada(s)`:'Selecionar tags'}</strong><b>+</b></button></div><label className="rnc-home__filter-description"><span>Descrição</span><input value={filters.descricao} onChange={e=>setFilters({...filters,descricao:e.target.value})} placeholder="Trecho da descrição"/></label><label className="rnc-home__filter-check"><input type="checkbox" checked={filters.showCompleted} onChange={e=>setFilters({...filters,showCompleted:e.target.checked})}/><span>Exibir RNCs concluídas</span></label><button className="rnc-home__filters-clear" onClick={clearFilters}>Limpar filtros</button></div>}{selectedTagIds.length>0&&<div className="rnc-home__selected-tags">{selectedTagIds.map(id=>{const tag=tagCatalog.find(item=>Number(item.id)===id);return tag?<button key={id} style={{'--tag-color':tag.cor}} onClick={()=>toggleTag(id)}>{tag.nome}<b>×</b></button>:null})}</div>}</section>
    <section className="rnc-home__records"><div className="rnc-home__records-head"><div><h2>Ocorrências</h2><span>{filtered.length} de {records.length} registros</span></div><button className="rnc-home__refresh" onClick={loadRecords}>Atualizar</button></div>{error&&<div className="rnc-home__error">{error}</div>}{loading?<div className="rnc-home__empty">Carregando ocorrências...</div>:filtered.length===0?<div className="rnc-home__empty">Nenhuma ocorrência encontrada.</div>:<div className="rnc-home__record-list">{filtered.map(item=><button className="rnc-home__record" key={item.id} onClick={()=>setSelected(item)}><div className="rnc-home__record-number"><strong>#{item.id}</strong></div><div className="rnc-home__record-thumb">{item.imagens?.[0]?<img src={imageUrl(item.imagens[0])} alt=""/>:<span>Sem foto</span>}</div><div className="rnc-home__record-content"><div className="rnc-home__record-title"><strong>{item.campo||'Campo não informado'}</strong><div className="rnc-home__record-state">{renderStatus(item.status_rnc)}<time>{formatDate(item.data_ocorrencia)}</time></div></div><div className="rnc-home__record-subtitle"><span className="is-area">{item.area||'Área não informada'}</span>{item.responsavel&&<span className="is-responsible">Responsável: {item.responsavel}</span>}</div><p>{item.desc_rnc}</p>{renderTags(item,true)}</div></button>)}</div>}</section>
  </main>
  <RNCHomeModal
    selected={selected}
    user={user}
    isAdmin={isAdmin}
    canCreateRNC={canCreateRNC}
    deletingPlan={deletingPlan}
    onClose={() => setSelected(null)}
    onReport={() => navigate(`/rnc/relatorios?rnc=${selected.id}`, { state: { rnc: selected } })}
    onRespond={handleRespond}
    onObservation={handleObservation}
    onConclude={handleConclude}
    onDeletePlan={handleDeletePlan}
    onEdit={() => navigate(`/rnc/editar/${selected.id}`)}
    onZoomImage={setZoomImage}
    imageUrl={imageUrl}
    formatDate={formatDate}
    renderStatus={renderStatus}
    renderTags={renderTags}
    normalizeTags={normalizeTags}
    getDeadlineInfo={getDeadlineInfo}
  />
  {tagModalOpen&&<div className="rnc-home__tag-modal" onMouseDown={e=>e.target===e.currentTarget&&setTagModalOpen(false)}><section className="rnc-home__tag-dialog"><header><div><span>Classificação das ocorrências</span><h2>Filtrar por tags</h2><p>Selecione uma ou mais tags. A lista exibirá RNCs que possuam todas as tags escolhidas.</p></div><button onClick={()=>setTagModalOpen(false)}>×</button></header><div className="rnc-home__tag-search"><input value={tagSearch} onChange={e=>setTagSearch(e.target.value)} placeholder="Buscar tag pelo nome..."/><span>{filteredTags.length} encontrada(s)</span></div><div className="rnc-home__tag-grid">{filteredTags.length?filteredTags.map(tag=>{const active=selectedTagIds.includes(Number(tag.id));return <button key={tag.id} className={active?'is-selected':''} style={{'--tag-color':tag.cor||'#64748B'}} onClick={()=>toggleTag(tag.id)}><span>{tag.nome}</span><b>{active?'✓':'+'}</b></button>}):<div>Nenhuma tag encontrada.</div>}</div><footer><div><strong>{selectedTagIds.length}</strong><span>tag(s) selecionada(s)</span></div><div>{selectedTagIds.length>0&&<button className="is-clear" onClick={()=>setSelectedTagIds([])}>Limpar</button>}<button className="is-confirm" onClick={()=>setTagModalOpen(false)}>Aplicar filtro</button></div></footer></section></div>}
  {zoomImage&&<div className="rnc-lightbox" onClick={()=>setZoomImage(null)}><button>×</button><img src={zoomImage} alt="Imagem ampliada da RNC"/></div>}</div>;
};
export default RNCHome;
