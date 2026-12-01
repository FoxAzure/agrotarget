// ================================= DOCUMENTATION ------------------------------------------
// Script: IUPDetailCamposModal V2
// Purpose: Modal anual do campo, contendo ranges, lotes e resumo técnico do IUP.
// Relationships: vw_q_iup_geral, IUPDetailCampos
// ==========================================================================================

import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../../lib/supabaseClient';

const KPI_GOOD_MAX = 0.03;
const KPI_WARNING_MAX = 0.05;
const RANGES = [
  { key: 'kpi_falha51a100', label: '51 a 100 cm' },
  { key: 'kpi_falha100a150', label: '100 a 150 cm' },
  { key: 'kpi_falhaacima150', label: '> 150 cm' },
];
const asArray = value => Array.isArray(value) ? value : [];
const text = (value, fallback = '') => String(value ?? '').trim() || fallback;
const num = (value, fallback = null) => { if (value === null || value === undefined || value === '') return fallback; const parsed = Number(String(value).replace(',', '.')); return Number.isFinite(parsed) ? parsed : fallback; };
const formatPercent = value => { const numeric = num(value); return numeric === null ? '—' : `${(numeric * 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`; };
const formatNumber = (value, decimals = 2) => { const numeric = num(value); return numeric === null ? '—' : numeric.toLocaleString('pt-BR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }); };
const formatDate = value => { if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return '—'; const [year, month, day] = value.split('-'); return `${day}/${month}/${year}`; };
const getLevel = value => { const numeric = num(value); if (numeric === null) return 'neutral'; if (numeric <= KPI_GOOD_MAX) return 'good'; if (numeric <= KPI_WARNING_MAX) return 'warning'; return 'danger'; };
const sortLots = rows => [...rows].sort((a, b) => text(a.lote).localeCompare(text(b.lote), 'pt-BR', { numeric: true }));

function RangeChart({ row }) {
  const values = RANGES.map(range => num(row?.[range.key], 0));
  const highest = Math.max(KPI_GOOD_MAX, ...values);
  const scaleMax = Math.max(.05, Math.ceil((highest * 1.15) / .01) * .01);
  const target = Math.min(100, KPI_GOOD_MAX / scaleMax * 100);
  return <section className="qf-iup-field-modal-chart"><header><strong>Ranges de falha</strong><span>Meta 3%</span></header><div className="qf-iup-field-modal-chart-values">{values.map((value, index) => <b key={RANGES[index].key} className={`is-${getLevel(value)}`}>{formatPercent(value)}</b>)}</div><div className="qf-iup-field-modal-chart-body"><span style={{ bottom: `${target}%` }}><i />3%</span>{values.map((value, index) => <div key={RANGES[index].key}><i className={`is-${getLevel(value)}`} style={{ height: `${Math.max(value > 0 ? 4 : 0, Math.min(100, value / scaleMax * 100))}%` }} /></div>)}</div><div className="qf-iup-field-modal-chart-labels">{RANGES.map(range => <small key={range.key}>{range.label}</small>)}</div></section>;
}

const IUPDetailCamposModal = ({ isOpen, onClose, campo }) => {
  const [lots, setLots] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen || !campo) return undefined;
    let active = true;
    const load = async () => {
      setLoading(true); setError('');
      const { data, error: queryError } = await supabase.from('vw_q_iup_geral').select('*').eq('ano', Number(campo.ano)).eq('codigo_campo', campo.codigo_campo).order('lote');
      if (!active) return;
      if (queryError) { setError(queryError.message || 'Erro ao carregar os lotes.'); setLots([]); }
      else setLots(asArray(data));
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

  return <div className="qf-iup-field-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><section className="qf-iup-field-modal" role="dialog" aria-modal="true"><header><div><span>Detalhamento por campo</span><strong>{campo.campo}</strong><small>Campo {campo.codigo_campo} • Safra {campo.ano}</small></div><button type="button" onClick={onClose} aria-label="Fechar detalhamento">×</button></header><main>{loading ? <div className="qf-iup-field-modal-state">Carregando lotes do campo...</div> : error ? <div className="qf-iup-field-modal-state is-error">{error}</div> : <><div className="qf-iup-field-modal-desktop-grid"><RangeChart row={campo} /><section className="qf-iup-field-modal-summary"><header><strong>Resumo geral</strong><b className={`is-${getLevel(campo.kpi_falha)}`}>{formatPercent(campo.kpi_falha)}</b></header><dl><div><dt>Período dos voos</dt><dd>{formatDate(campo.inicio_voo)} a {formatDate(campo.final_voo)}</dd></div><div><dt>Lotes avaliados</dt><dd>{campo.total_lotes}</dd></div><div><dt>Área avaliada</dt><dd>{formatNumber(campo.area_avaliada)} ha</dd></div><div><dt>Avaliado (m)</dt><dd>{formatNumber(campo.total_linear_m_avaliado)}</dd></div><div><dt>Falha total (m)</dt><dd>{formatNumber(campo.total_linear_m_falha)}</dd></div><div><dt>Falha 51 a 100 cm (m)</dt><dd>{formatNumber(campo.falha_51_a_100_cm)}</dd></div><div><dt>Falha 100 a 150 cm (m)</dt><dd>{formatNumber(campo.falha_100_a_150_cm)}</dd></div><div><dt>Falha acima de 150 cm (m)</dt><dd>{formatNumber(campo.falha_maior_150_cm)}</dd></div></dl></section></div><section className="qf-iup-field-modal-lots"><header><div><strong>Lotes avaliados</strong><small>{formatDate(campo.inicio_voo)} a {formatDate(campo.final_voo)}</small></div><span>{sortedLots.length} lote(s)</span></header><div>{sortedLots.map(row => <article key={`${row.codigo_campo}-${row.lote}`}><div><b>Lote {text(row.lote, '—')}</b><strong className={`is-${getLevel(row.kpi_falha)}`}>{formatPercent(row.kpi_falha)}</strong></div><div className="qf-iup-field-modal-progress"><i className={`is-${getLevel(row.kpi_falha)}`} style={{ width: `${Math.max(0, Math.min(100, num(row.kpi_falha, 0) * 100))}%` }} /></div><small>{formatNumber(row.total_linear_m_avaliado)} m avaliados • {formatDate(row.final_voo)}</small></article>)}</div></section></>}</main></section></div>;
};

export default IUPDetailCamposModal;
