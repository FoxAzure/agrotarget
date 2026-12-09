import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../lib/supabaseClient';
import CUCHeader from '../../components/CUC/CUCHeader';
import './CUCHome.css';

const TABLE_REQUESTS = 'ztb_cuc_solicitacoes';
const VIEW_CUC = 'vw_q_cucgeral';
const TABLE_FIELDS = 'tb_q_campos';
const PAGE_SIZE = 1000;

const TABS = [
  { id: 'solicitado', label: 'Solicitações', title: 'Solicitações' },
  { id: 'realizado', label: 'Realizado', title: 'Avaliações Realizadas' },
  { id: 'pendente', label: 'Pendente', title: 'Campos pendentes' },
];

const FIELD_SEARCH_COLUMNS =
  'cod_campo,descricao,area_produtiva,regiao_agricola,setor,tipo_irrigacao';

const normalizeText = (value) => String(value ?? '').trim();
const normalizeUpper = (value) => normalizeText(value).toLocaleUpperCase('pt-BR');
const normalizeCode = (value) => normalizeText(value).replace(/\.0$/, '');
const isDripField = (field) => normalizeUpper(field?.tipo_irrigacao) === 'GOTEJAMENTO';
const toNumber = (value) => {
  if (value == null || value === '') return null;
  const parsed = Number(String(value).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
};
const getAssessmentNumber = (value) => {
  if (value == null || value === '') return null;
  const raw = String(value).trim().replace(',', '.');
  const direct = Number(raw);
  if (Number.isInteger(direct) && direct > 0) return direct;
  const match = raw.match(/\d+/);
  const parsed = match ? Number(match[0]) : null;
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};
const getBrowserToday = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());
const getDateYear = (value) => {
  const year = Number(String(value || '').slice(0, 4));
  return Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : null;
};
const parseDate = (value) => {
  if (!value) return null;
  const raw = String(value);
  const date = new Date(raw.length === 10 ? `${raw}T12:00:00` : raw);
  return Number.isNaN(date.getTime()) ? null : date;
};
const formatDate = (value, withTime = false) => {
  const date = parseDate(value);
  if (!date) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(date);
};
const formatMonthYear = (value) => {
  const date = parseDate(value);
  if (!date) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
};
const formatMetric = (value, digits = 2) => {
  const number = toNumber(value);
  return number == null
    ? (value == null || value === '' ? '—' : String(value))
    : number.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
};
const formatInteger = (value) => {
  const number = toNumber(value);
  return number == null ? '—' : Math.round(number).toLocaleString('pt-BR');
};

const normalizeSearchText = (value) => normalizeText(value)
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLocaleLowerCase('pt-BR');

const matchesFieldSearch = (query, ...values) => {
  const term = normalizeSearchText(query);
  if (!term) return true;
  const haystack = normalizeSearchText(values.filter((value) => value != null).join(' '));
  return haystack.includes(term);
};

const getDaysSinceRelease = (value) => {
  if (!value) return null;
  const [year, month, day] = String(value).slice(0, 10).split('-').map(Number);
  if (![year, month, day].every(Number.isFinite)) return null;
  const releasedAt = Date.UTC(year, month - 1, day);
  const [todayYear, todayMonth, todayDay] = getBrowserToday().split('-').map(Number);
  const today = Date.UTC(todayYear, todayMonth - 1, todayDay);
  return Math.max(0, Math.floor((today - releasedAt) / 86400000));
};

const mixHex = (start, end, amount) => {
  const a = start.match(/[0-9a-f]{2}/gi).map((part) => parseInt(part, 16));
  const b = end.match(/[0-9a-f]{2}/gi).map((part) => parseInt(part, 16));
  const mixed = a.map((value, index) => Math.round(value + (b[index] - value) * amount));
  return `#${mixed.map((value) => value.toString(16).padStart(2, '0')).join('')}`;
};

const getDaysBadgeStyle = (days, maxDays, rowCount) => {
  if (days == null) return undefined;
  if (rowCount === 1) {
    return { backgroundColor: '#fff3cb', color: '#80610a', borderColor: '#ead58c' };
  }
  if (!maxDays) {
    return { backgroundColor: '#e5f4e9', color: '#216b3b', borderColor: '#c7e4cf' };
  }
  const ratio = Math.max(0, Math.min(1, days / maxDays));
  const backgroundColor = ratio <= 0.5
    ? mixHex('#e5f4e9', '#fff1c7', ratio * 2)
    : mixHex('#fff1c7', '#f8dada', (ratio - 0.5) * 2);
  const borderColor = ratio < 0.5 ? '#c8e3cf' : ratio < 1 ? '#eadb9c' : '#edc4c4';
  const color = ratio < 0.5 ? '#216b3b' : ratio < 1 ? '#80610a' : '#9b3636';
  return { backgroundColor, color, borderColor };
};

// Faixas de desempenho definidas para os indicadores CUC.
// Limites: CUC >= 90 verde; 80 a <90 amarelo; abaixo de 80 vermelho.
// Vazão: >1,20 azul; 1,10 a 1,20 amarelo; 0,90 a <1,10 verde;
//        0,80 a <0,90 laranja; abaixo de 0,80 vermelho.
// Entupimento: 0 a 5% verde; >5 a 10% amarelo; acima de 10% vermelho.
const getMetricTone = (metric, value) => {
  const number = toNumber(value);
  if (number == null) return 'neutral';

  if (metric === 'cuc') {
    if (number >= 90 && number <= 100) return 'green';
    if (number >= 80 && number < 90) return 'yellow';
    if (number < 80) return 'red';
    return 'neutral';
  }

  if (metric === 'vazao') {
    if (number > 1.2) return 'blue';
    if (number >= 1.1) return 'yellow';
    if (number >= 0.9) return 'green';
    if (number >= 0.8) return 'orange';
    return 'red';
  }

  if (metric === 'entupimento') {
    if (number >= 0 && number <= 5) return 'green';
    if (number > 5 && number <= 10) return 'yellow';
    if (number > 10) return 'red';
  }

  return 'neutral';
};

const EMPTY_SET = new Set();

async function fetchAllPages(buildQuery) {
  const allRows = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await buildQuery().range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    const page = Array.isArray(data) ? data : [];
    allRows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return allRows;
}

const getRequestKey = (code, year) =>
  `${normalizeCode(code)}::${Number(year)}`;

/**
 * Indexa o histórico uma única vez. A chave é código + ano porque a sequência
 * da avaliação reinicia a cada ano e pode continuar como 1ª, 2ª, 3ª... nª.
 */
