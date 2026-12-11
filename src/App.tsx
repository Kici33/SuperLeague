import { Suspense, useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowUpRight, Check, ChevronRight, Copy, Radio, RefreshCw, Search, Unplug, X, Zap } from 'lucide-react';
import { LcuContext, useLcu, useLcuConnection } from '@/hooks/useLcu';
import { TrackingContext, useTrackingState } from '@/hooks/useTracking';
import { useUpdater } from '@/hooks/useUpdater';
import { getProfileIconUrl } from '@/lib/lcu-api';
import { readSettings, SETTINGS_KEY } from '@/lib/settings';
import type { AppSettings } from '@/lib/types';
import { getPage, groups, navigation, pages, type PageKey } from './pages_config';
import SettingsPage from './pages/settings';
import './App.css';

function PageSearch({ dialog }: { dialog: React.RefObject<HTMLDialogElement | null> }) {
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const results = navigation.filter(([, page]) =>
    `${page.label} ${page.group}`.toLowerCase().includes(query.trim().toLowerCase()),
  );

  return (
    <dialog
      ref={dialog}
      className="page-search"
      aria-label="Go to a page"
      onClose={() => setQuery('')}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && event.target === input.current && results[0]) {
          window.location.hash = results[0][0];
          dialog.current?.close();
        }
      }}
    >
      <div className="search-field">
        <Search size={19} />
        <input ref={input} autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Go to a page…" aria-label="Find a page" />
        <button type="button" className="icon-button" aria-label="Close search" onClick={() => dialog.current?.close()}><X size={18} /></button>
      </div>
      <ul className="search-results">
        {results.map(([key, { label, icon: Icon, group }]) => (
          <li key={key}>
            <a href={`#${key}`} onClick={() => dialog.current?.close()}>
              <Icon size={17} /> <span>{label}</span> <small>{group}</small> <ArrowUpRight size={14} />
            </a>
          </li>
        ))}
        {results.length === 0 && <li className="p-4 text-sm text-ink-dim">No matching pages.</li>}
      </ul>
    </dialog>
  );
}

export default function App() {
  const [settings, setSettings] = useState(readSettings);
  const connection = useLcuConnection(settings.refreshInterval * 1000, settings.autoConnect);
  const saveSettings = (next: AppSettings) => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    setSettings(next);
  };
  return (
    <LcuContext.Provider value={connection}>
      <AppShell settings={settings} saveSettings={saveSettings} />
    </LcuContext.Provider>
  );
}

