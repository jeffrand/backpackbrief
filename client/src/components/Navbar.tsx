import { useState } from 'react';
import { Backpack, CalendarDays, LogIn, LogOut, Menu, Settings, Sparkles, UserPlus, X } from 'lucide-react';
import type { Household, User } from '../types';

interface NavbarProps {
  route: string;
  user: User | null;
  household: Household | null;
  hrefFor: (route: string) => string;
  onNavigate: (route: string) => void;
  onLogout: () => void;
}

export function Navbar({
  route,
  user,
  household,
  hrefFor,
  onNavigate,
  onLogout,
}: NavbarProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  const navItems = [
    { path: '/', label: 'Week Overview', icon: CalendarDays },
    { path: '/onboarding', label: '2-Min Onboarding', icon: Sparkles },
    { path: '/household', label: 'Household & Parents', icon: Settings },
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
          <span className="badge badge-teal" title={user.email}>
            {household.name}
            {household.isDemo ? ' (Demo)' : ''}
          </span>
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
                    <Icon size={16} aria-hidden="true" />
                    {item.label}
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
                    {item.label}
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
