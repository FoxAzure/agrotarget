// ================================= DOCUMENTATION ------------------------------------------
// Script: CardIUP
// Purpose: Exibe os resultados do IUP por campo, usando a data de voo selecionada na Home.
// Relationships:
//   - vw_q_iup_datas
//   - QualyFlowHome
//   - Rota: /qualyflow/iup
// ==========================================================================================

import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabaseClient';
import './CardIUP.css';

// ================================= CONFIGURACAO -------------------------------------------

// Limites dos indicadores. Os valores da view sao decimais: 0.03 = 3%.
const KPI_GOOD_MAX = 0.03;
const KPI_WARNING_MAX = 0.05;

// Largura das duas colunas do bloco de cada campo.
// Ajuste estes valores mantendo a soma em 100.
const INFO_COLUMN_PERCENT = 68;
const CHART_COLUMN_PERCENT = 32;

// Escala visual da rosca. 1 = a volta completa representa 100%.
// Exemplo: use 0.25 para a volta completa representar 25% de falha.
const DONUT_SCALE_MAX = 1;

// ================================= HELPERS ------------------------------------------------

const toNumber = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const formatPercent = (value, decimals = 2) => {
  const number = toNumber(value);
  if (number === null) return '-';

  return `${(number * 100).toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}%`;
};

const formatMeters = (value, decimals = 0) => {
  const number = toNumber(value);
  if (number === null) return '-';

  return `${number.toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} m`;
};

const formatArea = (value) => {
  const number = toNumber(value);
  if (number === null) return '-';

  return `${number.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ha`;
};

const formatInteger = (value) => {
  const number = toNumber(value);
  if (number === null) return '-';
  return Math.round(number).toLocaleString('pt-BR');
};

const getKpiLevel = (value) => {
  const number = toNumber(value);
  if (number === null) return 'neutral';
  if (number <= KPI_GOOD_MAX) return 'good';
  if (number <= KPI_WARNING_MAX) return 'warning';
  return 'danger';
};

// ================================= SUBCOMPONENTES -----------------------------------------

const LoadingSpinner = () => (
  <div className="qf-iup-loading" aria-label="Carregando avaliacoes do IUP">
    <div className="qf-iup-spinner" />
  </div>
);

const KpiTag = ({ label, value }) => {
  const level = getKpiLevel(value);

  return (
    <div
      className={`qf-iup-tag is-${level}`}
      title={`${label}: ${formatPercent(value)}`}
    >
      <strong>{formatPercent(value)}</strong>
      <span>{label}</span>
    </div>
  );
};

const DonutChart = ({ value, fieldName }) => {
  const radius = 39;
  const circumference = 2 * Math.PI * radius;
  const number = toNumber(value) || 0;
  const scaleMax = DONUT_SCALE_MAX > 0 ? DONUT_SCALE_MAX : 1;
  const progress = Math.min(Math.max(number / scaleMax, 0), 1);
  const dashOffset = circumference * (1 - progress);
  const level = getKpiLevel(value);

  return (
    <div
      className="qf-iup-donut-wrap"
      role="img"
      aria-label={`Falha geral do campo ${fieldName}: ${formatPercent(value)}`}
    >
      <svg className="qf-iup-donut" viewBox="0 0 100 100" aria-hidden="true">
        <circle
          className="qf-iup-donut-track"
          cx="50"
          cy="50"
          r={radius}
        />
        <circle
          className={`qf-iup-donut-progress is-${level}`}
          cx="50"
          cy="50"
          r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
        />
      </svg>

      <div className="qf-iup-donut-content">
        <span>Falha geral</span>
        <strong className={`is-${level}`}>{formatPercent(value)}</strong>
      </div>
    </div>
  );
};

