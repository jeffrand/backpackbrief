import { useState } from 'react';
import {
  AlertTriangle,
  Backpack,
  BellRing,
  CalendarDays,
  CreditCard,
  Inbox,
  LogIn,
  LogOut,
  Menu,
  Send,
  Settings,
  Share2,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react';
import type { Household, User } from '../types';

interface NavbarProps {
  route: string;
  user: User | null;
  household: Household | null;
  pendingReviewCount?: number;
  hrefFor: (route: string) => string;
  onNavigate: (route: string) => void;
  onLogout: () => void;
}

export function Navbar({
  route,
  user,
  household,
  pendingReviewCount = 0,
  hrefFor,
  onNavigate,
  onLogout,
}: NavbarProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  const navItems = [
    { path: '/', label: 'Week Overview', shortLabel: 'Week', icon: CalendarDays, badge: 0 },
    { path: '/inbox', label: 'Ingest & Sync', shortLabel: 'Ingest', icon: Inbox, badge: 0 },
    { path: '/review', label: 'Review Queue', shortLabel: 'Review', icon: AlertTriangle, badge: pendingReviewCount },
    { path: '/dispatches', label: 'Parent Dispatches', shortLabel: 'Dispatches', icon: Send, badge: 0 },
    { path: '/brief', label: '7:00 AM Brief', shortLabel: '7am Brief', icon: BellRing, badge: 0 },
    { path: '/feeds', label: 'Shared Feeds', shortLabel: 'Feeds', icon: Share2, badge: 0 },
    { path: '/billing', label: 'Plan & Billing', shortLabel: 'Billing', icon: CreditCard, badge: 0 },
    { path: '/onboarding', label: '2-Min Onboarding', shortLabel: 'Setup', icon: Sparkles, badge: 0 },
    { path: '/household', label: 'Household', shortLabel: 'Household', icon: Settings, badge: 0 },
  ];

  const handleNavClick = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    e.preventDefault();
    setMenuOpen(false);
    onNavigate(path);
  };

  const accountButtons = (
    <>
      {user && household ? (
        <>
          {!household.isDemo && (
            <span className="badge badge-teal" title={user.email}>
              {household.name}
            </span>
          )}
          {household.isDemo ? (
            <a
              href={hrefFor('/signup')}
              className="btn btn-primary btn-sm"
              onClick={(e) => handleNavClick(e, '/signup')}
            >
              <UserPlus size={15} aria-hidden="true" />
              Create Household
            </a>
          ) : (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setMenuOpen(false);
                onLogout();
              }}
            >
              <LogOut size={15} aria-hidden="true" />
              Sign out
            </button>
          )}
          {household.isDemo && (
            <a
              href={hrefFor('/login')}
              className="btn btn-secondary btn-sm"
              onClick={(e) => handleNavClick(e, '/login')}
            >
              <LogIn size={15} aria-hidden="true" />
              Sign in
            </a>
          )}
        </>
      ) : (
        <>
          <a
            href={hrefFor('/login')}
            className="btn btn-secondary btn-sm"
            onClick={(e) => handleNavClick(e, '/login')}
          >
            <LogIn size={15} aria-hidden="true" />
            Sign in
          </a>
          <a
            href={hrefFor('/signup')}
            className="btn btn-primary btn-sm"
            onClick={(e) => handleNavClick(e, '/signup')}
          >
            <UserPlus size={15} aria-hidden="true" />
            Sign up
          </a>
        </>
      )}
    </>
  );

  return (
    <header className="site-header">
      <a href="#main-content" className="skip-link visually-hidden">
        Skip to main content
      </a>
      <div className="header-inner">
        <a
          href={hrefFor('/')}
          className="brand-link"
          onClick={(e) => handleNavClick(e, '/')}
        >
          <span className="brand-mark" aria-hidden="true">
            <Backpack size={19} />
          </span>
          <span>
            BackpackBrief
            <span className="brand-sub">Zero-App Family Calendar</span>
          </span>
        </a>

        <nav className="desktop-nav" aria-label="Primary">
          <ul className="nav-links">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isCurrent = route === item.path;
              return (
                <li key={item.path}>
                  <a
                    href={hrefFor(item.path)}
                    className="nav-link"
                    aria-current={isCurrent ? 'page' : undefined}
                    onClick={(e) => handleNavClick(e, item.path)}
                  >
                    <Icon size={15} aria-hidden="true" />
                    <span>{item.shortLabel}</span>
                    {item.badge > 0 && (
                      <span className="nav-count-pill" aria-label={`${item.badge} pending`}>
                        {item.badge}
                      </span>
                    )}
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="desktop-actions">{accountButtons}</div>

        <button
          type="button"
          className="menu-toggle"
          aria-expanded={menuOpen}
          aria-controls="mobile-nav-panel"
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          onClick={() => setMenuOpen((prev) => !prev)}
        >
          {menuOpen ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
          <span>Menu</span>
        </button>
      </div>

      <div id="mobile-nav-panel" className={`nav-panel${menuOpen ? ' is-open' : ''}`}>
        <nav aria-label="Mobile navigation">
          <ul className="nav-links">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isCurrent = route === item.path;
              return (
                <li key={item.path}>
                  <a
                    href={hrefFor(item.path)}
                    className="nav-link"
                    aria-current={isCurrent ? 'page' : undefined}
                    onClick={(e) => handleNavClick(e, item.path)}
                  >
                    <Icon size={16} aria-hidden="true" />
                    <span>{item.label}</span>
                    {item.badge > 0 && (
                      <span className="nav-count-pill" aria-label={`${item.badge} pending`}>
                        {item.badge}
                      </span>
                    )}
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="nav-account">{accountButtons}</div>
      </div>
    </header>
  );
}
