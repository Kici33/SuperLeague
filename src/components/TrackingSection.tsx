import type { ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { useTracking } from '@/hooks/useTracking';

type Resource = 'matches' | 'masteries' | 'eternals' | 'skins';
const LABELS: Record<Resource, string> = {
  matches: 'match history',
  masteries: 'mastery data',
  eternals: 'Eternals',
  skins: 'skins',
};
const SYNC_TIME = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default function TrackingSection({ resource, children }: { resource: Resource; children: ReactNode }) {
  const { snapshot, account, loading, syncing, isLive, error, refresh } = useTracking();
  const savedAt = snapshot?.syncedAt[resource];
  const hasData = snapshot?.[resource] != null;
  const waiting = !hasData && (loading || (isLive && syncing));
  const canRefresh = Boolean(account && isLive);

  return (
    <div className="space-y-5">
      {account && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="max-w-full break-words font-semibold text-ink-bright">{account.name}</span>
            <span className="badge-muted">{isLive ? 'League connected' : 'Saved account'}</span>
            {typeof savedAt === 'number' && Number.isFinite(savedAt) && (
              <span className="text-ink-muted">
                Last synced <time dateTime={new Date(savedAt).toISOString()}>{SYNC_TIME.format(savedAt)}</time>
              </span>
            )}
          </div>
          {canRefresh && (
            <button type="button" className="btn-ghost" onClick={() => void refresh().catch(() => undefined)} disabled={syncing || loading}>
              <RefreshCw size={15} aria-hidden="true" className={syncing ? 'animate-spin' : ''} />
              {syncing ? 'Syncing…' : 'Sync now'}
            </button>
          )}
        </div>
      )}
      {hasData ? (
        <>
          {isLive && error && <p className="text-sm text-ink-dim" role="status">Showing the last successful sync.</p>}
          {children}
        </>
      ) : (
        <div className="card page-empty p-8" role="status">
          <p className="subheading text-ink-bright">
            {waiting ? `Loading ${LABELS[resource]}…` : `No saved ${LABELS[resource]}`}
          </p>
          {!waiting && (
            <p className="mt-1 text-sm text-ink-dim">
              {error
                ? (isLive ? 'Sync again to try loading this section.' : 'Saved data could not be loaded.')
                : isLive
                  ? 'Sync again to read this section from League.'
                  : 'Open League of Legends and sign in to save your progress.'}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
