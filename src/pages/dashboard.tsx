import { Activity, ArrowRight, ChartNoAxesCombined, CloudDownload, Pin, RefreshCw, Shield, Swords, Target, Trophy, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLcu } from '@/hooks/useLcu';
import { useTracking, type TrackingSnapshot } from '@/hooks/useTracking';
import { useChampionCatalog } from '@/lib/champion-catalog';
import { getChampionIconUrl, getProfileIconUrl } from '@/lib/lcu-api';
import { parseRecentMatches, type RecentMatch } from '@/lib/match-activity';
import { trackingCount, trackingRecords } from '@/lib/tracking-records';
import './dashboard.css';

const PIN_KEY = 'pinnedChampions';
const RANKED_QUEUES = [
  { id: 'RANKED_SOLO_5x5', label: 'Ranked Solo/Duo' },
  { id: 'RANKED_FLEX_SR', label: 'Ranked Flex' },
];

type Pin = { championId: number; championName: string };
type Mastery = { championId: number; level?: number; points?: number };

function readPins(): Pin[] {
  try {
    const saved = JSON.parse(localStorage.getItem(PIN_KEY) ?? '[]');
    return trackingRecords(saved).flatMap(entry => {
      const id = trackingCount(entry.championId);
      return id && Number.isInteger(id) && typeof entry.championName === 'string'
        ? [{ championId: id, championName: entry.championName }]
        : [];
    }).filter((pin, index, list) => list.findIndex(item => item.championId === pin.championId) === index).slice(0, 5);
  } catch {
    return [];
  }
}

function readMastery(raw: unknown): Mastery[] {
  return trackingRecords(raw).flatMap(record => {
    const championId = trackingCount(record.championId);
    return championId ? [{
      championId,
      level: trackingCount(record.championLevel),
      points: trackingCount(record.championPoints),
    }] : [];
  }).sort((left, right) => (right.points ?? -1) - (left.points ?? -1));
}

function readRanks(raw: unknown) {
  if (!raw || typeof raw !== 'object') return [];
  return 'queues' in raw ? trackingRecords(raw.queues) : trackingRecords(raw);
}

function label(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
}

function RankCards({ ranked }: { ranked: unknown | null }) {
  const queues = readRanks(ranked);
  return RANKED_QUEUES.map((queue, index) => {
    const row = queues.find(entry => entry.queueType === queue.id);
    const tier = typeof row?.tier === 'string' && !['', 'NONE', 'UNRANKED'].includes(row.tier) ? row.tier : null;
    const division = [row?.division, row?.rank].find(value => typeof value === 'string' && /^(I|II|III|IV)$/.test(value));
    const lp = trackingCount(row?.leaguePoints);
    const Icon = index === 0 ? Shield : Swords;
    return (
      <article className="card overview-stat" key={queue.id}>
        <div className="overview-stat-label"><Icon size={15} aria-hidden="true" />{queue.label}</div>
        <strong>{tier ? `${label(tier)}${division ? ` ${division}` : ''}` : row ? 'Unranked' : '—'}</strong>
        <span>{tier && lp !== undefined ? `${lp} LP` : ranked === null ? 'Awaiting rank data' : ''}</span>
      </article>
    );
  });
}

function PanelHeading({ title, link, linkLabel }: { title: string; link: string; linkLabel: string }) {
  return (
    <header className="overview-panel-heading">
      <h2 className="subheading">{title}</h2>
      <a href={link}>{linkLabel} <ArrowRight size={14} aria-hidden="true" /></a>
    </header>
  );
}