const buildEvaluationIndexes = (rows) => {
  const historyByCode = new Set();
  const latestByCode = new Map();
  const byCodeYear = new Map();

  rows.forEach((row) => {
    const code = normalizeCode(row.codigo_campo);
    if (!code) return;

    historyByCode.add(code);
    const currentLatest = latestByCode.get(code);
    const candidateTime = parseDate(row.dt_final || row.dt_inicial)?.getTime() || 0;
    const currentTime = parseDate(currentLatest?.dt_final || currentLatest?.dt_inicial)?.getTime() || 0;
    const candidateAssessment = getAssessmentNumber(row.avaliacao) || 0;
    const currentAssessment = getAssessmentNumber(currentLatest?.avaliacao) || 0;

    // Se duas avaliações ocorrerem na mesma data, considera a de maior número
    // como o histórico mais recente do campo.
    if (
      !currentLatest ||
      candidateTime > currentTime ||
      (candidateTime === currentTime && candidateAssessment > currentAssessment)
    ) {
      latestByCode.set(code, row);
    }

    const year = Number(row.ano);
    if (!Number.isInteger(year)) return;

    const key = getRequestKey(code, year);
    if (!byCodeYear.has(key)) byCodeYear.set(key, new Set());

    const assessment = getAssessmentNumber(row.avaliacao);
    if (assessment != null) byCodeYear.get(key).add(assessment);
  });

  return { historyByCode, latestByCode, byCodeYear };
};

/** Indexa solicitações por campo/ano, sem limitar a quantidade de avaliações. */
const buildRequestIndex = (rows) => {
  const byCodeYear = new Map();

  rows.forEach((request) => {
    const code = normalizeCode(request.codigo);
    const year = Number(request.ano);
    const assessment = getAssessmentNumber(request.numero_avaliacao);
    if (!code || !Number.isInteger(year) || assessment == null) return;

    const key = getRequestKey(code, year);
    if (!byCodeYear.has(key)) byCodeYear.set(key, []);
    byCodeYear.get(key).push(request);
  });

  byCodeYear.forEach((items) => items.sort((a, b) =>
    Number(a.numero_avaliacao) - Number(b.numero_avaliacao) ||
    (parseDate(b.criado_em)?.getTime() || 0) - (parseDate(a.criado_em)?.getTime() || 0)
  ));

  return { byCodeYear };
};

/**
 * Próxima avaliação = maior número já concluído + 1.
 * Uma solicitação ainda não encontrada na base de avaliações reserva seu número e impede
 * uma segunda solicitação concorrente para o mesmo campo/ano.
 */
const getAssessmentState = (code, year, evaluationIndex, requestIndex) => {
  const key = getRequestKey(code, year);
  const completed = evaluationIndex.byCodeYear.get(key) || EMPTY_SET;
  const yearRequests = requestIndex.byCodeYear.get(key) || [];
  const pendingRequest = yearRequests.find((request) => {
    const number = getAssessmentNumber(request.numero_avaliacao);
    return number != null && !completed.has(number);
  }) || null;

  const maxCompleted = [...completed].reduce((max, number) => Math.max(max, number), 0);
  const maxRequested = yearRequests.reduce((max, request) =>
    Math.max(max, getAssessmentNumber(request.numero_avaliacao) || 0), 0);
  const nextNumber = pendingRequest
    ? getAssessmentNumber(pendingRequest.numero_avaliacao)
    : Math.max(maxCompleted, maxRequested) + 1;

  return { completed, nextNumber, pendingRequest };
};

const getRequestStatus = (request, evaluationIndex) => {
  const completed = evaluationIndex.byCodeYear.get(getRequestKey(request.codigo, request.ano)) || EMPTY_SET;
  const requestedNumber = getAssessmentNumber(request.numero_avaliacao);
  return requestedNumber != null && completed.has(requestedNumber) ? 'REALIZADO' : 'SOLICITADO';
};

const CUCStatus = ({ status }) => (
  <span className={`cuc-home__status is-${String(status || '').toLowerCase()}`}>
    {status}
  </span>
);

const EmptyState = ({ title, description }) => (
  <div className="cuc-home__empty-state">
    <span className="cuc-home__empty-symbol" aria-hidden="true">—</span>
    <strong>{title}</strong>
    <p>{description}</p>
  </div>
);

