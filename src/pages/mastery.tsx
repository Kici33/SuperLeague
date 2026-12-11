import { useMemo, useState } from 'react';
import { Search, Star, Target, TrendingUp } from 'lucide-react';
import TrackingSection from '@/components/TrackingSection';
import { useTracking } from '@/hooks/useTracking';
import { useChampionCatalog } from '@/lib/champion-catalog';
import { getChampionIconUrl } from '@/lib/lcu-api';
import { trackingCount, trackingRecords } from '@/lib/tracking-records';

const MASTERY_CHALLENGES = ['catch', 'master yourself', 'wise master', 'one-trick', 'master the enemy', 'jack of all', 'protean'];

function getMasteries(raw: unknown) {
  return trackingRecords(raw).flatMap((record) => {
    const id = trackingCount(record.championId);
    if (!id) return [];
    return [{
      id,
      recordedName: typeof record.championName === 'string' ? record.championName : undefined,
      level: trackingCount(record.championLevel),
      points: trackingCount(record.championPoints),
      sinceLevel: trackingCount(record.championPointsSinceLastLevel),
      untilLevel: trackingCount(record.championPointsUntilNextLevel),
    }];
  }).sort((a, b) => (b.points ?? 0) - (a.points ?? 0));
}

export default function Mastery() {
  const { snapshot } = useTracking();
  const champions = useChampionCatalog();
  const [view, setView] = useState<'top' | 'all'>('top');
  const [search, setSearch] = useState('');
  const championNames = useMemo(() => new Map(champions.map(champion => [champion.id, champion.name])), [champions]);
  const masteries = useMemo(() => getMasteries(snapshot?.masteries), [snapshot?.masteries]);
  const masteryChallenges = useMemo(() => trackingRecords(snapshot?.challenges).filter((record) =>
    typeof record.name === 'string' && MASTERY_CHALLENGES.some(keyword => String(record.name).toLowerCase().includes(keyword)),
  ).slice(0, 6), [snapshot?.challenges]);

  const pointEntries = masteries.flatMap(({ points }) => points === undefined ? [] : [points]);
  const totalPoints = pointEntries.length === masteries.length
    ? pointEntries.reduce((sum, points) => sum + points, 0).toLocaleString()
    : '—';
  const nameFor = ({ id, recordedName }: (typeof masteries)[number]) =>
    championNames.get(id) ?? recordedName ?? `Champion #${id}`;
  const query = search.trim().toLowerCase();
  const results = view === 'top'
    ? masteries.slice(0, 15)
    : masteries.filter(mastery => nameFor(mastery).toLowerCase().includes(query) || String(mastery.id).includes(query));

  return (
    <TrackingSection resource="masteries">
      {masteries.length > 0 && (
        <dl className="grid gap-3 sm:grid-cols-3">
          {[
            { label: 'Total mastery points', value: totalPoints, icon: Star },
            { label: 'Champions at mastery 7+', value: masteries.filter(({ level }) => (level ?? 0) >= 7).length, icon: Target },
            { label: 'Champions at mastery 10+', value: masteries.filter(({ level }) => (level ?? 0) >= 10).length, icon: TrendingUp },
          ].map(({ label, value, icon: Icon }) => (
            <div className="card flex min-w-0 items-center gap-3 p-4" key={label}>
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/[0.05] text-accent">
                <Icon size={17} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <dt className="text-sm text-ink-muted">{label}</dt>
                <dd className="mt-1 break-words text-xl font-bold tabular-nums text-ink-bright">{value}</dd>
              </div>
            </div>
          ))}
        </dl>
      )}

      {masteryChallenges.length > 0 && view === 'top' && (
        <section className="card p-4 sm:p-5" aria-labelledby="mastery-challenges">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="subheading" id="mastery-challenges">Mastery challenges</h2>
            <a href="#challenges" className="text-sm font-semibold text-accent hover:underline">View all challenges</a>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {masteryChallenges.map((challenge) => {
              const label = String(challenge.name);
              const current = trackingCount(challenge.currentValue);
              const next = trackingCount(challenge.nextLevelValue ?? challenge.nextThreshold);
              const previous = trackingCount(challenge.previousLevelValue) ?? 0;
              const progress = current !== undefined && next !== undefined && next > previous
                ? Math.max(0, Math.min(1, (current - previous) / (next - previous)))
                : undefined;
              return (
                <li className="card-inset min-w-0 space-y-2" key={String(challenge.id ?? challenge.challengeId ?? label)}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <span className="font-medium text-ink-bright">{label}</span>
                    <span className="text-sm tabular-nums text-ink-muted">
                      {current?.toLocaleString() ?? '—'}{next !== undefined && next > previous ? ` / ${next.toLocaleString()}` : ''}
                    </span>
                  </div>
                  {progress !== undefined && (
                    <div className="progress-track" role="progressbar" aria-label={label} aria-valuenow={Math.round(progress * 100)}>
                      <div className="progress-fill" style={{ width: `${progress * 100}%` }} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="card overflow-hidden" aria-labelledby="champion-masteries">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] p-4 sm:px-5">
          <h2 className="subheading" id="champion-masteries">Champion mastery</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Champion list" className="flex flex-wrap gap-1">
              <button type="button" onClick={() => setView('top')} className={view === 'top' ? 'btn-primary' : 'btn-ghost'} aria-pressed={view === 'top'}>Top 15</button>
              <button type="button" onClick={() => setView('all')} className={view === 'all' ? 'btn-primary' : 'btn-ghost'} aria-pressed={view === 'all'}>All champions</button>
            </div>
            {view === 'all' && (
              <label className="relative min-w-0">
                <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
                <span className="sr-only">Search champion mastery</span>
                <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} className="input-search max-w-full" placeholder="Search champions…" />
              </label>
            )}
          </div>
        </div>
        {results.length === 0 ? (
          <p className="px-5 py-9 text-center text-sm text-ink-dim">
            {masteries.length === 0 ? 'No champion mastery recorded for this account.' : 'No champions match your search.'}
          </p>
        ) : (
          <ul className="divide-y divide-white/[0.06]">
            {results.map((mastery) => {
              const { id, level, points, sinceLevel, untilLevel } = mastery;
              const name = nameFor(mastery);
              const progress = sinceLevel !== undefined && untilLevel !== undefined && untilLevel > 0
                ? Math.round((sinceLevel / (sinceLevel + untilLevel)) * 100)
                : undefined;
              return (
                <li key={id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                  <img src={getChampionIconUrl(id)} alt="" loading="lazy" decoding="async" className="h-9 w-9 shrink-0 rounded-lg bg-raised object-cover" />
                  <div className="min-w-0 flex-1">
                    <span className="break-words text-sm font-medium text-ink-bright">{name}</span>
                    {progress !== undefined && (
                      <div
                        role="progressbar"
                        aria-label={`Points toward the next mastery level for ${name}`}
                        aria-valuenow={progress}
                        className="progress-track mt-1.5 max-w-sm"
                      >
                        <div className="progress-fill" style={{ width: `${progress}%` }} />
                      </div>
                    )}
                  </div>
                  {level !== undefined && <span className={level >= 7 ? 'badge-gold' : 'badge-muted'} aria-label={`Mastery level ${level}`}>M{level}</span>}
                  <span className="min-w-[4rem] shrink-0 text-right text-sm tabular-nums text-ink-dim">{points?.toLocaleString() ?? '—'}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </TrackingSection>
  );
}