function MatchPreview({ matches, names, hasHistory }: {
  matches: RecentMatch[];
  names: Map<number, string>;
  hasHistory: boolean;
}) {
  return (
    <section className="card overview-panel">
      <PanelHeading title="Recent matches" link="#matches" linkLabel="Match activity" />
      {matches.length ? (
        <ul className="overview-list">
          {matches.slice(0, 5).map(match => (
            <li className="overview-list-row" key={match.id}>
              {match.championId ? <img src={getChampionIconUrl(match.championId)} width={34} height={34} loading="lazy" decoding="async" alt="" />
                : <span className="overview-match-icon"><Swords size={16} aria-hidden="true" /></span>}
              <span className="overview-row-detail">
                <strong>{match.championId ? names.get(match.championId) ?? match.championName ?? `Champion #${match.championId}` : 'Champion unavailable'}</strong>
                <small>{match.queue}</small>
              </span>
              <span className={match.result === 'win' ? 'text-emerald' : match.result === 'loss' ? 'text-ruby' : 'text-ink-muted'}>
                {match.result === 'unknown' ? 'Result unavailable' : label(match.result)}
              </span>
            </li>
          ))}
        </ul>
      ) : <p className="overview-panel-empty">{hasHistory ? 'No recent matches.' : 'Match history will appear after a sync.'}</p>}
    </section>
  );
}

function PinnedChampions({ names, mastery }: { names: Map<number, string>; mastery: Mastery[] }) {
  const [pins, setPins] = useState(readPins);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const [saveError, setSaveError] = useState(false);
  const masteryById = new Map(mastery.map(entry => [entry.championId, entry]));
  const choices = [...names.entries()]
    .filter(([id, name]) => !pins.some(pin => pin.championId === id) && name.toLowerCase().includes(query.trim().toLowerCase()))
    .slice(0, 5);
  const displayed = pins.length ? pins : mastery.slice(0, 3).map(({ championId }) => ({
    championId, championName: names.get(championId) ?? `Champion #${championId}`,
  }));

  function save(next: Pin[]) {
    try {
      localStorage.setItem(PIN_KEY, JSON.stringify(next));
      setPins(next);
      setAdding(false);
      setQuery('');
      setSaveError(false);
    } catch {
      setSaveError(true);
    }
  }

  return (
    <section className="card overview-panel">
      <PanelHeading title={pins.length ? 'Pinned champions' : 'Top mastery'} link="#mastery" linkLabel="All mastery" />
      {displayed.length ? <ul className="overview-list">
        {displayed.map(({ championId, championName }) => {
          const entry = masteryById.get(championId);
          const name = names.get(championId) ?? championName;
          return (
            <li className="overview-list-row" key={championId}>
              <img src={getChampionIconUrl(championId)} width={34} height={34} loading="lazy" decoding="async" alt="" />
              <span className="overview-row-detail">
                <strong>{name}</strong>
                <small>{entry?.points?.toLocaleString() ?? '—'} points</small>
              </span>
              <span className="text-gold">{entry?.level !== undefined ? `M${entry.level}` : '—'}</span>
              {!!pins.length && <button className="icon-button" type="button" aria-label={`Unpin ${name}`} onClick={() => save(pins.filter(pin => pin.championId !== championId))}><X size={14} /></button>}
            </li>
          );
        })}
      </ul> : <p className="overview-panel-empty">Champion mastery will appear after a sync.</p>}
      {pins.length < 5 && names.size > 0 && (
        <div className="overview-pin">
          <button type="button" className="btn-ghost" onClick={() => setAdding(!adding)} aria-expanded={adding}>
            <Pin size={14} aria-hidden="true" /> {adding ? 'Close champion search' : 'Pin a champion'}
          </button>
          {adding && <div className="space-y-2">
            <label className="sr-only" htmlFor="champion-pin-search">Find a champion to pin</label>
            <input id="champion-pin-search" className="input" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a champion" autoFocus />
            {choices.length ? <ul>
              {choices.map(([id, name]) => <li key={id}><button type="button" onClick={() => save([...pins, { championId: id, championName: name }])}>{name}</button></li>)}
            </ul> : <p className="text-sm text-ink-muted">No matching champions.</p>}
          </div>}
        </div>
      )}
      {saveError && <p role="status" className="text-sm text-ruby">Could not save your pins.</p>}
    </section>
  );
}

