// ================================= DOCUMENTATION ------------------------------------------
// Script: IUPDetailCampos V2
// Purpose: Lista anual dos campos avaliados no IUP, com busca e filtros por Setor e DEPA.
// Relationships: vw_q_iup_campo, YearSelectorQualyFlow, IUPDetailCamposModal
// ==========================================================================================

import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../../lib/supabaseClient';
import YearSelectorQualyFlow from '../../../components/QualyFlow/YearSelectorQualyFlow';
import IUPDetailCamposModal from './IUPDetailCamposModal';

const KPI_GOOD_MAX = 0.03;
const KPI_WARNING_MAX = 0.05;

const asArray = value => Array.isArray(value) ? value : [];
const text = (value, fallback = '') => String(value ?? '').trim() || fallback;
const num = (value, fallback = null) => {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(String(value).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : fallback;
};
const normalizeYear = value => Number.isFinite(Number(value)) ? Number(value) : new Date().getFullYear();
const normalizeSearch = value => text(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const formatPercent = (value, decimals = 2) => {
  const numeric = num(value);
  return numeric === null ? '—' : `${(numeric * 100).toLocaleString('pt-BR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}%`;
};
const formatNumber = (value, decimals = 0) => {
  const numeric = num(value);
  return numeric === null ? '—' : numeric.toLocaleString('pt-BR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
};
const formatArea = value => `${formatNumber(value, 2)} ha`;
const formatDate = value => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return '—';
  const [year, month, day] = value.split('-');
  return `${day}/${month}/${year}`;
};
const getLevel = value => {
  const numeric = num(value);
  if (numeric === null) return 'neutral';
  if (numeric <= KPI_GOOD_MAX) return 'good';
  if (numeric <= KPI_WARNING_MAX) return 'warning';
  return 'danger';
};
const fieldKey = row => text(row.codigo_campo, text(row.campo, 'SEM-CAMPO'));

function FilterModal({ title, options, selected, onChange, onClose }) {
  const allSelected = options.length > 0 && selected.length === options.length;
  const toggle = option => onChange(selected.includes(option) ? selected.filter(item => item !== option) : [...selected, option]);

  useEffect(() => {
    const handleKey = event => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return <div className="qf-iup-field-filter-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><section className="qf-iup-field-filter-modal" role="dialog" aria-modal="true"><header><div><span>Filtro</span><strong>{title}</strong></div><button type="button" onClick={onClose} aria-label="Fechar filtro">×</button></header><div className="qf-iup-field-filter-actions"><button type="button" onClick={() => onChange(allSelected ? [] : options)}>{allSelected ? 'Desmarcar todos' : 'Selecionar todos'}</button><button type="button" onClick={() => onChange([])}>Limpar</button></div><main>{options.length ? options.map(option => <label key={option} className={selected.includes(option) ? 'is-selected' : ''}><input type="checkbox" checked={selected.includes(option)} onChange={() => toggle(option)} /><span>{option}</span><i>{selected.includes(option) ? '✓' : ''}</i></label>) : <div className="qf-iup-field-filter-empty">Nenhuma opção disponível.</div>}</main><footer><button type="button" onClick={onClose}>Aplicar filtro</button></footer></section></div>;
}

const IUPDetailCampos = ({ initialYear }) => {
  const [activeYear, setActiveYear] = useState(normalizeYear(initialYear));
  const [availableYears, setAvailableYears] = useState([]);
  const [fields, setFields] = useState([]);
  const [search, setSearch] = useState('');
  const [selectedSectors, setSelectedSectors] = useState([]);
  const [selectedDepas, setSelectedDepas] = useState([]);
  const [filterModal, setFilterModal] = useState('');
  const [selectedField, setSelectedField] = useState(null);
  const [loadingYears, setLoadingYears] = useState(true);
  const [loadingFields, setLoadingFields] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const loadBase = async () => {
      setLoadingYears(true); setError('');
      const { data, error: queryError } = await supabase.from('vw_q_iup_campo').select('ano').order('ano', { ascending: false });
      if (!active) return;
      if (queryError) { setError(queryError.message || 'Erro ao carregar as safras do IUP.'); setAvailableYears([]); }
      else {
        const years = [...new Set(asArray(data).map(row => num(row.ano)).filter(Boolean))].sort((a, b) => b - a);
        setAvailableYears(years);
        setActiveYear(current => years.includes(current) ? current : (years[0] || current));
      }
      setLoadingYears(false);
    };
    loadBase();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!activeYear) return;
    let active = true;
    const loadFields = async () => {
      setLoadingFields(true); setError(''); setSelectedField(null);
      const { data, error: queryError } = await supabase.from('vw_q_iup_campo').select('*').eq('ano', activeYear).order('final_voo', { ascending: false }).order('campo');
      if (!active) return;
      if (queryError) { setError(queryError.message || 'Erro ao carregar os campos avaliados.'); setFields([]); }
      else setFields(asArray(data));
      setSelectedSectors([]); setSelectedDepas([]); setLoadingFields(false);
    };
    loadFields();
    return () => { active = false; };
  }, [activeYear]);

  const enrichedFields = fields;
  const sectors = useMemo(() => [...new Set(fields.map(row => text(row.setor)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true })), [fields]);
  const depas = useMemo(() => [...new Set(fields.map(row => text(row.regiao_agricola)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true })), [fields]);
  const filteredFields = useMemo(() => {
    const term = normalizeSearch(search);
    return enrichedFields.filter(row => {
      const matchesSearch = !term || normalizeSearch(`${row.codigo_campo} ${row.campo}`).includes(term);
      const sector = text(row.setor);
      const depa = text(row.regiao_agricola);
      return matchesSearch && (!selectedSectors.length || selectedSectors.includes(sector)) && (!selectedDepas.length || selectedDepas.includes(depa));
    });
  }, [enrichedFields, search, selectedSectors, selectedDepas]);
  const clearFilters = () => { setSearch(''); setSelectedSectors([]); setSelectedDepas([]); };
  const hasFilters = Boolean(search.trim() || selectedSectors.length || selectedDepas.length);

  return <div className="qf-iup-field-page"><div className="qf-iup-field-year-selector"><YearSelectorQualyFlow value={activeYear} onChange={setActiveYear} availableYears={availableYears} isLoading={loadingYears} /></div>{error && <div className="qf-iup-field-state is-error"><strong>Não foi possível carregar a visão por campos.</strong><span>{error}</span></div>}{loadingFields ? <div className="qf-iup-field-state">Carregando campos avaliados...</div> : !error && <div className="qf-iup-field-content"><section className="qf-iup-field-filters"><label className="qf-iup-field-search"><span>⌕</span><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Procurar Campo" />{search && <button type="button" onClick={() => setSearch('')} aria-label="Limpar busca">×</button>}</label><button type="button" className={selectedSectors.length ? 'is-active' : ''} onClick={() => setFilterModal('sector')}><span>Setor</span><b>{selectedSectors.length ? `${selectedSectors.length} selecionado(s)` : 'Todos'}</b></button><button type="button" className={selectedDepas.length ? 'is-active' : ''} onClick={() => setFilterModal('depa')}><span>DEPA</span><b>{selectedDepas.length ? `${selectedDepas.length} selecionado(s)` : 'Todos'}</b></button><div className="qf-iup-field-filter-result"><span><b>{filteredFields.length}</b> de {enrichedFields.length} campo(s)</span>{hasFilters && <button type="button" onClick={clearFilters}>Limpar filtros</button>}</div></section>{filteredFields.length ? <section className="qf-iup-field-list">{filteredFields.map(row => <button type="button" key={fieldKey(row)} onClick={() => setSelectedField(row)}><div className="qf-iup-field-list-info"><strong>{row.campo}</strong><small>{text(row.setor, 'Setor não informado')} • {text(row.regiao_agricola, 'DEPA não informado')}</small></div><div className="qf-iup-field-list-meta"><span>{row.total_lotes} lote(s)</span><span>{formatArea(row.area_avaliada)}</span></div><div className="qf-iup-field-list-ranges"><span><small>51 a 100</small><b className={`is-${getLevel(row.kpi_falha51a100)}`}>{formatPercent(row.kpi_falha51a100)}</b></span><span><small>100 a 150</small><b className={`is-${getLevel(row.kpi_falha100a150)}`}>{formatPercent(row.kpi_falha100a150)}</b></span><span><small>&gt; 150</small><b className={`is-${getLevel(row.kpi_falhaacima150)}`}>{formatPercent(row.kpi_falhaacima150)}</b></span></div><strong className={`qf-iup-field-list-result is-${getLevel(row.kpi_falha)}`}>{formatPercent(row.kpi_falha)}</strong><i>›</i></button>)}</section> : <div className="qf-iup-field-state">Nenhum campo encontrado com os filtros selecionados.</div>}</div>}{filterModal === 'sector' && <FilterModal title="Selecionar setores" options={sectors} selected={selectedSectors} onChange={setSelectedSectors} onClose={() => setFilterModal('')} />}{filterModal === 'depa' && <FilterModal title="Selecionar DEPAs" options={depas} selected={selectedDepas} onChange={setSelectedDepas} onClose={() => setFilterModal('')} />}<IUPDetailCamposModal isOpen={Boolean(selectedField)} onClose={() => setSelectedField(null)} campo={selectedField} /></div>;
};

export default IUPDetailCampos;
