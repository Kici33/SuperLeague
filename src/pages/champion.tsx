import { useMemo, useState } from 'react';
import { ArrowUpRight, Search, Swords } from 'lucide-react';
import TrackingSection from '@/components/TrackingSection';
import { useTracking } from '@/hooks/useTracking';
import { normalizeChallenges } from '@/lib/challenge-progress';
import { useChampionCatalog } from '@/lib/champion-catalog';
import { getChampionIconUrl } from '@/lib/lcu-api';
import { parseRecentMatches } from '@/lib/match-activity';
import { trackingCount, trackingRecords } from '@/lib/tracking-records';

const DATE = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

function masteryRows(raw: unknown) {
  return trackingRecords(raw).flatMap(record => {
    const id = trackingCount(record.championId);
    if (!id || !Number.isSafeInteger(id)) return [];
    return [{
      id,
      level: trackingCount(record.championLevel),
      points: trackingCount(record.championPoints),
      earned: trackingCount(record.championPointsSinceLastLevel),
      remaining: typeof record.championPointsUntilNextLevel === 'number' && Number.isFinite(record.championPointsUntilNextLevel)
        ? Math.max(0, record.championPointsUntilNextLevel) : undefined,
      tokens: trackingCount(record.tokensEarned),
      lastPlayed: trackingCount(record.lastPlayTime),
    }];
  }).sort((first, second) => (second.points ?? 0) - (first.points ?? 0));
}

function formatNumber(count: number | undefined) {
  return count?.toLocaleString() ?? '—';
}

