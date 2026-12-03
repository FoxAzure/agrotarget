// ================================= DOCUMENTATION ------------------------------------------
// Script: IUPDetailCamposModal V5
// Purpose: Resumo anual do campo com identidade visual do detalhamento de voos.
// Relationships: vw_q_iup_geral, IUPDetailCampos
// ==========================================================================================

import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../../lib/supabaseClient';

const GOOD = 0.03;
const WARN = 0.05;
const RANGES = [
  { key: 'kpi_falha51a100', label: '51 a 100' },
  { key: 'kpi_falha100a150', label: '100 a 150' },
  { key: 'kpi_falhaacima150', label: '> 150' },
];

const asArray = value => Array.isArray(value) ? value : [];
const text = (value, fallback = '') => String(value ?? '').trim() || fallback;
const num = (value, fallback = null) => {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(String(value).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : fallback;
};
const formatPercent = value => {
  const numeric = num(value);
  return numeric === null ? '—' : `${(numeric * 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
};
const formatNumber = (value, decimals = 2) => {
  const numeric = num(value);
  return numeric === null ? '—' : numeric.toLocaleString('pt-BR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
};
const formatDate = value => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return '—';
  const [year, month, day] = value.split('-');
  return `${day}/${month}/${year}`;
};
const getLevel = value => {
  const numeric = num(value);
  if (numeric === null) return 'neutral';
  if (numeric <= GOOD) return 'good';
  if (numeric <= WARN) return 'warning';
  return 'danger';
};
const sortLots = rows => [...rows].sort((a, b) => text(a.lote).localeCompare(text(b.lote), 'pt-BR', { numeric: true }));

function Donut({ value }) {
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const progress = Math.max(0, Math.min(1, num(value, 0)));
  return <div className="qf-iup-field-modal-donut"><svg viewBox="0 0 110 110" aria-hidden="true"><circle className="is-track" cx="55" cy="55" r={radius} /><circle className={`is-value is-${getLevel(value)}`} cx="55" cy="55" r={radius} strokeDasharray={circumference} strokeDashoffset={circumference * (1 - progress)} /></svg><div><span>Falha geral</span><strong className={`is-${getLevel(value)}`}>{formatPercent(value)}</strong><small>Meta 3%</small></div></div>;
}

function RangeChart({ row }) {
  const values = RANGES.map(range => num(row?.[range.key], 0));
  const scaleMax = Math.max(0.05, ...values) * 1.12;
  const target = Math.min(100, GOOD / scaleMax * 100);
  return <div className="qf-iup-field-modal-range-chart"><div className="qf-iup-field-modal-chart-values">{RANGES.map((range, index) => <b key={range.key} className={`is-${getLevel(values[index])}`}>{formatPercent(values[index])}</b>)}</div><div className="qf-iup-field-modal-chart-body"><span style={{ bottom: `${target}%` }}><i />3%</span>{RANGES.map((range, index) => <div key={range.key}><i className={`is-${getLevel(values[index])}`} style={{ height: `${Math.max(values[index] > 0 ? 4 : 0, Math.min(100, values[index] / scaleMax * 100))}%` }} /></div>)}</div><div className="qf-iup-field-modal-chart-labels">{RANGES.map(range => <small key={range.key}>{range.label} cm</small>)}</div></div>;
}

function LotList({ rows }) {
  return <section className="qf-iup-field-modal-lots"><header><div><strong>Lotes avaliados</strong></div><span>{rows.length} lote(s)</span></header><div className="qf-iup-field-modal-lot-table"><div className="qf-iup-field-modal-lot-head"><span>Lote</span>{RANGES.map(range => <span key={range.key}>{range.label}</span>)}<strong>Falha geral</strong></div><div className="qf-iup-field-modal-lot-body">{rows.map(row => <article key={`${row.codigo_campo}-${row.lote}`}><div className="qf-iup-field-modal-lot-name"><b>Lote {text(row.lote, '—')}</b></div>{RANGES.map(range => <b key={range.key} className={`qf-iup-field-modal-lot-range is-${getLevel(row[range.key])}`}><small>{range.label}</small>{formatPercent(row[range.key])}</b>)}<strong className={`qf-iup-field-modal-lot-result is-${getLevel(row.kpi_falha)}`}><small>Geral</small>{formatPercent(row.kpi_falha)}</strong></article>)}</div></div></section>;
}

const IUPDetailCamposModal = ({ isOpen, onClose, campo }) => {
  const [lots, setLots] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen || !campo) return undefined;
    let active = true;
    const load = async () => {
      setLoading(true);
      setError('');
      const { data, error: queryError } = await supabase.from('vw_q_iup_geral').select('*').eq('ano', Number(campo.ano)).eq('codigo_campo', campo.codigo_campo).order('lote');
      if (!active) return;
      if (queryError) {
        setError(queryError.message || 'Erro ao carregar os lotes.');
        setLots([]);
      } else setLots(asArray(data));
      setLoading(false);
    };
    load();
    return () => { active = false; };
  }, [isOpen, campo]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKey = event => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const sortedLots = useMemo(() => sortLots(lots), [lots]);
  if (!isOpen || !campo) return null;

  return <div className="qf-iup-field-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><section className="qf-iup-field-modal" role="dialog" aria-modal="true"><header><div><span>Resultado geral do campo</span><strong>{campo.campo}</strong><small>Campo {campo.codigo_campo} • Safra {campo.ano}</small></div><button type="button" onClick={onClose} aria-label="Fechar detalhamento">×</button></header><main>{loading ? <div className="qf-iup-field-modal-state">Carregando lotes do campo...</div> : error ? <div className="qf-iup-field-modal-state is-error">{error}</div> : <><section className="qf-iup-field-modal-overview"><Donut value={campo.kpi_falha} /><RangeChart row={campo} /><dl><div><dt>Período dos voos</dt><dd>{formatDate(campo.inicio_voo)} a {formatDate(campo.final_voo)}</dd></div><div><dt>Lotes avaliados</dt><dd>{campo.total_lotes}</dd></div><div><dt>Área avaliada</dt><dd>{formatNumber(campo.area_avaliada)} ha</dd></div><div><dt>Linear avaliado</dt><dd>{formatNumber(campo.total_linear_m_avaliado)} m</dd></div><div><dt>Falha total</dt><dd>{formatNumber(campo.total_linear_m_falha)} m</dd></div></dl></section><LotList rows={sortedLots} /></>}</main></section></div>;
};

export default IUPDetailCamposModal;