const FieldBlock = ({ row }) => {
  const fieldName = row.campo || `Campo ${row.codigo_campo}`;

  return (
    <article
      className="qf-iup-field"
      style={{
        '--qf-iup-info-column': `${INFO_COLUMN_PERCENT}%`,
        '--qf-iup-chart-column': `${CHART_COLUMN_PERCENT}%`,
      }}
    >
      <div className="qf-iup-field-info">
        <div className="qf-iup-field-heading">
          <div>
            <span className="qf-iup-field-code">Campo {row.codigo_campo}</span>
            <h3>{fieldName}</h3>
          </div>

          <span className="qf-iup-area">{formatArea(row.area_avaliada)}</span>
        </div>

        <div className="qf-iup-summary-grid">
          <div>
            <small>Lotes avaliados</small>
            <strong>{formatInteger(row.total_lotes)}</strong>
          </div>
          <div>
            <small>Metros avaliados</small>
            <strong>{formatMeters(row.total_linear_m_avaliado)}</strong>
          </div>
          <div>
            <small>Total de falha</small>
            <strong>{formatMeters(row.total_linear_m_falha)}</strong>
          </div>
        </div>

        <div className="qf-iup-tags" aria-label={`Faixas de falha do campo ${fieldName}`}>
          <KpiTag label="51 a 100 cm" value={row.kpi_falha51a100} />
          <KpiTag label="100 a 150 cm" value={row.kpi_falha100a150} />
          <KpiTag label="> 150 cm" value={row.kpi_falhaacima150} />
        </div>
      </div>

      <div className="qf-iup-field-chart">
        <DonutChart value={row.kpi_falha} fieldName={fieldName} />
      </div>
    </article>
  );
};

// ================================= COMPONENTE --------------------------------------------

const CardIUP = ({ selectedDate }) => {
  const navigate = useNavigate();
  const [isLoading, setIsLoading] = useState(true);
  const [rows, setRows] = useState([]);

  useEffect(() => {
    let mounted = true;

    const loadData = async () => {
      setIsLoading(true);
      setRows([]);

      try {
        if (!selectedDate) return;

        const { data, error } = await supabase
          .from('vw_q_iup_datas')
          .select('ano, data_voo, data_processado, codigo_campo, campo, total_lotes, area_avaliada, falha_51_a_100_cm, falha_100_a_150_cm, falha_maior_150_cm, total_linear_m_avaliado, total_linear_m_falha, kpi_falha51a100, kpi_falha100a150, kpi_falhaacima150, kpi_falha')
          .eq('data_voo', selectedDate)
          .order('codigo_campo', { ascending: true });

        if (error) throw error;
        if (!mounted) return;

        setRows(data || []);
      } catch (error) {
        console.error('[CardIUP] Erro ao carregar avaliacoes:', error);
        if (mounted) setRows([]);
      } finally {
        if (mounted) setIsLoading(false);
      }
    };

    loadData();
    return () => { mounted = false; };
  }, [selectedDate]);

  const sortedRows = useMemo(
    () => [...rows].sort((a, b) => String(a.codigo_campo).localeCompare(
      String(b.codigo_campo),
      'pt-BR',
      { numeric: true },
    )),
    [rows],
  );

  if (isLoading) return <LoadingSpinner />;
  if (sortedRows.length === 0) return null;

  return (
    <section className="qf-card qf-iup-card animate-in zoom-in-95 duration-300 mt-4">
      <div className="qf-card-top-bar" />

      <div className="qf-card-header qf-iup-card-header">
        <div>
          <h2 className="qf-card-title">IUP - Indice de Uniformidade do Plantio</h2>
          <span className="qf-iup-card-subtitle">
            {sortedRows.length} {sortedRows.length === 1 ? 'campo avaliado' : 'campos avaliados'}
          </span>
        </div>
      </div>

      <div className="qf-iup-fields-list">
        {sortedRows.map((row, index) => (
          <FieldBlock
            key={`${row.data_voo}-${row.codigo_campo}-${row.data_processado || index}`}
            row={row}
          />
        ))}
      </div>

      <div className="qf-card-footer qf-iup-footer">
        <div className="qf-iup-footer-note" aria-label="Legenda de classificacao">
          
        </div>

        <button
          type="button"
          className="qf-iup-detail-button"
          onClick={() => navigate('/qualyflow/iup', { state: { selectedDate } })}
        >
          Detalhado
        </button>
      </div>
    </section>
  );
};

export default CardIUP;