function EternalDetails({ raw, championId }: { raw: unknown; championId: number }) {
  const summary = trackingRecords(raw).find(row => row.championId === championId);
  const sets = trackingRecords(summary?.sets);
  const sections = sets.length ? sets : summary ? [summary] : [];

  return (
    <section className="card space-y-3 p-4 sm:p-5" aria-labelledby="champion-eternals">
      <div className="flex items-center justify-between gap-2">
        <h3 id="champion-eternals" className="subheading">Eternals</h3>
        <a href="#eternals" className="btn-ghost text-xs">Eternal sets <ArrowUpRight size={14} aria-hidden="true" /></a>
      </div>
      {sections.length === 0 ? (
        <p className="text-sm text-ink-muted">No Eternal progress saved for this champion.</p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
          {sections.map((set, index) => {
            const name = typeof set.name === 'string' && set.name ? set.name : sets.length ? `Set ${index + 1}` : 'All sets';
            return (
              <li key={`${name}-${index}`} className="card-inset space-y-2">
                <h4 className="text-sm font-semibold text-ink-bright">{name}</h4>
                <dl className="space-y-1.5 text-sm">
                  {([
                    ['Milestones', set.milestonesPassed],
                    ['Owned', set.stonesOwned],
                    ['Illuminated', set.stonesIlluminated],
                  ] as const).map(([label, count]) => (
                    <div className="flex items-center justify-between gap-2" key={label}>
                      <dt className="text-ink-muted">{label}</dt>
                      <dd className="font-semibold tabular-nums text-ink-bright">{formatNumber(trackingCount(count))}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function ChampionDetails({
  mastery, name, challenges, eternals, matches,
}: {
  mastery: ReturnType<typeof masteryRows>[number];
  name: string;
  challenges: ReturnType<typeof normalizeChallenges>;
  eternals: unknown;
  matches: ReturnType<typeof parseRecentMatches>;
}) {
  const tokens = challenges.filter(token => token.isChampionToken && token.completedIds?.includes(mastery.id));
  const played = mastery.lastPlayed ? new Date(mastery.lastPlayed) : null;
  const date = played && Number.isFinite(played.getTime()) ? DATE.format(played) : '—';
  const threshold = mastery.earned !== undefined && mastery.remaining !== undefined
    ? mastery.earned + mastery.remaining : 0;
  const progress = threshold > 0 && mastery.earned !== undefined ? Math.round(mastery.earned / threshold * 100) : null;
  const recent = matches.filter(match => match.championId === mastery.id);
  const results = recent.filter(match => match.result === 'win' || match.result === 'loss');
  const wins = results.filter(match => match.result === 'win').length;
  const summary = [
    { label: 'Mastery points', value: formatNumber(mastery.points) },
    { label: 'Mastery tokens', value: formatNumber(mastery.tokens) },
    { label: 'Last played', value: date },
  ];

  return (
    <div className="min-w-0 space-y-4">
      <section className="card space-y-4 p-4 sm:p-5" aria-labelledby="champion-detail">
        <div className="flex flex-wrap items-center gap-3">
          <img src={getChampionIconUrl(mastery.id)} alt="" className="h-14 w-14 rounded-lg border border-line bg-raised object-cover sm:h-16 sm:w-16" />
          <div className="min-w-0">
            <h2 id="champion-detail" className="text-xl font-semibold text-ink-bright">{name}</h2>
            <p className="mt-1 text-sm font-medium text-gold">{mastery.level !== undefined ? `Mastery ${mastery.level}` : 'Mastery level unavailable'}</p>
          </div>
        </div>
        <dl className="grid gap-2 min-[540px]:grid-cols-3">
          {summary.map(({ label, value }) => (
            <div className="card-inset" key={label}>
              <dt className="text-xs text-ink-muted">{label}</dt>
              <dd className="mt-1 text-sm font-semibold tabular-nums text-ink-bright sm:text-base">{value}</dd>
            </div>
          ))}
        </dl>
        {progress !== null && mastery.level !== undefined && (
          <div className="space-y-1.5">
            <label htmlFor="champion-level-progress" className="flex flex-wrap justify-between gap-2 text-sm text-ink-dim">
              <span>Points toward Mastery {mastery.level + 1}</span>
              <span className="tabular-nums text-ink-bright">{progress}%</span>
            </label>
            <progress id="champion-level-progress" value={progress} max={100} className="block h-2 w-full accent-accent" />
            <p className="text-xs tabular-nums text-ink-muted">{formatNumber(mastery.earned)} earned, {formatNumber(mastery.remaining)} points remaining</p>
          </div>
        )}
      </section>

      <section className="card space-y-3 p-4 sm:p-5" aria-labelledby="champion-tokens">
        <div className="flex items-center justify-between gap-2">
          <h3 id="champion-tokens" className="subheading">Credited tokens</h3>
          <a href="#challenges" className="btn-ghost text-xs">All tokens <ArrowUpRight size={14} aria-hidden="true" /></a>
        </div>
        {tokens.length === 0 ? (
          <p className="text-sm text-ink-muted">No token credits recorded for this champion.</p>
        ) : (
          <ul className="grid gap-2 lg:grid-cols-2">
            {tokens.map(token => <li key={token.id} className="card-inset text-sm text-ink-bright">{token.name}</li>)}
          </ul>
        )}
      </section>

      <EternalDetails raw={eternals} championId={mastery.id} />

      {recent.length > 0 && (
        <section className="card p-4 sm:p-5" aria-labelledby="champion-recent">
          <div className="flex items-center justify-between gap-2">
            <h3 id="champion-recent" className="subheading">Saved matches</h3>
            <a href="#matches" className="btn-ghost text-xs">Match Activity <ArrowUpRight size={14} aria-hidden="true" /></a>
          </div>
          <p className="mt-2 text-sm text-ink-dim">
            {recent.length} {recent.length === 1 ? 'match' : 'matches'}
            {results.length > 0 && ` · ${wins} ${wins === 1 ? 'win' : 'wins'} and ${results.length - wins} ${results.length - wins === 1 ? 'loss' : 'losses'}`}
          </p>
        </section>
      )}
    </div>
  );
}

export default function ChampionBreakdown() {
  const { snapshot } = useTracking();
  const catalog = useChampionCatalog();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const names = useMemo(() => new Map(catalog.map(champion => [champion.id, champion.name])), [catalog]);
  const masteries = useMemo(() => masteryRows(snapshot?.masteries), [snapshot?.masteries]);
  const challenges = useMemo(() => normalizeChallenges(snapshot?.challenges), [snapshot?.challenges]);
  const matches = useMemo(() => snapshot ? parseRecentMatches(snapshot.matches, snapshot.summoner) : [], [snapshot]);
  const selected = masteries.find(mastery => mastery.id === selectedId) ?? masteries[0];
  const query = search.trim().toLowerCase();
  const nameFor = (id: number) => names.get(id) ?? `Champion #${id}`;
  const filtered = masteries.filter(mastery => nameFor(mastery.id).toLowerCase().includes(query));

  return (
    <TrackingSection resource="masteries">
      {masteries.length === 0 ? (
        <div className="card page-empty p-8">
          <h2 className="subheading">No recorded mastery</h2>
          <p>League has no champion mastery to show for this account.</p>
        </div>
      ) : (
        <div className="grid items-start gap-4 sm:grid-cols-[minmax(155px,26%)_minmax(0,1fr)]">
          <section className="card min-w-0 p-3" aria-labelledby="champion-roster">
            <h2 id="champion-roster" className="subheading mb-3">Champion roster</h2>
            <label className="relative block">
              <span className="sr-only">Search champions</span>
              <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
              <input type="search" placeholder="Search…" value={search} onChange={event => setSearch(event.currentTarget.value)} className="input-search" />
            </label>
            <ul className="mt-2 max-h-[34dvh] space-y-1 overflow-y-auto p-0.5 sm:max-h-[60dvh]">
              {filtered.map(mastery => (
                <li key={mastery.id}>
                  <button
                    type="button"
                    aria-pressed={selected?.id === mastery.id}
                    onClick={() => setSelectedId(mastery.id)}
                    className={`flex min-h-9 w-full items-center gap-2 rounded border px-2 py-1.5 text-left text-xs font-medium text-ink-bright ${selected?.id === mastery.id ? 'border-accent/20 bg-accent/10' : 'border-transparent hover:bg-raised'}`}
                  >
                    <img src={getChampionIconUrl(mastery.id)} alt="" loading="lazy" decoding="async" className="h-6 w-6 shrink-0 rounded bg-raised object-cover" />
                    <span className="min-w-0 flex-1 truncate" title={nameFor(mastery.id)}>{nameFor(mastery.id)}</span>
                    {mastery.level !== undefined && <span className="shrink-0 rounded bg-raised px-1.5 py-0.5 text-ink-dim">M{mastery.level}</span>}
                  </button>
                </li>
              ))}
              {filtered.length === 0 && <li className="py-4 text-center text-xs text-ink-muted">No matching champions.</li>}
            </ul>
          </section>
          {selected ? (
            <ChampionDetails mastery={selected} name={nameFor(selected.id)} challenges={challenges} eternals={snapshot?.eternals} matches={matches} />
          ) : (
            <div className="card page-empty p-8"><Swords size={24} aria-hidden="true" /><p>Select a champion</p></div>
          )}
        </div>
      )}
    </TrackingSection>
  );
}