function NearMilestones({ challenges }: { challenges: unknown }) {
  const nearest = trackingRecords(challenges).flatMap(record => {
    const name = record.name;
    const current = trackingCount(record.currentValue);
    const next = trackingCount(record.nextLevelValue) ?? trackingCount(record.nextThreshold);
    const previous = trackingCount(record.previousLevelValue) ?? 0;
    return typeof name === 'string' && current !== undefined && next !== undefined && current < next && next > previous
      ? [{ name, current, next, percent: Math.min(1, Math.max(0, (current - previous) / (next - previous))), id: String(record.id ?? record.challengeId ?? name) }]
      : [];
  }).sort((left, right) => right.percent - left.percent).slice(0, 4);

  return (
    <section className="card overview-panel">
      <PanelHeading title="Closest challenge milestones" link="#challenges" linkLabel="Browse tokens" />
      {nearest.length ? <ul className="overview-milestones">
        {nearest.map(challenge => (
          <li key={challenge.id}>
            <div><strong>{challenge.name}</strong><span>{challenge.current.toLocaleString()} / {challenge.next.toLocaleString()}</span></div>
            <progress value={challenge.current} max={challenge.next} aria-label={`${challenge.name}, progress to next tier`} />
          </li>
        ))}
      </ul> : <p className="overview-panel-empty">{challenges === null ? 'Challenge milestones will appear after a sync.' : 'No upcoming milestones in the saved challenges.'}</p>}
    </section>
  );
}

const measurementDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });

function MasteryTrend({ measurements = [] }: { measurements?: TrackingSnapshot['masteryTrend'] }) {
  const observations = measurements.slice(-30);
  const first = observations[0];
  const recent = observations[observations.length - 1];
  const change = first && recent ? recent.points - first.points : 0;
  const points = observations.map(observation => observation.points);
  const floor = Math.min(...points);
  const range = Math.max(...points) - floor;

  return (
    <section className="card overview-panel">
      <PanelHeading title="Mastery trend" link="#mastery" linkLabel="Mastery details" />
      {recent ? (
        <div className="overview-trend">
          <div className="overview-trend-summary">
            <strong>{recent.points.toLocaleString()} points</strong>
            <span>{recent.champions.toLocaleString()} champions observed</span>
          </div>
          {observations.length > 1 ? (
            <>
              <div className="overview-trend-bars" aria-hidden="true">
                {observations.map(entry => (
                  <i key={entry.observedAt} style={{ height: `${range ? 14 + (entry.points - floor) * 86 / range : 50}%` }} />
                ))}
              </div>
              <div className="overview-trend-dates">
                <span>{measurementDate.format(first.observedAt)}</span>
                <span>{measurementDate.format(recent.observedAt)}</span>
              </div>
              <p className="text-sm text-ink">
                {change > 0 ? '+' : ''}{change.toLocaleString()} points across {observations.length} daily observations.
              </p>
            </>
          ) : <p className="text-sm text-ink-muted">First observation saved. This chart fills in as SuperLeague syncs on more days.</p>}
        </div>
      ) : <p className="overview-panel-empty">Daily mastery totals will appear after a sync.</p>}
    </section>
  );
}

