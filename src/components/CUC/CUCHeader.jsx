import React from 'react';
import { useNavigate } from 'react-router-dom';
import cucLogo from '../../gallery/logo/cuc.png';

const CUCHeader = () => {
  const navigate = useNavigate();

  const handleBrandKeyDown = (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      navigate('/cuc');
    }
  };

  return (
    <>
      <header className="cuc-header">
        <div className="cuc-header__inner">
          <div
            className="cuc-header__brand"
            onClick={() => navigate('/cuc')}
            onKeyDown={handleBrandKeyDown}
            role="button"
            tabIndex={0}
            aria-label="Ir para o início do CUC"
          >
            <img src={cucLogo} alt="CUC" className="cuc-header__logo" />
            <div className="cuc-header__brand-text">
              <strong>CUC</strong>
              <span>Painel de acompanhamento</span>
            </div>
          </div>

          <div className="cuc-header__actions">
            <button
              type="button"
              className="cuc-header__home"
              onClick={() => navigate('/')}
            >
              Início
            </button>
          </div>
        </div>
      </header>

      <style>{`
        .cuc-header {
          --cuc-header-green: #21834b;
          --cuc-header-orange: #e97924;
          position: sticky;
          top: 0;
          z-index: 40;
          isolation: isolate;
          width: 100%;
          border-bottom: 1px solid #e1e8e2;
          background: rgba(255,255,255,.97);
          -webkit-backdrop-filter: blur(10px);
          backdrop-filter: blur(10px);
          box-shadow: 0 2px 8px rgba(28,54,35,.045);
        }

        .cuc-header::after {
          position: absolute;
          right: 0;
          bottom: -1px;
          left: 0;
          height: 2px;
          content: '';
          pointer-events: none;
          background: linear-gradient(90deg, transparent, rgba(33,131,75,.45) 23%, rgba(233,121,36,.55) 77%, transparent);
        }

        .cuc-header__inner {
          width: 100%;
          min-height: 68px;
          padding: 7px clamp(12px, 2vw, 20px);
          display: flex;
          align-items: center;
          gap: 10px;
        }

        .cuc-header__brand {
          min-width: 0;
          display: flex;
          align-items: center;
          gap: 9px;
          border-radius: 8px;
          color: #203629;
          cursor: pointer;
          outline: none;
          text-decoration: none;
        }

        .cuc-header__brand:focus-visible {
          outline: 2px solid rgba(33,131,75,.7);
          outline-offset: 3px;
        }

        .cuc-header__logo {
          width: 50px;
          height: 50px;
          flex: 0 0 50px;
          object-fit: contain;
        }

        .cuc-header__brand-text {
          min-width: 0;
          display: flex;
          flex-direction: column;
          line-height: 1.05;
        }

        .cuc-header__brand-text strong {
          color: #1d4d2d;
          font-size: 16px;
          font-weight: 900;
          letter-spacing: -.02em;
        }

        .cuc-header__brand-text span {
          margin-top: 4px;
          color: #758278;
          font-size: 9px;
          font-weight: 750;
          letter-spacing: .07em;
          text-transform: uppercase;
          white-space: nowrap;
        }

        .cuc-header__actions {
          margin-left: auto;
          display: flex;
          align-items: center;
          gap: 8px;
        }

        .cuc-header__home {
          min-width: 76px;
          height: 40px;
          padding: 0 13px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          border: 1px solid #d5e4d8;
          border-radius: 8px;
          background: #f3f8f4;
          color: #28623b;
          font: inherit;
          font-size: 10px;
          font-weight: 850;
          cursor: pointer;
          transition: border-color .16s ease, background .16s ease, color .16s ease, transform .16s ease;
        }

        .cuc-header__home:hover {
          transform: translateY(-1px);
          border-color: var(--cuc-header-green);
          background: #eaf5ed;
          color: #174f2b;
        }

        .cuc-header__home:focus-visible {
          outline: 2px solid rgba(33,131,75,.7);
          outline-offset: 2px;
        }

        @media (max-width: 520px) {
          .cuc-header__inner { min-height: 62px; padding: 6px 10px; gap: 7px; }
          .cuc-header__logo { width: 46px; height: 46px; flex-basis: 46px; }
          .cuc-header__brand-text strong { font-size: 14px; }
          .cuc-header__brand-text span { font-size: 8px; letter-spacing: .055em; }
          .cuc-header__home { height: 37px; min-width: 65px; padding: 0 10px; font-size: 9px; }
        }

        @media (max-width: 340px) {
          .cuc-header__brand-text span { display: none; }
          .cuc-header__logo { width: 42px; height: 42px; flex-basis: 42px; }
        }
      `}</style>
    </>
  );
};

export default CUCHeader;
