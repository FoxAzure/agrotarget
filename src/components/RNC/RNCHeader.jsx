import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useRNCAuth } from '../../lib/RNCAuthContext';
import rncLogo from '../../gallery/logo/rnc.png';

const RNCHeader = ({ onMenuOpen }) => {
  const navigate = useNavigate();
  const { user, isAdmin } = useRNCAuth();
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const profileRef = useRef(null);

  const goToRNC = () => navigate('/rnc');
  const goToLogin = () => navigate('/rnc/login');

  const handleBrandKeyDown = (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      goToRNC();
    }
  };

  useEffect(() => {
    if (!isProfileOpen) return undefined;

    const handleOutsideClick = (event) => {
      if (profileRef.current && !profileRef.current.contains(event.target)) {
        setIsProfileOpen(false);
      }
    };

    const handleEscape = (event) => {
      if (event.key === 'Escape') setIsProfileOpen(false);
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);

    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isProfileOpen]);

  const userInitial = user?.nick?.trim()?.charAt(0)?.toUpperCase() || 'U';

  return (
    <>
      <header className="rnc-header">
        <div className="rnc-header__inner">
          <div
            className="rnc-header__brand"
            onClick={goToRNC}
            onKeyDown={handleBrandKeyDown}
            role="button"
            tabIndex={0}
            aria-label="Ir para o início do RNC"
          >
            <img src={rncLogo} alt="RNC" className="rnc-header__logo" />

            <div className="rnc-header__brand-text">
              <strong>RNC</strong>
              <span>Não Conformidades</span>
            </div>
          </div>

          <div className="rnc-header__actions">
            {user && (
              <div
                ref={profileRef}
                className={`rnc-header__profile ${isProfileOpen ? 'is-open' : ''}`}
              >
                <button
                  type="button"
                  className="rnc-header__profile-trigger"
                  onClick={() => setIsProfileOpen((current) => !current)}
                  aria-label={`Exibir informações de ${user.nick}`}
                  aria-expanded={isProfileOpen}
                  aria-haspopup="true"
                >
                  <span className="rnc-header__avatar" aria-hidden="true">
                    {userInitial}
                  </span>

                  <span className="rnc-header__profile-text">
                    <strong>{user.nick}</strong>
                    {isAdmin && <small>{user.nivel}</small>}
                  </span>
                </button>

                <div className="rnc-header__profile-popover" role="tooltip">
                  <span className="rnc-header__profile-popover-arrow" aria-hidden="true" />
                  <small>Usuário conectado</small>
                  <strong>{user.nick}</strong>
                  {isAdmin && <span>{user.nivel}</span>}
                </div>
              </div>
            )}

            <div className="rnc-header__buttons">
              <button
                type="button"
                className="rnc-header__button rnc-header__button--ghost"
                onClick={() => navigate('/')}
              >
                Início
              </button>

              {/* A saída fica somente na sidebar. No cabeçalho, Entrar aparece apenas para visitantes. */}
              {!user && (
                <button
                  type="button"
                  className="rnc-header__button rnc-header__button--login"
                  onClick={goToLogin}
                >
                  Entrar
                </button>
              )}

              <button
                type="button"
                className="rnc-header__menu"
                onClick={onMenuOpen}
                aria-label="Abrir menu do RNC"
              >
                <span aria-hidden="true">☰</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      <style>{`
        .rnc-header__actions,
        .rnc-header__buttons {
          display: flex;
          align-items: center;
        }

        .rnc-header__actions {
          min-width: 0;
          margin-left: auto;
          gap: 14px;
        }

        .rnc-header__buttons {
          flex: 0 0 auto;
          gap: 8px;
        }

        .rnc-header__profile {
          position: relative;
          min-width: 0;
        }

        .rnc-header__profile-trigger {
          max-width: 230px;
          padding: 4px 12px 4px 4px;
          display: flex;
          align-items: center;
          gap: 9px;
          border: 0;
          border-right: 1px solid rgba(148, 163, 184, .2);
          border-radius: 999px 0 0 999px;
          color: #e2e8f0;
          background: transparent;
          cursor: pointer;
          font: inherit;
          text-align: left;
        }

        .rnc-header__profile-trigger:focus-visible {
          outline: 2px solid rgba(16, 185, 129, .8);
          outline-offset: 3px;
        }

        .rnc-header__avatar {
          width: 38px;
          height: 38px;
          flex: 0 0 38px;
          display: grid;
          place-items: center;
          border: 1px solid rgba(255, 255, 255, .14);
          border-radius: 50%;
          color: #fff;
          background: #0f766e;
          box-shadow: 0 3px 10px rgba(2, 6, 23, .2);
          font-size: .9rem;
          font-weight: 850;
        }

        .rnc-header__profile-text {
          min-width: 0;
          display: flex;
          flex-direction: column;
          line-height: 1.15;
        }

        .rnc-header__profile-text strong {
          max-width: 155px;
          overflow: hidden;
          color: #f8fafc;
          font-size: 11px;
          font-weight: 800;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .rnc-header__profile-text small {
          margin-top: 3px;
          color: #94a3b8;
          font-size: 9px;
          font-weight: 750;
          text-transform: capitalize;
        }

        .rnc-header__profile-popover {
          position: absolute;
          top: calc(100% + 12px);
          right: 10px;
          z-index: 70;
          width: max-content;
          min-width: 190px;
          max-width: min(280px, calc(100vw - 24px));
          padding: 13px 15px;
          border: 1px solid #3b4b61;
          border-radius: 11px;
          color: #f8fafc;
          background: #172234;
          box-shadow: 0 14px 34px rgba(2, 6, 23, .3);
          opacity: 0;
          visibility: hidden;
          transform: translateY(-5px);
          transition: opacity 150ms ease, transform 150ms ease, visibility 150ms ease;
          pointer-events: none;
        }

        .rnc-header__profile-popover-arrow {
          position: absolute;
          top: -7px;
          right: 17px;
          width: 13px;
          height: 13px;
          border-top: 1px solid #3b4b61;
          border-left: 1px solid #3b4b61;
          background: #172234;
          transform: rotate(45deg);
        }

        .rnc-header__profile-popover small,
        .rnc-header__profile-popover strong,
        .rnc-header__profile-popover > span:not(.rnc-header__profile-popover-arrow) {
          position: relative;
          display: block;
        }

        .rnc-header__profile-popover small {
          margin-bottom: 5px;
          color: #94a3b8;
          font-size: 9px;
          font-weight: 800;
          letter-spacing: .04em;
          text-transform: uppercase;
        }

        .rnc-header__profile-popover strong {
          overflow-wrap: anywhere;
          color: #6ee7b7;
          font-size: 12px;
          line-height: 1.35;
        }

        .rnc-header__profile-popover > span:not(.rnc-header__profile-popover-arrow) {
          margin-top: 5px;
          color: #cbd5e1;
          font-size: 10px;
          font-weight: 700;
          text-transform: capitalize;
        }

        .rnc-header__profile.is-open .rnc-header__profile-popover,
        .rnc-header__profile:hover .rnc-header__profile-popover,
        .rnc-header__profile:focus-within .rnc-header__profile-popover {
          opacity: 1;
          visibility: visible;
          transform: translateY(0);
          pointer-events: auto;
        }

        @media (max-width: 760px) {
          .rnc-header__inner {
            gap: 8px;
          }

          .rnc-header__actions {
            gap: 9px;
          }

          .rnc-header__buttons {
            gap: 7px;
          }

          .rnc-header__profile-trigger {
            max-width: none;
            padding: 0;
            border: 0;
            border-radius: 50%;
          }

          .rnc-header__profile-text {
            display: none;
          }

          .rnc-header__avatar {
            width: 36px;
            height: 36px;
            flex-basis: 36px;
            font-size: .85rem;
          }

          .rnc-header__profile-popover {
            right: -5px;
          }

          .rnc-header__profile-popover-arrow {
            right: 16px;
          }

          /* Mantém o acesso à página inicial também em telas mobile. */
          .rnc-header .rnc-header__button--ghost {
            display: inline-flex;
            min-width: 58px;
            padding: 0 10px;
            font-size: 9px;
            white-space: nowrap;
          }

          .rnc-header .rnc-header__button--login,
          .rnc-header .rnc-header__menu {
            height: 40px;
          }

          .rnc-header .rnc-header__button--login {
            min-width: 66px;
            padding: 0 11px;
            font-size: 9px;
          }

          .rnc-header .rnc-header__menu {
            width: 42px;
            min-width: 42px;
            font-size: 17px;
          }
        }

        @media (max-width: 380px) {
          .rnc-header__inner {
            padding-right: 8px;
            padding-left: 8px;
          }

          .rnc-header__brand {
            gap: 6px;
          }

          .rnc-header__brand-text span {
            font-size: 7px;
            letter-spacing: .045em;
          }

          .rnc-header__actions {
            gap: 7px;
          }

          .rnc-header__buttons {
            gap: 6px;
          }

          .rnc-header .rnc-header__button--ghost {
            min-width: 54px;
            padding: 0 8px;
            font-size: 8px;
          }

          .rnc-header .rnc-header__menu {
            width: 39px;
            min-width: 39px;
          }
        }

        @media (max-width: 330px) {
          .rnc-header__brand-text span {
            display: none;
          }

          .rnc-header__logo {
            width: 42px;
            height: 42px;
            flex-basis: 42px;
          }
        }
      `}</style>
    </>
  );
};

export default RNCHeader;