export default function Dashboard() {
  const { connected, loading: connecting, refresh: reconnect } = useLcu();
  const { account, snapshot, syncing, isLive, loading, error, refresh } = useTracking();
  const catalog = useChampionCatalog();
  const names = useMemo(() => new Map(catalog.map(champion => [champion.id, champion.name])), [catalog]);
  const matches = useMemo(() => snapshot ? parseRecentMatches(snapshot.matches, snapshot.summoner) : [], [snapshot]);
  const mastery = useMemo(() => readMastery(snapshot?.masteries), [snapshot?.masteries]);
  const withResult = matches.filter(match => match.result === 'win' || match.result === 'loss');
  const wins = withResult.filter(match => match.result === 'win').length;
  const winRate = withResult.length >= 1 ? `${Math.round(wins * 100 / withResult.length)}%` : '—';
  const hasSaved = account?.syncedAt != null;

  return (
    <div className="overview">
      <section className="overview-hero">
        <div className="overview-hero-content">
          <p className="overview-source" aria-live="polite">
            {isLive ? <Activity size={15} /> : <CloudDownload size={15} />}
            {isLive ? (syncing ? 'Syncing from League' : 'Live account') : hasSaved ? 'Saved account' : connected ? 'Waiting for account' : 'League client offline'}
          </p>
          <div className="overview-hero-identity">
            {account?.profileIconId != null && <img src={getProfileIconUrl(account.profileIconId)} width={50} height={50} alt="" />}
            <h2>{account?.name || 'Your League overview'}</h2>
          </div>
          <p className="overview-hero-note">
            {hasSaved ? `Last synced ${new Date(account.syncedAt!).toLocaleString()}`
              : loading || connecting || syncing ? 'Looking for account data…'
              : connected ? 'Sign in to League of Legends to start tracking.'
              : 'Open League of Legends to start tracking your progress.'}
          </p>
          <div className="overview-actions">
            {isLive ? (
              <button type="button" className="btn-primary" onClick={refresh} disabled={syncing}><RefreshCw size={15} aria-hidden="true" /> Sync now</button>
            ) : !connected ? (
              <button type="button" className="btn-primary" onClick={reconnect} disabled={connecting}><RefreshCw size={15} aria-hidden="true" /> Reconnect</button>
            ) : null}
            <a href="#accounts" className="btn-ghost">Accounts <ArrowRight size={15} aria-hidden="true" /></a>
          </div>
        </div>
      </section>
      {error && <p role="status" className="text-sm text-amber">Tracking could not refresh. {hasSaved ? 'The last saved data is still available.' : 'Try syncing again from Accounts.'}</p>}
      <div className="overview-stats">
        <RankCards ranked={snapshot?.ranked ?? null} />
        <article className="card overview-stat">
          <div className="overview-stat-label"><ChartNoAxesCombined size={15} aria-hidden="true" /> Recent win rate</div>
          <strong>{winRate}</strong>
          <span>{withResult.length > 0 ? `${wins} wins · ${withResult.length - wins} losses` : 'No confirmed results'}</span>
        </article>
        <article className="card overview-stat">
          <div className="overview-stat-label"><Trophy size={15} aria-hidden="true" /> Champions at M10+</div>
          <strong>{snapshot?.masteries != null ? mastery.filter(item => (item.level ?? -1) >= 10).length : '—'}</strong>
          <span>{snapshot?.masteries != null ? `${mastery.length} champions tracked` : 'Awaiting mastery data'}</span>
        </article>
      </div>
      <div className="overview-columns">
        <MatchPreview matches={matches} names={names} hasHistory={snapshot?.matches != null} />
        <PinnedChampions names={names} mastery={mastery} />
        <MasteryTrend measurements={snapshot?.masteryTrend} />
        <NearMilestones challenges={snapshot?.challenges ?? null} />
        <section className="card overview-panel">
          <h2 className="subheading">Progress tools</h2>
          <div className="overview-tools">
            <a href="#challenges"><Target size={19} aria-hidden="true" /><span><strong>Challenge tokens</strong><small>See which champions you’ve completed for a token.</small></span><ArrowRight size={16} aria-hidden="true" /></a>
            <a href="#champion"><Swords size={19} aria-hidden="true" /><span><strong>Champion breakdown</strong><small>Explore mastery and Eternals for one champion.</small></span><ArrowRight size={16} aria-hidden="true" /></a>
          </div>
        </section>
      </div>
    </div>
  );
}