function AppShell({ settings, saveSettings }: { settings: AppSettings; saveSettings: (next: AppSettings) => void }) {
  const [activePage, setActivePage] = useState<PageKey>(getPage);
  const [clipboardStatus, setClipboardStatus] = useState('');
  const { connected, summoner, loading, refresh } = useLcu();
  const tracking = useTrackingState();
  const updater = useUpdater(settings.releaseChannel);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const viewport = useRef<HTMLElement>(null);
  const railNav = useRef<HTMLElement>(null);
  const shouldFocusPage = useRef(false);

  useEffect(() => {
    const navigate = () => {
      shouldFocusPage.current = true;
      setActivePage(getPage());
    };
    const searchShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (!dialog.current?.open) dialog.current?.showModal();
      }
    };
    window.addEventListener('hashchange', navigate);
    window.addEventListener('keydown', searchShortcut);
    return () => {
      window.removeEventListener('hashchange', navigate);
      window.removeEventListener('keydown', searchShortcut);
    };
  }, []);

  useEffect(() => {
    viewport.current?.scrollTo(0, 0);
    railNav.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (shouldFocusPage.current) {
      heading.current?.focus({ preventScroll: true });
      shouldFocusPage.current = false;
    }
  }, [activePage]);

  useEffect(() => {
    if (!clipboardStatus) return;
    const timeout = window.setTimeout(() => setClipboardStatus(''), 2200);
    return () => window.clearTimeout(timeout);
  }, [clipboardStatus]);

  const accountName = summoner?.gameName || summoner?.displayName || '';
  const riotId = summoner?.tagLine ? `${accountName}#${summoner.tagLine}` : accountName;
  const copyRiotId = async () => {
    try {
      await navigator.clipboard.writeText(riotId);
      setClipboardStatus('Riot ID copied');
    } catch {
      setClipboardStatus('Clipboard unavailable');
    }
  };

  const [, page] = navigation.find(([key]) => key === activePage) ?? navigation[0];
  const ActivePage = page.component;
  const showConnectionState = page.requiresAccount && !summoner;
  const updateAvailable = ['available', 'downloading', 'installing', 'restarting'].includes(updater.status.kind);

  return (
    <TrackingContext.Provider value={tracking}>
      <div className="app-shell">
        <aside className="app-rail">
          <a className="app-brand" href="#dashboard" aria-label="SuperLeague overview">
            <span className="brand-mark"><Zap size={19} fill="currentColor" /></span>
            <span className="rail-label">Super<span>League</span></span>
          </a>
          <nav aria-label="Main navigation" className="app-nav" ref={railNav}>
            {groups.map(group => (
              <section key={group} aria-label={group}>
                <p className="nav-group">{group}</p>
                {navigation.filter(([, item]) => item.group === group).map(([key, { label, icon: Icon }]) => (
                  <a
                    className="nav-item"
                    key={key}
                    href={`#${key}`}
                    aria-label={label}
                    aria-current={key === activePage ? 'page' : undefined}
                    title={label}
                  >
                    <Icon size={16} aria-hidden="true" />
                    <span className="rail-label">{label}</span>
                  </a>
                ))}
              </section>
            ))}
          </nav>
          <div className="rail-bottom">
            {summoner ? (
              <button type="button" onClick={copyRiotId} className="rail-account" title="Copy Riot ID" aria-label={`${accountName}${summoner.tagLine ? ` #${summoner.tagLine} ·` : ''} Level ${summoner.summonerLevel}, copy Riot ID`}>
                <img src={getProfileIconUrl(summoner.profileIconId)} alt="" />
                <span className="rail-label">
                  <strong>{accountName}</strong>
                  <small>{summoner.tagLine ? `#${summoner.tagLine} · ` : ''}Level {summoner.summonerLevel}</small>
                </span>
                <span className="rail-label">{clipboardStatus === 'Riot ID copied' ? <Check size={14} /> : <Copy size={14} />}</span>
              </button>
            ) : <a className="rail-account" href="#settings" title="Connection settings"><Radio size={18} /><span className="rail-label">League Client</span></a>}
            <span className="sr-only" role="status">{clipboardStatus}</span>
          </div>
        </aside>

        <div className="app-workspace">
          <header className="app-topbar">
            <div className="app-crumb"><span>{page.group}</span><ChevronRight size={13} /><span>{page.label}</span></div>
            <div className="topbar-actions">
              <button type="button" className="topbar-search" aria-keyshortcuts="Control+k Meta+k" aria-label="Go to a page Ctrl K" onClick={() => dialog.current?.showModal()}>
                <Search size={15} /><span>Go to a page</span>{' '}<kbd aria-hidden="true">Ctrl K</kbd>
              </button>
              {updateAvailable && (
                <a className="icon-button update-link" href="#settings" title="App update available" aria-label="App update available">
                  <ArrowDownToLine size={17} />
                </a>
              )}
              <div className="connection-control">
                <span role="status" className={connected ? 'is-online' : ''}>
                  <i aria-hidden="true" />
                  {loading ? 'Connecting…' : connected ? 'Client connected' : 'Client offline'}
                </span>
                <button type="button" className="icon-button" aria-label="Reconnect to League" title="Reconnect to League" disabled={loading} onClick={refresh}>
                  <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                </button>
              </div>
            </div>
          </header>

          <main className="app-scroll" ref={viewport}>
            <div className="app-page">
              <h1 className="app-page-title" tabIndex={-1} ref={heading}>{pages[activePage].label}</h1>
              {showConnectionState ? (
                <section className="card connection-empty">
                  <Unplug size={24} className="text-accent" />
                  <h2>{loading ? 'Connecting to League' : connected ? 'Waiting for your account' : 'League client is offline'}</h2>
                  <p>{connected ? 'Sign in to League of Legends to load this page.' : 'Open League of Legends and sign in to load this page.'}</p>
                  <button type="button" className="btn-ghost" onClick={refresh} disabled={loading}><RefreshCw size={15} /> Reconnect</button>
                </section>
              ) : (
                <Suspense fallback={<p role="status" className="p-6 text-ink-dim">Loading {page.label.toLowerCase()}…</p>}>
                  {activePage === 'settings' ? (
                    <SettingsPage settings={settings} save={saveSettings} updater={updater} />
                  ) : ActivePage && (
                    <ActivePage key={page.requiresAccount
                      ? `${activePage}:${summoner?.puuid ?? summoner?.summonerId ?? 'offline'}`
                      : activePage} />
                  )}
                </Suspense>
              )}
            </div>
          </main>
        </div>
        <PageSearch dialog={dialog} />
      </div>
    </TrackingContext.Provider>
  );
}
