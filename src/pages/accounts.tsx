import { useState } from 'react';
import { Check, ChevronRight, Clock3, Radio, RefreshCw, Shield, Star, Trophy, UserRound, Users } from 'lucide-react';
import { useLcu } from '@/hooks/useLcu';
import { useTracking } from '@/hooks/useTracking';
import { useChampionCatalog } from '@/lib/champion-catalog';
import { getChampionIconUrl, getProfileIconUrl } from '@/lib/lcu-api';
import { formatNumber } from '@/lib/utils';

const QUEUES = [
  { id: 'RANKED_SOLO_5x5', label: 'Ranked Solo/Duo' },
  { id: 'RANKED_FLEX_SR', label: 'Ranked Flex' },
] as const;

const TIER_NAMES: Record<string, string> = {
  I: 'Iron', IRON: 'Iron', B: 'Bronze', BRONZE: 'Bronze', S: 'Silver', SILVER: 'Silver',
  G: 'Gold', GOLD: 'Gold', P: 'Platinum', PLATINUM: 'Platinum', E: 'Emerald', EMERALD: 'Emerald',
  D: 'Diamond', DIAMOND: 'Diamond', M: 'Master', MASTER: 'Master',
  GM: 'Grandmaster', GRANDMASTER: 'Grandmaster', C: 'Challenger', CHALLENGER: 'Challenger',
};

const syncDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function SyncTime({ timestamp }: { timestamp: number | null }) {
  if (!timestamp || !Number.isFinite(timestamp)) return <>Awaiting first sync</>;
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return <>Sync time unavailable</>;
  return <time dateTime={date.toISOString()}>{syncDate.format(date)}</time>;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function asCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function getMasteryRows(payload: unknown) {
  return (Array.isArray(payload) ? payload : [])
    .flatMap((value: unknown) => {
      const row = asRecord(value);
      const championId = asCount(row?.championId);
      const points = asCount(row?.championPoints);
      const level = asCount(row?.championLevel);
      return championId && points !== null ? [{ championId, points, level }] : [];
    })
    .sort((a, b) => b.points - a.points);
}

function getRankedQueue(payload: unknown, queue: string) {
  const record = asRecord(payload);
  const byId = asRecord(record?.queueMap);
  if (byId && queue in byId) return asRecord(byId[queue]);
  if (!Array.isArray(record?.queues)) return null;
  return (record.queues as unknown[])
    .map(asRecord)
    .find(item => item?.queueType === queue) ?? null;
}

function Avatar({ iconId, compact = false }: { iconId?: number | null; compact?: boolean }) {
  const [unavailable, setUnavailable] = useState(false);
  return (
    <span className={`relative grid shrink-0 place-items-center overflow-hidden rounded-lg border border-white/10 bg-raised text-ink-muted ${compact ? 'h-8 w-8' : 'h-12 w-12'}`}>
      <UserRound size={compact ? 15 : 20} aria-hidden="true" />
      {typeof iconId === 'number' && !unavailable && (
        <img src={getProfileIconUrl(iconId)} onError={() => setUnavailable(true)} alt="" loading={compact ? 'lazy' : undefined} className="absolute inset-0 h-full w-full object-cover" />
      )}
    </span>
  );
}

export default function Accounts() {
  const { connected, summoner, loading, refresh: reconnect } = useLcu();
  const { accounts, account, selectedPuuid, isLive, snapshot, selectAccount, syncing, liveSyncing, liveError, loading: profilesLoading, refresh, error } = useTracking();
  const [selecting, setSelecting] = useState(false);
  const [selectionError, setSelectionError] = useState('');
  const championCatalog = useChampionCatalog();
  const liveName = summoner?.gameName || summoner?.displayName || '';
  const liveRiotId = summoner?.tagLine ? `${liveName}#${summoner.tagLine}` : liveName;
  const data = account && snapshot?.summoner.puuid === account.puuid ? snapshot : null;
  const selectedProfile = data?.summoner ?? (isLive && summoner?.puuid === account?.puuid ? summoner : null);
  const masteries = getMasteryRows(data?.masteries);
  const totalMastery = masteries.reduce((total, entry) => total + entry.points, 0);
  const selectedIconId = selectedProfile?.profileIconId ?? account?.profileIconId;

  const chooseAccount = async (puuid: string | null) => {
    setSelecting(true);
    setSelectionError('');
    try {
      await selectAccount(puuid);
    } catch {
      setSelectionError('Could not open this account. Try again.');
    } finally {
      setSelecting(false);
    }
  };

  return (
    <div className="grid gap-4 animate-slide-up">
      <section className="card flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5" aria-labelledby="league-account-heading">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar key={summoner?.profileIconId ?? 'no-live-icon'} iconId={summoner?.profileIconId} />
          <div className="min-w-0">
            <h2 id="league-account-heading" className="text-sm font-semibold text-ink-bright">League sign-in</h2>
            <p className="break-all text-sm text-ink-dim">
              {liveRiotId || (loading ? 'Connecting to the League client…' : connected ? 'Waiting for sign-in' : 'League client is offline')}
            </p>
          </div>
        </div>
        <button
          type="button"
          className="btn-primary"
          disabled={loading || liveSyncing}
          onClick={() => void (summoner ? refresh() : reconnect())}
        >
          <RefreshCw className={liveSyncing || loading ? 'animate-spin' : undefined} size={15} aria-hidden="true" />
          {liveSyncing ? 'Syncing…' : summoner ? 'Sync now' : 'Reconnect'}
        </button>
        <p className="basis-full text-sm text-ink-muted">
          Sign in to another account in League of Legends to start saving its progress on this device.
        </p>
        {liveError && <p className="basis-full text-sm text-ruby" role="status">{liveError}</p>}
      </section>

      <div className="grid items-start gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,19rem),1fr))]">
        <section className="card min-w-0 p-4 sm:p-5" aria-labelledby="saved-accounts-heading">
          <h2 id="saved-accounts-heading" className="subheading flex items-center gap-2">
            <Users size={17} className="text-accent" aria-hidden="true" />
            Saved accounts
          </h2>
          <p className="mb-4 mt-2 text-sm text-ink-dim">Choose a saved account to view its progress while League is closed.</p>
          <button
            type="button"
            className="btn-ghost mb-4 w-full justify-start gap-2"
            aria-pressed={selectedPuuid === null}
            disabled={selecting}
            onClick={() => void chooseAccount(null)}
          >
            <Radio size={16} aria-hidden="true" /> Follow League sign-in
            {selectedPuuid === null && <Check size={16} className="ml-auto shrink-0 text-accent" aria-hidden="true" />}
          </button>
          {accounts.length === 0 ? (
            <p className="rounded-lg border border-dashed border-white/10 p-4 text-sm text-ink-dim">
              {profilesLoading ? 'Loading saved accounts…' : syncing ? 'Saving your first account…' : 'Accounts appear here after their first sync.'}
            </p>
          ) : (
            <ul className="space-y-2">
              {accounts.map(saved => {
                const viewing = saved.puuid === account?.puuid;
                const live = saved.puuid === summoner?.puuid;
                return (
                  <li key={saved.puuid}>
                    <button
                      type="button"
                      onClick={() => void chooseAccount(saved.puuid)}
                      disabled={selecting}
                      aria-current={viewing ? 'true' : undefined}
                      className={`flex min-h-14 w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors hover:bg-white/[0.05] ${viewing ? 'border-accent/40 bg-accent/5' : 'border-white/10'}`}
                    >
                      <Avatar key={saved.profileIconId ?? 'no-saved-icon'} iconId={saved.profileIconId} compact />
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-sm font-medium text-ink-bright">{saved.name}</span>
                        <span className="block text-xs leading-relaxed text-ink-dim">
                          {saved.region && <span className="uppercase">{saved.region} · </span>}
                          <SyncTime timestamp={saved.syncedAt} />
                        </span>
                      </span>
                      {live && <span className="text-xs text-accent">Live</span>}
                      {viewing
                        ? <Check size={16} className="shrink-0 text-accent" aria-hidden="true" />
                        : <ChevronRight size={16} className="shrink-0 text-ink-muted" aria-hidden="true" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {selectionError && <p className="mt-3 text-sm text-ruby" role="alert">{selectionError}</p>}
        </section>

        <section className="card min-w-0 p-4 sm:p-5" aria-labelledby="viewing-account-heading">
          <h2 id="viewing-account-heading" className="subheading flex items-center gap-2">
            <Shield size={17} className="text-accent" aria-hidden="true" /> Selected profile
          </h2>
          {account ? (
            <>
              <div className="my-4 flex min-w-0 items-center gap-3">
                <Avatar key={selectedIconId ?? 'no-selected-icon'} iconId={selectedIconId} />
                <div className="min-w-0">
                  <p className="break-words text-base font-semibold text-ink-bright">{account.name}</p>
                  <div className="mt-0.5 flex flex-wrap gap-x-2 gap-y-1 text-xs text-ink-dim">
                    <span className={isLive ? 'text-accent' : ''}>{isLive ? 'Live account' : 'Saved profile'}</span>
                    {!!selectedProfile?.summonerLevel && <span>Level {selectedProfile.summonerLevel}</span>}
                    {account.region && <span className="uppercase">{account.region}</span>}
                  </div>
                </div>
              </div>
              <p className="mb-5 flex items-center gap-2 text-xs text-ink-dim">
                <Clock3 size={14} aria-hidden="true" /> Snapshot <SyncTime timestamp={account.syncedAt} />
              </p>
              <div className="space-y-5">
                <div>
                  <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink-bright">
                    <Trophy size={15} className="text-gold" aria-hidden="true" /> Ranked
                  </h3>
                  <dl className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,8.5rem),1fr))]">
                    {QUEUES.map(({ id, label }) => {
                      const row = getRankedQueue(data?.ranked, id);
                      const tier = typeof row?.tier === 'string' ? TIER_NAMES[row.tier.toUpperCase()] : '';
                      const division = typeof row?.division === 'string' && /^[IV]+$/.test(row.division) ? row.division : '';
                      const lp = asCount(row?.leaguePoints);
                      const wins = asCount(row?.wins);
                      const losses = asCount(row?.losses);
                      return (
                        <div key={id} className="rounded-lg border border-white/10 bg-white/[0.025] p-3">
                          <dt className="text-xs text-ink-dim">{label}</dt>
                          <dd className="my-1 text-sm font-medium text-ink-bright">
                            {tier ? [tier, division].filter(Boolean).join(' ') : profilesLoading ? 'Loading…' : data?.ranked != null ? 'Unranked' : 'No saved rank'}
                          </dd>
                          {tier && (lp !== null || (wins !== null && losses !== null)) && (
                            <dd className="text-xs tabular-nums text-ink-dim">
                              {[lp !== null && `${lp} LP`, wins !== null && losses !== null && `${wins}W ${losses}L`].filter(Boolean).join(' · ')}
                            </dd>
                          )}
                        </div>
                      );
                    })}
                  </dl>
                </div>
                <div>
                  <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink-bright">
                    <Star size={15} className="text-gold" aria-hidden="true" /> Champion mastery
                  </h3>
                  {masteries.length > 0 ? (
                    <>
                      <p className="mb-2 text-xs tabular-nums text-ink-dim">{formatNumber(totalMastery)} total points</p>
                      <ul className="divide-y divide-white/10">
                        {masteries.slice(0, 3).map(entry => (
                          <li key={entry.championId} className="flex items-center gap-2 py-2 text-sm">
                            <img
                              src={getChampionIconUrl(entry.championId)}
                              onError={event => { event.currentTarget.style.visibility = 'hidden'; }}
                              alt="" loading="lazy" className="h-8 w-8 shrink-0 rounded-md bg-raised object-cover"
                            />
                            <span className="min-w-0 flex-1 break-words text-ink-bright">
                              {championCatalog.find(item => item.id === entry.championId)?.name ?? `Champion #${entry.championId}`}
                            </span>
                            <span className="shrink-0 text-xs tabular-nums text-ink-dim">
                              {entry.level !== null ? `M${entry.level} · ` : ''}{formatNumber(entry.points)} pts
                            </span>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : <p className="text-sm text-ink-dim">{profilesLoading ? 'Loading…' : data?.masteries != null ? 'No champion mastery recorded.' : 'No saved mastery.'}</p>}
                </div>
              </div>
            </>
          ) : (
            <p className="mt-3 text-sm text-ink-dim">{profilesLoading ? 'Loading profile…' : 'Your profile appears here after SuperLeague syncs an account.'}</p>
          )}
          {error && error !== liveError && <p className="mt-3 text-sm text-ruby" role="status">{error}</p>}
        </section>
      </div>
    </div>
  );
}
