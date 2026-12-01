// ================================= DOCUMENTATION ------------------------------------------
// Script: IUPDetail
// Purpose: Gerenciador das abas de detalhamento do IUP - Índice de Uniformidade do Plantio.
// Tabs:
//   - Voos
//   - Campos
//   - Histórico
// Relationships:
//   - CardIUP
//   - IUPDetailVoos
//   - IUPDetailCampos
//   - IUPDetailCamposModal (utilizado internamente em IUPDetailCampos)
//   - IUPDetailHst
// Route:
//   - /qualyflow/iup
// ==========================================================================================

import React, { useState } from 'react';
import { useLocation } from 'react-router-dom';

import HeaderQualyFlow from '../../../components/QualyFlow/HeaderQualyFlow';
import Sidebar from '../../../components/QualyFlow/Sidebar';

import '../Style.css';
import './IUPDetail.css';

import IUPDetailVoos from './IUPDetailVoos';
import IUPDetailCampos from './IUPDetailCampos';
import IUPDetailHst from './IUPDetailHst';

// ================================= HELPERS ------------------------------------------------

const getTodayIso = () => {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const normalizeInitialDate = (value) => {
  if (typeof value !== 'string') return getTodayIso();
  const normalized = value.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(normalized) ? normalized : getTodayIso();
};

// ================================= COMPONENT ----------------------------------------------

const IUPDetail = () => {
  const location = useLocation();
  const [isSidebarOpen, setSidebarOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('voos');
  const [initialDate] = useState(() => normalizeInitialDate(location.state?.selectedDate));
  const initialYear = Number(initialDate.slice(0, 4));

  const TabButton = ({ id, label }) => {
    const isActive = activeTab === id;

    return (
      <button
        type="button"
        role="tab"
        aria-selected={isActive}
        aria-controls={`qf-iup-panel-${id}`}
        id={`qf-iup-tab-${id}`}
        tabIndex={isActive ? 0 : -1}
        onClick={() => setActiveTab(id)}
        className={`qf-iup-detail-tab ${isActive ? 'is-active' : ''}`}
      >
        <span>{label}</span>
      </button>
    );
  };

  return (
    <div className="qf-iup-detail-page">
      <HeaderQualyFlow onMenuOpen={() => setSidebarOpen(true)} />
      <Sidebar isOpen={isSidebarOpen} onClose={() => setSidebarOpen(false)} />

      <main className="qf-iup-detail-main">
        <header className="qf-iup-detail-heading">
          <span>Qualidade Agrícola</span>
          <h1>
            IUP <b>Índice de Uniformidade do Plantio</b>
          </h1>
        </header>

        <nav
          className="qf-iup-detail-tabs"
          role="tablist"
          aria-label="Detalhamento do Índice de Uniformidade do Plantio"
        >
          <TabButton id="voos" label="Voos" />
          <TabButton id="campos" label="Campos" />
          <TabButton id="historico" label="Histórico" />
        </nav>

        {/* As abas permanecem montadas para preservar filtros, dados e seleções. */}
        <section className="qf-iup-detail-content">
          <div
            id="qf-iup-panel-voos"
            role="tabpanel"
            aria-labelledby="qf-iup-tab-voos"
            className={activeTab === 'voos' ? 'block w-full' : 'hidden'}
          >
            <IUPDetailVoos initialDate={initialDate} />
          </div>

          <div
            id="qf-iup-panel-campos"
            role="tabpanel"
            aria-labelledby="qf-iup-tab-campos"
            className={activeTab === 'campos' ? 'block w-full' : 'hidden'}
          >
            <IUPDetailCampos initialYear={initialYear} />
          </div>

          <div
            id="qf-iup-panel-historico"
            role="tabpanel"
            aria-labelledby="qf-iup-tab-historico"
            className={activeTab === 'historico' ? 'block w-full' : 'hidden'}
          >
            <IUPDetailHst initialYear={initialYear} />
          </div>
        </section>
      </main>
    </div>
  );
};

export default IUPDetail;