function CUCRequestModal({
  onClose,
  onCreated,
  evaluationIndex,
  requestIndex,
}) {
  const [fieldSearch, setFieldSearch] = useState('');
  const [fieldResults, setFieldResults] = useState([]);
  const [selectedField, setSelectedField] = useState(null);
  const [fieldSearchLoading, setFieldSearchLoading] = useState(false);
  const [fieldSearchError, setFieldSearchError] = useState('');
  const [dataLiberacao, setDataLiberacao] = useState(getBrowserToday());
  const [observacao, setObservacao] = useState('');
  const [confirmedNonDrip, setConfirmedNonDrip] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const searchSequence = useRef(0);

  useEffect(() => {
    const term = fieldSearch.trim();
    const sequence = ++searchSequence.current;
    setFieldSearchError('');

    if (selectedField || term.length < 2) {
      setFieldResults([]);
      setFieldSearchLoading(false);
      return undefined;
    }

    setFieldSearchLoading(true);
    const timeout = window.setTimeout(async () => {
      // Remove caracteres que poderiam interferir na sintaxe do filtro OR do PostgREST.
      const safeTerm = term.replace(/[^\p{L}\p{N}\s.-]/gu, ' ').replace(/\s+/g, ' ').trim();
      if (!safeTerm) {
        setFieldResults([]);
        setFieldSearchLoading(false);
        return;
      }

      try {
        const { data, error } = await supabase
          .from(TABLE_FIELDS)
          .select(FIELD_SEARCH_COLUMNS)
          .or(`cod_campo.ilike.%${safeTerm}%,descricao.ilike.%${safeTerm}%`)
          .order('descricao', { ascending: true })
          .limit(25);

        if (sequence !== searchSequence.current) return;
        if (error) throw error;
        setFieldResults(data || []);
        setFieldSearchError('');
      } catch (error) {
        if (sequence !== searchSequence.current) return;
        setFieldResults([]);
        setFieldSearchError(error?.message || 'NÃO FOI POSSÍVEL PESQUISAR OS CAMPOS.');
      } finally {
        if (sequence === searchSequence.current) setFieldSearchLoading(false);
      }
    }, 280);

    return () => window.clearTimeout(timeout);
  }, [fieldSearch, selectedField]);

  useEffect(() => {
    const handleEscape = (event) => {
      if (event.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [onClose, saving]);

  const requestYear = getDateYear(dataLiberacao);
  const assessmentState = useMemo(() => {
    if (!selectedField || !requestYear) return null;
    return getAssessmentState(selectedField.cod_campo, requestYear, evaluationIndex, requestIndex);
  }, [selectedField, requestYear, evaluationIndex, requestIndex]);

  const isNonDrip = Boolean(selectedField && !isDripField(selectedField));
  const canSave = Boolean(
    selectedField &&
    dataLiberacao &&
    requestYear &&
    assessmentState &&
    !assessmentState.pendingRequest &&
    (!isNonDrip || confirmedNonDrip) &&
    !saving
  );

  const selectField = (field) => {
    setSelectedField(field);
    setFieldSearch(`${normalizeCode(field.cod_campo)} - ${normalizeUpper(field.descricao)}`);
    setFieldResults([]);
    setConfirmedNonDrip(false);
    setSaveError('');
  };

  const clearField = () => {
    setSelectedField(null);
    setFieldSearch('');
    setFieldResults([]);
    setConfirmedNonDrip(false);
    setSaveError('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!canSave) return;

    const payload = {
      codigo: normalizeCode(selectedField.cod_campo),
      campo: normalizeText(selectedField.descricao),
      depa: normalizeText(selectedField.regiao_agricola) || null,
      setor: normalizeText(selectedField.setor) || null,
      ano: requestYear,
      numero_avaliacao: assessmentState.nextNumber,
      data_liberacao: dataLiberacao,
      observacao_inicial: observacao.trim() || null,
    };

    setSaving(true);
    setSaveError('');

    try {
      const { error } = await supabase.from(TABLE_REQUESTS).insert(payload);
      if (error) {
        if (error.code === '23505') {
          throw new Error('ESSA AVALIAÇÃO JÁ POSSUI UMA SOLICITAÇÃO PARA ESTE CAMPO E ANO. ATUALIZE A LISTA PARA CONFERIR.');
        }
        throw error;
      }

      await onCreated(payload);
    } catch (error) {
      setSaveError(error?.message || 'NÃO FOI POSSÍVEL SALVAR A SOLICITAÇÃO.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="cuc-home__modal-backdrop"
      onMouseDown={(event) => event.target === event.currentTarget && !saving && onClose()}
    >
      <section className="cuc-home__request-modal" role="dialog" aria-modal="true" aria-labelledby="cuc-request-title">
        <header className="cuc-home__modal-head">
          <div className="cuc-home__modal-heading-group">
            <span className="cuc-home__modal-heading-icon" aria-hidden="true">CUC</span>
            <div className="cuc-home__modal-heading-copy">
              <span className="cuc-home__modal-kicker">NOVA PROGRAMAÇÃO</span>
              <h2 id="cuc-request-title">Solicitar avaliação</h2>
              <p>Informe o campo e a data em que estará liberado.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Fechar modal">×</button>
        </header>

        <form className="cuc-home__request-form" onSubmit={handleSubmit}>
          <section className="cuc-home__request-section">
            <div className="cuc-home__request-section-head">
              <span>01</span>
              <div>
                <strong>Campo para avaliação</strong>
                <small>Pesquise pelo código ou nome do campo.</small>
              </div>
            </div>

            <div className="cuc-home__field-picker">
              <label htmlFor="cuc-field-search">LOCALIZAR CAMPO</label>
              <div className={`cuc-home__field-search ${selectedField ? 'has-selection' : ''}`}>
                <input
                  id="cuc-field-search"
                  type="search"
                  value={fieldSearch}
                  onChange={(event) => {
                    setFieldSearch(event.target.value);
                    setSelectedField(null);
                    setConfirmedNonDrip(false);
                    setSaveError('');
                  }}
                  placeholder="Digite o código ou nome do campo..."
                  autoComplete="off"
                  autoFocus
                />
                {selectedField && (
                  <button type="button" onClick={clearField} aria-label="Limpar campo selecionado">×</button>
                )}
              </div>

              <small className={`cuc-home__field-help-line ${fieldSearchError ? 'is-error' : ''}`} aria-live="polite">
                {fieldSearchError || (fieldSearchLoading
                  ? 'Pesquisando campos...'
                  : selectedField
                    ? 'Campo selecionado. Confira os dados abaixo.'
                    : fieldSearch.trim().length < 2
                      ? 'Digite pelo menos 2 caracteres para pesquisar.'
                      : fieldResults.length === 0
                        ? 'Nenhum campo encontrado.'
                        : ' ')}
              </small>

              {!selectedField && fieldResults.length > 0 && (
                <div className="cuc-home__field-results">
                  {fieldResults.map((field) => (
                    <button type="button" key={`${field.cod_campo}-${field.descricao}`} onClick={() => selectField(field)}>
                      <strong>{normalizeCode(field.cod_campo)} — {normalizeUpper(field.descricao)}</strong>
                      <small>{normalizeUpper(field.regiao_agricola || 'DEPA NÃO INFORMADA')} · {normalizeUpper(field.setor || 'SETOR NÃO INFORMADO')} · {normalizeUpper(field.tipo_irrigacao || 'IRRIGAÇÃO NÃO INFORMADA')}</small>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {selectedField ? (
              <div className="cuc-home__selected-field">
                <div className="cuc-home__selected-field-title">
                  <div>
                    <small>CAMPO SELECIONADO</small>
                    <strong>{normalizeCode(selectedField.cod_campo)} — {normalizeUpper(selectedField.descricao)}</strong>
                  </div>
                  <span className={`cuc-home__irrigation ${isDripField(selectedField) ? 'is-drip' : 'is-other'}`}>
                    {normalizeUpper(selectedField.tipo_irrigacao || 'IRRIGAÇÃO NÃO INFORMADA')}
                  </span>
                </div>
                <div className="cuc-home__selected-field-meta">
                  <span><small>DEPA</small><b>{normalizeUpper(selectedField.regiao_agricola || '—')}</b></span>
                  <span><small>SETOR</small><b>{normalizeUpper(selectedField.setor || '—')}</b></span>
                  <span><small>ÁREA PRODUTIVA</small><b>{formatMetric(selectedField.area_produtiva, 2)} ha</b></span>
                </div>
              </div>
            ) : (
              <div className="cuc-home__selected-field is-empty" aria-live="polite">
                <span className="cuc-home__field-placeholder-mark" aria-hidden="true">⌖</span>
                <div>
                  <strong>Nenhum campo selecionado</strong>
                  <small>Os dados do campo aparecerão aqui após a seleção.</small>
                </div>
              </div>
            )}

            {isNonDrip && (
              <div className="cuc-home__field-warning" role="alert">
                <strong>CAMPO FORA DO GOTEJAMENTO</strong>
                <p>Este campo está cadastrado como {normalizeUpper(selectedField.tipo_irrigacao || 'IRRIGAÇÃO NÃO INFORMADA')}. Confirme se deseja continuar.</p>
                <label>
                  <input type="checkbox" checked={confirmedNonDrip} onChange={(event) => setConfirmedNonDrip(event.target.checked)} />
                  Estou ciente e desejo solicitar a avaliação deste campo.
                </label>
              </div>
            )}
          </section>

          <section className="cuc-home__request-section cuc-home__request-section--schedule">
            <div className="cuc-home__request-section-head">
              <span>02</span>
              <div>
                <strong>Liberação e avaliação</strong>
                <small>Defina a data prevista para disponibilidade do campo.</small>
              </div>
            </div>

            <div className="cuc-home__form-grid">
              <label>
                <span>LIBERADO PARA AVALIAÇÃO</span>
                <input type="date" value={dataLiberacao} onChange={(event) => setDataLiberacao(event.target.value)} required />
              </label>
              <div className="cuc-home__assessment-preview">
                <small>AVALIAÇÃO DO ANO</small>
                <strong>
                  {assessmentState?.nextNumber && requestYear
                    ? `${assessmentState.nextNumber}ª AV / ${requestYear}`
                    : requestYear || '—'}
                </strong>
                <span>
                  {assessmentState?.pendingRequest
                    ? 'JÁ EXISTE UMA SOLICITAÇÃO'
                    : selectedField
                      ? 'Próxima Avaliação'
                      : 'SELECIONE UM CAMPO'}
                </span>
              </div>
            </div>

            {assessmentState?.pendingRequest && (
              <div className="cuc-home__request-feedback is-warning">
                <strong>AVALIAÇÃO JÁ SOLICITADA</strong>
                <span>Esta é a {assessmentState.nextNumber}ª avaliação de {requestYear} e já existe uma solicitação registrada em {formatDate(assessmentState.pendingRequest.criado_em)}.</span>
              </div>
            )}
          </section>

          <label className="cuc-home__observation">
            <span>OBSERVAÇÃO <small>OPCIONAL</small></span>
            <textarea value={observacao} onChange={(event) => setObservacao(event.target.value)} rows={2} maxLength={1000} placeholder="Adicione alguma informação relevante sobre o campo..." />
          </label>

          {saveError && <div className="cuc-home__form-error" role="alert">{saveError}</div>}

          <footer className="cuc-home__modal-actions">
            <button type="button" className="is-secondary" onClick={onClose} disabled={saving}>CANCELAR</button>
            <button type="submit" className="is-primary" disabled={!canSave}>
              {saving ? 'SALVANDO...' : 'CONFIRMAR SOLICITAÇÃO'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}

function CUCRecordModal({ details, onClose }) {
  const { type, row } = details;
  const isRequest = type === 'request';

  useEffect(() => {
    const handleEscape = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [onClose]);

  const days = isRequest ? getDaysSinceRelease(row.data_liberacao) : null;
  const items = isRequest ? [
    ['Campo', normalizeUpper(row.campo || '—')],
    ['Código do campo', normalizeCode(row.codigo) || '—'],
    ['DEPA', normalizeUpper(row.depa || '—')],
    ['Setor', normalizeUpper(row.setor || '—')],
    ['Liberado em', formatDate(row.data_liberacao)],
    ['Dias após liberação', days == null ? '—' : `${days} dia(s)`],
    ['Ano', row.ano || '—'],
    ['Avaliação', `${Number(row.numero_avaliacao) || '—'}ª`],
    ['Situação', <CUCStatus status={row.situacao_calculada || 'SOLICITADO'} />],
    ['Observação', normalizeText(row.observacao_inicial) || '—', 'is-wide'],
  ] : [
    ['Campo', normalizeUpper(row.campo || '—')],
    ['Código do campo', normalizeCode(row.codigo_campo) || '—'],
    ['Período', `${formatDate(row.dt_inicial || row.dt_final)}${row.dt_final && row.dt_inicial && row.dt_final !== row.dt_inicial ? ` a ${formatDate(row.dt_final)}` : ''}`],
    ['DEPA', normalizeUpper(row.depa || '—')],
    ['Setor', normalizeUpper(row.setor || '—')],
    ['Ano', row.ano || '—'],
    ['Avaliação', `${getAssessmentNumber(row.avaliacao) || '—'}ª`],
    ['Total de lotes', formatInteger(row.total_lotes)],
    ['Emissores', formatInteger(row.emissores)],
    ['CUC (%)', <span className={`cuc-home__metric-value is-${getMetricTone('cuc', row.cuc)} cuc-home__details-metric`}>{formatMetric(row.cuc, 2)}%</span>],
    ['Entupidos', formatInteger(row.entupido)],
    ['Entup. (%)', <span className={`cuc-home__metric-value is-${getMetricTone('entupimento', row.entup_percentual)} cuc-home__details-metric`}>{formatMetric(row.entup_percentual, 2)}%</span>],
    ['Vazão (L/h)', <span className={`cuc-home__metric-value is-${getMetricTone('vazao', row.vazao)} cuc-home__details-metric`}>{formatMetric(row.vazao, 2)}</span>],
  ];

  return (
    <div
      className="cuc-home__modal-backdrop cuc-home__details-backdrop"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section className={`cuc-home__details-modal ${isRequest ? 'is-request' : 'is-realized'}`} role="dialog" aria-modal="true" aria-labelledby="cuc-details-title">
        <header className="cuc-home__details-head">
          <div>
            <h2 id="cuc-details-title">{isRequest ? 'Detalhes da solicitação' : 'Detalhes da avaliação CUC'}</h2>
            <p>{normalizeUpper(row.campo || (isRequest ? row.codigo : row.codigo_campo))}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar detalhes">×</button>
        </header>
        <div className="cuc-home__details-grid">
          {items.map(([label, value, extraClass]) => (
            <div className={`cuc-home__details-item ${extraClass || ''}`} key={label}>
              <span>{label}</span>
              <strong>{value}</strong>
            </div>
          ))}
        </div>
        <footer className="cuc-home__details-actions">
          <button type="button" onClick={onClose}>FECHAR</button>
        </footer>
      </section>
    </div>
  );
}

export default function CUCHome() {
  const [activeTab, setActiveTab] = useState('solicitado');
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [evaluations, setEvaluations] = useState([]);
  const [requests, setRequests] = useState([]);
  const [dripFields, setDripFields] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [fieldFilter, setFieldFilter] = useState('');
  const [detailsModal, setDetailsModal] = useState(null);

  const loadDashboard = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError('');

    try {
      const [evaluationRows, requestRows, fieldRows] = await Promise.all([
        fetchAllPages(() => supabase
          .from(VIEW_CUC)
          .select('ano,mes,codigo_campo,campo,total_lotes,depa,setor,dt_inicial,dt_final,avaliacao,emissores,cuc,entupido,entup_percentual:"entup%",vazao')
          .order('dt_final', { ascending: false, nullsFirst: false })
          .order('codigo_campo', { ascending: true })),
        fetchAllPages(() => supabase
          .from(TABLE_REQUESTS)
          .select('id,codigo,campo,depa,setor,ano,numero_avaliacao,data_liberacao,observacao_inicial,criado_em')
          .order('criado_em', { ascending: false, nullsFirst: false })),
        fetchAllPages(() => supabase
          .from(TABLE_FIELDS)
          .select('cod_campo,descricao,regiao_agricola,setor,tipo_irrigacao')
          .ilike('tipo_irrigacao', 'GOTEJAMENTO')
          .order('descricao', { ascending: true })),
      ]);

      const uniqueFields = [...new Map(fieldRows.map((field) => [normalizeCode(field.cod_campo), field])).values()]
        .filter((field) => normalizeCode(field.cod_campo));

      // As consultas já chegam ordenadas do banco; evita uma segunda ordenação local.
      setEvaluations(evaluationRows);
      setRequests(requestRows);
      setDripFields(uniqueFields);
    } catch (exception) {
      setError(exception?.message || 'NÃO FOI POSSÍVEL CONSULTAR OS DADOS DO CUC.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    if (!requestModalOpen) return undefined;
    const handleEscape = (event) => {
      if (event.key === 'Escape') setRequestModalOpen(false);
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [requestModalOpen]);

  const years = useMemo(() => {
    const values = new Set([new Date().getFullYear()]);
    evaluations.forEach((row) => {
      const year = Number(row.ano);
      if (Number.isInteger(year)) values.add(year);
    });
    requests.forEach((row) => {
      const year = Number(row.ano);
      if (Number.isInteger(year)) values.add(year);
    });
    return [...values].sort((a, b) => b - a);
  }, [evaluations, requests]);

  // Índices em memória para consultar histórico e solicitações em O(1) por campo/ano.
  // A base de avaliações é carregada da avaliação mais recente para a mais antiga.
  const evaluationIndexes = useMemo(() => buildEvaluationIndexes(evaluations), [evaluations]);
  const requestIndex = useMemo(() => buildRequestIndex(requests), [requests]);

  const realizedForYear = useMemo(
    () => evaluations.filter((row) => Number(row.ano) === Number(selectedYear)),
    [evaluations, selectedYear]
  );

  // A aba Solicitações mostra apenas pedidos ainda não encontrados no histórico.
  // Quando ano + número da avaliação aparecem no histórico, o pedido some automaticamente.
  const requestRows = useMemo(() => requests
    .filter((request) => getRequestStatus(request, evaluationIndexes) === 'SOLICITADO')
    .map((request) => ({ ...request, situacao_calculada: 'SOLICITADO' })),
  [requests, evaluationIndexes]);

  const filteredRequestRows = useMemo(() => requestRows
    .filter((row) => matchesFieldSearch(
      fieldFilter, row.codigo, row.campo, row.depa, row.setor, row.ano, row.numero_avaliacao
    ))
    .sort((a, b) => {
      const dateA = parseDate(a.data_liberacao)?.getTime();
      const dateB = parseDate(b.data_liberacao)?.getTime();
      if (dateA == null && dateB == null) return 0;
      if (dateA == null) return 1;
      if (dateB == null) return -1;
      return dateA - dateB;
    }), [requestRows, fieldFilter]);

  const filteredRealizedForYear = useMemo(() => realizedForYear.filter((row) => matchesFieldSearch(
    fieldFilter, row.codigo_campo, row.campo, row.depa, row.setor, row.ano, row.avaliacao
  )), [realizedForYear, fieldFilter]);

  const pendingGroups = useMemo(() => {
    const previouslyEvaluated = [];
    const neverEvaluated = [];

    dripFields.forEach((field) => {
      const code = normalizeCode(field.cod_campo);
      const completedThisYear = evaluationIndexes.byCodeYear.get(getRequestKey(code, selectedYear)) || EMPTY_SET;

      // A aba Pendente contém todos os campos de gotejamento sem nenhuma
      // avaliação registrada no histórico no ano selecionado. A quantidade de
      // avaliações por ano não é limitada a duas.
      if (completedThisYear.size > 0) return;

      const hasHistory = evaluationIndexes.historyByCode.has(code);
      const latestHistory = evaluationIndexes.latestByCode.get(code) || null;
      const state = getAssessmentState(code, selectedYear, evaluationIndexes, requestIndex);
      const pendingRow = {
        ...field,
        _assessmentState: state,
        _latestHistory: latestHistory,
      };

      if (hasHistory) previouslyEvaluated.push(pendingRow);
      else neverEvaluated.push(pendingRow);
    });

    const sortFields = (rows) => rows.sort((a, b) =>
      normalizeUpper(a.descricao).localeCompare(normalizeUpper(b.descricao), 'pt-BR')
    );

    return {
      previouslyEvaluated: sortFields(previouslyEvaluated),
      neverEvaluated: sortFields(neverEvaluated),
    };
  }, [dripFields, evaluationIndexes, requestIndex, selectedYear]);

  const filteredPendingGroups = useMemo(() => ({
    previouslyEvaluated: pendingGroups.previouslyEvaluated.filter((field) => matchesFieldSearch(
      fieldFilter, field.cod_campo, field.descricao, field.regiao_agricola, field.setor
    )),
    neverEvaluated: pendingGroups.neverEvaluated.filter((field) => matchesFieldSearch(
      fieldFilter, field.cod_campo, field.descricao, field.regiao_agricola, field.setor
    )),
  }), [pendingGroups, fieldFilter]);

  const handleRequestCreated = async () => {
    setRequestModalOpen(false);
    setActiveTab('solicitado');
    await loadDashboard(true);
  };

  const selectedTab = TABS.find((tab) => tab.id === activeTab) || TABS[0];
  const maxRequestDays = useMemo(
    () => filteredRequestRows.reduce(
      (max, item) => Math.max(max, getDaysSinceRelease(item.data_liberacao) ?? 0),
      0
    ),
    [filteredRequestRows]
  );

  const renderYearSelector = () => (
    <label className="cuc-home__year-selector">
      <span>ANO</span>
      <select value={selectedYear} onChange={(event) => setSelectedYear(Number(event.target.value))}>
        {years.map((year) => <option key={year} value={year}>{year}</option>)}
      </select>
    </label>
  );

  const renderRealizedTable = () => (
    filteredRealizedForYear.length ? (
      <div className="cuc-home__table-wrap cuc-home__table-wrap--realized">
        <table className="cuc-home__table cuc-home__table--realized">
          <thead>
            <tr>
              <th>PERÍODO</th>
              <th>CAMPO</th>
              <th>DEPA</th>
              <th>SETOR</th>
              <th>AVALIAÇÃO</th>
              <th>LOTES</th>
              <th>EMISSORES</th>
              <th>CUC (%)</th>
              <th>ENTUPIDOS</th>
              <th>ENTUP. (%)</th>
              <th>VAZÃO</th>
            </tr>
          </thead>
          <tbody>
            {filteredRealizedForYear.map((row, index) => (
              <tr
                key={`${row.codigo_campo}-${row.ano}-${row.avaliacao}-${row.dt_final}-${index}`}
                className="cuc-home__interactive-row"
                tabIndex={0}
                onClick={() => setDetailsModal({ type: 'realized', row })}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    setDetailsModal({ type: 'realized', row });
                  }
                }}
                aria-label={`Ver detalhes da avaliação do campo ${row.campo || row.codigo_campo}`}
              >
                <td className="is-date">
                  <strong>{formatDate(row.dt_final || row.dt_inicial)}</strong>
                  {row.dt_inicial && row.dt_final && row.dt_inicial !== row.dt_final && <small>{formatDate(row.dt_inicial)} a {formatDate(row.dt_final)}</small>}
                </td>
                <td className="is-field"><strong>{normalizeUpper(row.campo || '—')}</strong></td>
                <td>{normalizeUpper(row.depa || '—')}</td>
                <td>{normalizeUpper(row.setor || '—')}</td>
                <td className="is-assessment">{getAssessmentNumber(row.avaliacao) || '—'}ª</td>
                <td>{formatInteger(row.total_lotes)}</td>
                <td>{formatInteger(row.emissores)}</td>
                <td className="is-metric">
                  <span className={`cuc-home__metric-value is-${getMetricTone('cuc', row.cuc)}`}>
                    {formatMetric(row.cuc, 2)}%
                  </span>
                </td>
                <td>{formatInteger(row.entupido)}</td>
                <td className="is-metric">
                  <span className={`cuc-home__metric-value is-${getMetricTone('entupimento', row.entup_percentual)}`}>
                    {formatMetric(row.entup_percentual, 2)}%
                  </span>
                </td>
                <td className="is-metric">
                  <span className={`cuc-home__metric-value is-${getMetricTone('vazao', row.vazao)}`}>
                    {formatMetric(row.vazao, 2)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ) : (
      <EmptyState
        title={fieldFilter.trim() ? 'NENHUMA AVALIAÇÃO ENCONTRADA' : `NENHUMA AVALIAÇÃO EM ${selectedYear}`}
        description={fieldFilter.trim() ? 'Não há campos que correspondam à pesquisa.' : 'Não há avaliações registradas para o ano selecionado.'}
      />
    )
  );

  const renderPreviousHistoryTable = (rows) => rows.length ? (
    <div className="cuc-home__table-wrap cuc-home__table-wrap--pending">
      <table className="cuc-home__table cuc-home__table--pending-history">
        <thead>
          <tr>
            <th>CAMPO</th>
            <th>ÚLTIMA AVAL.</th>
            <th>CUC</th>
            <th>ENTUP. (%)</th>
            <th>VAZÃO (L/H)</th>
            <th>PRÓXIMA</th>
            <th>SITUAÇÃO</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((field) => {
            const state = field._assessmentState;
            const history = field._latestHistory;
            const request = state.pendingRequest;
            return (
              <tr key={normalizeCode(field.cod_campo)}>
                <td className="is-field">
                  <strong>{normalizeUpper(field.descricao)}</strong>
                  <small>{normalizeUpper(field.regiao_agricola || '—')} · {normalizeUpper(field.setor || '—')}</small>
                </td>
                <td>{formatMonthYear(history?.dt_final || history?.dt_inicial)}</td>
                <td className="is-metric">
                  <span className={`cuc-home__metric-value is-${getMetricTone('cuc', history?.cuc)}`}>
                    {formatMetric(history?.cuc, 2)}%
                  </span>
                </td>
                <td className="is-metric">
                  <span className={`cuc-home__metric-value is-${getMetricTone('entupimento', history?.entup_percentual)}`}>
                    {formatMetric(history?.entup_percentual, 2)}%
                  </span>
                </td>
                <td className="is-metric">
                  <span className={`cuc-home__metric-value is-${getMetricTone('vazao', history?.vazao)}`}>
                    {formatMetric(history?.vazao, 2)}
                  </span>
                </td>
                <td className="is-assessment">{state.nextNumber ? `${state.nextNumber}ª` : '—'}</td>
                <td>
                  {request ? (
                    <span className="cuc-home__request-cell is-requested">SOLICITADO · {formatDate(request.data_liberacao)}</span>
                  ) : (
                    <span className="cuc-home__request-cell is-open">AGUARDANDO</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  ) : (
    <div className="cuc-home__group-empty">
      {fieldFilter.trim() ? 'NENHUM CAMPO COM HISTÓRICO CORRESPONDE À PESQUISA.' : `TODOS OS CAMPOS COM HISTÓRICO JÁ POSSUEM AVALIAÇÃO REGISTRADA EM ${selectedYear}.`}
    </div>
  );

  const renderNeverEvaluatedTable = (rows) => rows.length ? (
    <div className="cuc-home__table-wrap cuc-home__table-wrap--pending">
      <table className="cuc-home__table cuc-home__table--pending-new">
        <thead>
          <tr>
            <th>CAMPO</th>
            <th>DEPA</th>
            <th>SETOR</th>
            <th>PRÓXIMA</th>
            <th>SITUAÇÃO</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((field) => {
            const state = field._assessmentState;
            const request = state.pendingRequest;
            return (
              <tr key={normalizeCode(field.cod_campo)}>
                <td className="is-field"><strong>{normalizeUpper(field.descricao)}</strong></td>
                <td>{normalizeUpper(field.regiao_agricola || '—')}</td>
                <td>{normalizeUpper(field.setor || '—')}</td>
                <td className="is-assessment">{state.nextNumber ? `${state.nextNumber}ª` : '1ª'}</td>
                <td>
                  {request ? (
                    <span className="cuc-home__request-cell is-requested">SOLICITADO · {formatDate(request.data_liberacao)}</span>
                  ) : (
                    <span className="cuc-home__request-cell is-open">AGUARDANDO</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  ) : (
    <div className="cuc-home__group-empty">
      {fieldFilter.trim() ? 'NENHUM CAMPO SEM HISTÓRICO CORRESPONDE À PESQUISA.' : 'TODOS OS CAMPOS DE GOTEJAMENTO POSSUEM HISTÓRICO DE AVALIAÇÃO.'}
    </div>
  );

  const renderPreviousHistoryMobile = (rows) => rows.length ? (
    <div className="cuc-home__pending-mobile-list">
      {rows.map((field) => {
        const history = field._latestHistory;
        const state = field._assessmentState;
        const request = state.pendingRequest;
        return (
          <article className="cuc-home__pending-mobile-item" key={normalizeCode(field.cod_campo)}>
            <div className="cuc-home__pending-mobile-item-head">
              <div>
                <strong>{normalizeUpper(field.descricao)}</strong>
                <small>{normalizeUpper(field.regiao_agricola || 'DEPA NÃO INFORMADA')} · {normalizeUpper(field.setor || 'SETOR NÃO INFORMADO')}</small>
              </div>
              <span>{state.nextNumber}ª AVAL.</span>
            </div>
            <div className="cuc-home__pending-mobile-metrics">
              <div>
                <small>ÚLTIMA AVALIAÇÃO</small>
                <strong>{formatMonthYear(history?.dt_final || history?.dt_inicial)}</strong>
              </div>
              <div>
                <small>CUC (%)</small>
                <strong className={`is-${getMetricTone('cuc', history?.cuc)}`}>{formatMetric(history?.cuc, 2)}%</strong>
              </div>
              <div>
                <small>ENTUP. (%)</small>
                <strong className={`is-${getMetricTone('entupimento', history?.entup_percentual)}`}>{formatMetric(history?.entup_percentual, 2)}%</strong>
              </div>
              <div>
                <small>VAZÃO</small>
                <strong className={`is-${getMetricTone('vazao', history?.vazao)}`}>{formatMetric(history?.vazao, 2)}</strong>
              </div>
            </div>
            <div className="cuc-home__pending-mobile-request">
              {request ? (
                <span className="cuc-home__request-cell is-requested">SOLICITADO · LIBERAÇÃO {formatDate(request.data_liberacao)}</span>
              ) : (
                <span className="cuc-home__request-cell is-open">AGUARDANDO SOLICITAÇÃO</span>
              )}
              <span className="cuc-home__pending-mobile-footnote">Sem avaliação registrada em {selectedYear}</span>
            </div>
          </article>
        );
      })}
    </div>
  ) : (
    <div className="cuc-home__group-empty">
      {fieldFilter.trim() ? 'NENHUM CAMPO COM HISTÓRICO CORRESPONDE À PESQUISA.' : `TODOS OS CAMPOS COM HISTÓRICO JÁ POSSUEM AVALIAÇÃO EM ${selectedYear}.`}
    </div>
  );

  const renderNeverEvaluatedMobile = (rows) => rows.length ? (
    <div className="cuc-home__pending-mobile-list">
      {rows.map((field) => {
        const state = field._assessmentState;
        const request = state.pendingRequest;
        return (
          <article className="cuc-home__pending-mobile-item is-new" key={normalizeCode(field.cod_campo)}>
            <div className="cuc-home__pending-mobile-item-head">
              <div>
                <strong>{normalizeUpper(field.descricao)}</strong>
                <small>{normalizeUpper(field.regiao_agricola || 'DEPA NÃO INFORMADA')} · {normalizeUpper(field.setor || 'SETOR NÃO INFORMADO')}</small>
              </div>
              <span>{state.nextNumber || 1}ª AVAL.</span>
            </div>
            <div className="cuc-home__pending-first-assessment">
              <span>Primeira avaliação CUC</span>
              <strong>Sem avaliações anteriores</strong>
            </div>
            <div className="cuc-home__pending-mobile-request">
              {request ? (
                <span className="cuc-home__request-cell is-requested">SOLICITADO · LIBERAÇÃO {formatDate(request.data_liberacao)}</span>
              ) : (
                <span className="cuc-home__request-cell is-open">SEM SOLICITAÇÃO</span>
              )}
            </div>
          </article>
        );
      })}
    </div>
  ) : (
    <div className="cuc-home__group-empty">
      {fieldFilter.trim() ? 'NENHUM CAMPO SEM HISTÓRICO CORRESPONDE À PESQUISA.' : 'TODOS OS CAMPOS DE GOTEJAMENTO POSSUEM HISTÓRICO DE AVALIAÇÃO.'}
    </div>
  );

  return (
    <div className="cuc-home">
      <CUCHeader />

      <main className="cuc-home__main">
        <div className="cuc-home__topbar">
          <nav className="cuc-home__tabs" role="tablist" aria-label="Abas do CUC">
            {TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`cuc-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  className={`cuc-home__tab ${isActive ? 'is-active' : ''}`}
                  aria-selected={isActive}
                  aria-controls="cuc-tab-panel"
                  tabIndex={isActive ? 0 : -1}
                  onClick={() => setActiveTab(tab.id)}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          <label className="cuc-home__global-search">
            <span className="cuc-home__global-search-icon" aria-hidden="true">⌕</span>
            <input
              type="text"
              value={fieldFilter}
              onChange={(event) => setFieldFilter(event.target.value)}
              placeholder="Pesquisar campo ou código..."
              aria-label="Pesquisar campos em todas as abas"
            />
            {fieldFilter && (
              <button type="button" onClick={() => setFieldFilter('')} aria-label="Limpar pesquisa">×</button>
            )}
          </label>

          <button type="button" className="cuc-home__request-button" onClick={() => setRequestModalOpen(true)}>
            <span aria-hidden="true">+</span> Solicitar
          </button>
        </div>

        <section
          id="cuc-tab-panel"
          className="cuc-home__workspace"
          role="tabpanel"
          aria-labelledby={`cuc-tab-${selectedTab.id}`}
          tabIndex={0}
        >
          <header className="cuc-home__workspace-head">
            <div className="cuc-home__workspace-title">
              <h2>
                {activeTab === 'solicitado' ? (
                  <>Solicitações: <strong>{filteredRequestRows.length}</strong></>
                ) : activeTab === 'realizado' ? (
                  <>Avaliações Realizadas: <strong>{filteredRealizedForYear.length}</strong></>
                ) : (
                  selectedTab.title
                )}
              </h2>
            </div>
            <div className="cuc-home__workspace-tools">
              {activeTab !== 'solicitado' && renderYearSelector()}
              <button type="button" className="cuc-home__refresh" onClick={() => loadDashboard(true)} disabled={loading || refreshing}>
                <span aria-hidden="true">↻</span>{refreshing ? 'ATUALIZANDO' : 'ATUALIZAR'}
              </button>
            </div>
          </header>


          {loading ? (
            <div className="cuc-home__loading"><span className="cuc-home__spinner" /><strong>CARREGANDO DADOS DO CUC...</strong></div>
          ) : error ? (
            <div className="cuc-home__load-error">
              <strong>NÃO FOI POSSÍVEL CARREGAR OS DADOS</strong>
              <p>{error}</p>
              <button type="button" onClick={() => loadDashboard(true)}>TENTAR NOVAMENTE</button>
            </div>
          ) : (
            <>
              {activeTab === 'solicitado' && (
                <>
                  {filteredRequestRows.length ? (
                    <div className="cuc-home__table-wrap cuc-home__table-wrap--requests">
                      <table className="cuc-home__table cuc-home__table--requests">
                        <thead>
                          <tr>
                            <th>CAMPO</th>
                            <th>DEPA</th>
                            <th>SETOR</th>
                            <th>LIBERADO</th>
                            <th>DIAS</th>
                            <th>ANO</th>
                            <th>AV.</th>
                            <th>SITUAÇÃO</th>
                            <th>OBSERVAÇÃO</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredRequestRows.map((row) => {
                            const days = getDaysSinceRelease(row.data_liberacao);
                            return (
                              <tr
                                key={row.id || getRequestKey(row.codigo, row.ano)}
                                className="cuc-home__interactive-row"
                                tabIndex={0}
                                onClick={() => setDetailsModal({ type: 'request', row })}
                                onKeyDown={(event) => {
                                  if (event.key === 'Enter' || event.key === ' ') {
                                    event.preventDefault();
                                    setDetailsModal({ type: 'request', row });
                                  }
                                }}
                                aria-label={`Ver detalhes da solicitação do campo ${row.campo || row.codigo}`}
                              >
                                <td className="is-field"><strong>{normalizeUpper(row.campo || '—')}</strong></td>
                                <td>{normalizeUpper(row.depa || '—')}</td>
                                <td>{normalizeUpper(row.setor || '—')}</td>
                                <td>{formatDate(row.data_liberacao)}</td>
                                <td>
                                  <span
                                    className="cuc-home__days-value"
                                    style={getDaysBadgeStyle(days, maxRequestDays, filteredRequestRows.length)}
                                    title={days == null ? 'Data de liberação não informada' : `${days} dia(s) desde a liberação`}
                                  >
                                    {days == null ? '—' : days}
                                  </span>
                                </td>
                                <td>{row.ano}</td>
                                <td className="is-assessment">{Number(row.numero_avaliacao)}ª</td>
                                <td><CUCStatus status={row.situacao_calculada} /></td>
                                <td className="is-observation" title={row.observacao_inicial || ''}>{normalizeText(row.observacao_inicial) || '—'}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <EmptyState
                      title={fieldFilter.trim() ? 'NENHUMA SOLICITAÇÃO ENCONTRADA' : 'NENHUMA SOLICITAÇÃO REGISTRADA'}
                      description={fieldFilter.trim() ? 'Não há solicitações para o campo ou código pesquisado.' : 'Use o botão Solicitar para programar uma avaliação CUC.'}
                    />
                  )}
                </>
              )}

              {activeTab === 'realizado' && (
                <>
                  {renderRealizedTable()}
                </>
              )}

              {activeTab === 'pendente' && (
                <>
                  <div className="cuc-home__pending-desktop">
                    <section className="cuc-home__pending-group">
                      <header className="cuc-home__group-head">
                        <div>
                          <span className="cuc-home__group-mark is-year">01</span>
                          <div>
                            <h3>Pendente avaliar no ano</h3>
                            <p>Campos com histórico anterior, mas sem avaliação em {selectedYear}.</p>
                          </div>
                        </div>
                        <strong>{filteredPendingGroups.previouslyEvaluated.length}</strong>
                      </header>
                      {renderPreviousHistoryTable(filteredPendingGroups.previouslyEvaluated)}
                    </section>

                    <section className="cuc-home__pending-group">
                      <header className="cuc-home__group-head">
                        <div>
                          <span className="cuc-home__group-mark is-new">02</span>
                          <div>
                            <h3>Pendente de primeira avaliação</h3>
                            <p>Campos de gotejamento sem avaliações anteriores.</p>
                          </div>
                        </div>
                        <strong>{filteredPendingGroups.neverEvaluated.length}</strong>
                      </header>
                      {renderNeverEvaluatedTable(filteredPendingGroups.neverEvaluated)}
                    </section>
                  </div>

                  <div className="cuc-home__pending-mobile">
                    <details className="cuc-home__pending-accordion">
                      <summary>
                        <span className="cuc-home__group-mark is-year">01</span>
                        <span className="cuc-home__pending-accordion-title">
                          <strong>Pendente avaliar no ano</strong>
                          <small>Com histórico, sem avaliação em {selectedYear}</small>
                        </span>
                        <b>{filteredPendingGroups.previouslyEvaluated.length}</b>
                        <span className="cuc-home__pending-chevron" aria-hidden="true" />
                      </summary>
                      {renderPreviousHistoryMobile(filteredPendingGroups.previouslyEvaluated)}
                    </details>

                    <details className="cuc-home__pending-accordion">
                      <summary>
                        <span className="cuc-home__group-mark is-new">02</span>
                        <span className="cuc-home__pending-accordion-title">
                          <strong>Pendente de primeira avaliação</strong>
                          <small>Sem avaliações anteriores</small>
                        </span>
                        <b>{filteredPendingGroups.neverEvaluated.length}</b>
                        <span className="cuc-home__pending-chevron" aria-hidden="true" />
                      </summary>
                      {renderNeverEvaluatedMobile(filteredPendingGroups.neverEvaluated)}
                    </details>
                  </div>
                </>
              )}
            </>
          )}
        </section>

      </main>

      {requestModalOpen && (
        <CUCRequestModal
          onClose={() => setRequestModalOpen(false)}
          onCreated={handleRequestCreated}
          evaluationIndex={evaluationIndexes}
          requestIndex={requestIndex}
        />
      )}

      {detailsModal && (
        <CUCRecordModal
          details={detailsModal}
          onClose={() => setDetailsModal(null)}
        />
      )}
    </div>
  );
}
