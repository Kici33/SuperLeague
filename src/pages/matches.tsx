import { useMemo, useState } from 'react';
import { Activity, Swords } from 'lucide-react';
import TrackingSection from '@/components/TrackingSection';
import { useTracking } from '@/hooks/useTracking';
import { useChampionCatalog } from '@/lib/champion-catalog';
import { getChampionIconUrl } from '@/lib/lcu-api';
import { parseRecentMatches, type MatchResult, type RecentMatch } from '@/lib/match-activity';
import { formatDuration } from '@/lib/utils';

const RESULT_LABELS: Record<MatchResult, string> = {
  win: 'Victory',
  loss: 'Defeat',
  remake: 'Remake',
  unknown: 'Unavailable',
};

const RESULT_STYLES: Record<MatchResult, string> = {
  win: 'text-emerald',
  loss: 'text-ruby',
  remake: 'text-amber',
  unknown: 'text-ink-muted',
};

const MATCH_DATE = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

function ChampionPortrait({ championId }: { championId: number | null }) {
  const [failed, setFailed] = useState(false);

  return (
    <span className="relative grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded border border-white/10 bg-raised text-ink-muted sm:h-9 sm:w-9">
      <Swords size={16} aria-hidden="true" />
      {championId !== null && !failed && (
        <img
          alt=""
          src={getChampionIconUrl(championId)}
          loading="lazy"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      )}
    </span>
  );
}

function MatchStats({ match }: { match: RecentMatch }) {
  const stats = [match.kills, match.deaths, match.assists];
  if (stats.every(stat => stat === null)) return <>—<span className="sr-only">KDA unavailable</span></>;

  const values = stats.map(stat => stat ?? '—');
  const description = ['kills', 'deaths', 'assists']
    .map((label, index) => stats[index] === null ? `${label} unavailable` : `${stats[index]} ${label}`).join(', ');

  return (
    <span className="whitespace-nowrap tabular-nums">
      <span aria-hidden="true">{values.join(' / ')}</span>
      <span className="sr-only">{description}</span>
    </span>
  );
}

function MatchHistory({ matches }: { matches: RecentMatch[] }) {
  const catalog = useChampionCatalog();
  const [queueFilter, setQueueFilter] = useState('');
  const [resultFilter, setResultFilter] = useState('');
  const [championFilter, setChampionFilter] = useState('');
  const championNames = useMemo(() => new Map(catalog.map(champion => [champion.id, champion.name])), [catalog]);
  const queues = useMemo(() => [...new Set(matches.map(match => match.queue))].sort(), [matches]);
  const champions = useMemo(() => {
    const played = new Map<number, string>();
    for (const match of matches) {
      if (match.championId !== null) {
        const name = championNames.get(match.championId) ?? match.championName ?? `Champion #${match.championId}`;
        played.set(match.championId, name);
      }
    }
    return played;
  }, [championNames, matches]);

  const champion = champions.has(Number(championFilter)) ? championFilter : '';
  const queue = queues.includes(queueFilter) ? queueFilter : '';
  const filtered = matches.filter(match => (
    (!queue || match.queue === queue)
    && (!resultFilter || match.result === resultFilter)
    && (!champion || String(match.championId) === champion)
  ));
  const wins = filtered.filter(match => match.result === 'win').length;
  const losses = filtered.filter(match => match.result === 'loss').length;
  const decided = wins + losses;
  const reset = () => {
    setQueueFilter('');
    setResultFilter('');
    setChampionFilter('');
  };

  return (
    <>
      <dl className="grid grid-cols-3 gap-2 sm:gap-3">
        <div className="card px-3 py-3 sm:px-5 sm:py-4">
          <dt className="text-xs font-medium text-ink-dim sm:text-sm">Matches shown</dt>
          <dd className="mt-1 text-xl font-bold tabular-nums text-ink-bright sm:text-2xl">{filtered.length}</dd>
        </div>
        <div className="card px-3 py-3 sm:px-5 sm:py-4">
          <dt className="text-xs font-medium text-ink-dim sm:text-sm">Wins / Losses</dt>
          <dd className="mt-1 text-xl font-bold tabular-nums text-ink-bright sm:text-2xl">{wins} <span className="text-ink-muted">/</span> {losses}</dd>
        </div>
        <div className="card px-3 py-3 sm:px-5 sm:py-4">
          <dt className="text-xs font-medium text-ink-dim sm:text-sm">Win rate</dt>
          <dd className="mt-1 text-xl font-bold tabular-nums text-accent sm:text-2xl">{decided ? `${Math.round(wins * 100 / decided)}%` : '—'}</dd>
        </div>
      </dl>

      <section className="card overflow-hidden" aria-labelledby="matches-heading">
        <div className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="matches-heading" className="text-base font-semibold text-ink-bright">Recent matches</h2>
            <p className="text-sm text-ink-dim" role="status">{filtered.length} of {matches.length} shown</p>
          </div>
          <div className="grid grid-cols-1 items-end gap-3 min-[450px]:grid-cols-3">
            <div className="space-y-1">
              <label htmlFor="match-queue-filter" className="block text-xs font-medium text-ink-dim">Queue</label>
              <select id="match-queue-filter" className="input min-w-0" value={queue} onChange={event => setQueueFilter(event.currentTarget.value)}>
                <option value="">All queues</option>
                {queues.map(name => <option key={name}>{name}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="match-result-filter" className="block text-xs font-medium text-ink-dim">Result</label>
              <select id="match-result-filter" className="input min-w-0" value={resultFilter} onChange={event => setResultFilter(event.currentTarget.value)}>
                <option value="">All results</option>
                {Object.entries(RESULT_LABELS).map(([result, label]) => <option key={result} value={result}>{label}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="match-champion-filter" className="block text-xs font-medium text-ink-dim">Champion</label>
              <select id="match-champion-filter" className="input min-w-0" value={champion} onChange={event => setChampionFilter(event.currentTarget.value)}>
                <option value="">All champions</option>
                {[...champions.entries()].sort((first, second) => first[1].localeCompare(second[1])).map(([id, name]) => (
                  <option value={id} key={id}>{name}</option>
                ))}
              </select>
            </div>
          </div>
          {!!(queue || resultFilter || champion) && (
            <button type="button" className="btn-ghost" onClick={reset}>Clear filters</button>
          )}
        </div>

        {filtered.length === 0 ? (
          <p className="border-t border-white/10 p-8 text-center text-sm text-ink-dim">No matches meet these filters.</p>
        ) : (
          <div className="overflow-x-auto border-t border-white/10">
            <table className="w-full border-collapse text-left text-xs sm:text-sm">
              <caption className="sr-only">Recent games for the selected account</caption>
              <thead className="bg-white/[0.03] text-xs font-medium text-ink-dim">
                <tr>
                  <th scope="col" className="py-2.5 pl-4 pr-2 sm:pl-5">Champion</th>
                  <th scope="col" className="hidden px-2 py-2.5 sm:table-cell">Queue</th>
                  <th scope="col" className="px-2 py-2.5">Result</th>
                  <th scope="col" className="px-2 py-2.5"><abbr title="Kills / Deaths / Assists" className="no-underline">KDA</abbr></th>
                  <th scope="col" className="py-2.5 pl-2 pr-4 text-right sm:pr-5">Played</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.07]">
                {filtered.map(match => {
                  const name = (match.championId === null ? null : champions.get(match.championId))
                    ?? match.championName
                    ?? 'Unknown champion';
                  const played = match.startedAt === null ? null : new Date(match.startedAt);
                  return (
                    <tr key={match.id}>
                      <th scope="row" className="py-3 pl-4 pr-2 text-left font-semibold text-ink-bright sm:pl-5">
                        <div className="flex items-center gap-2 sm:gap-3">
                          <ChampionPortrait key={match.championId ?? 'unknown'} championId={match.championId} />
                          <div>
                            <span>{name}</span>
                            <span className="block text-xs font-normal text-ink-muted sm:hidden">{match.queue}</span>
                          </div>
                        </div>
                      </th>
                      <td className="hidden px-2 py-3 text-ink-dim sm:table-cell">{match.queue}</td>
                      <td className={`px-2 py-3 font-semibold ${RESULT_STYLES[match.result]}`}>{RESULT_LABELS[match.result]}</td>
                      <td className="px-2 py-3 text-ink"><MatchStats match={match} /></td>
                      <td className="py-3 pl-2 pr-4 text-right text-ink-dim sm:pr-5">
                        {played ? <time dateTime={played.toISOString()}>{MATCH_DATE.format(played)}</time> : <>—<span className="sr-only">Date unavailable</span></>}
                        {match.durationSeconds !== null && (
                          <span className="block text-xs tabular-nums text-ink-muted">
                            <span className="sr-only">Duration </span>{formatDuration(match.durationSeconds)}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

export default function Matches() {
  const { snapshot } = useTracking();
  const matches = useMemo(() => snapshot ? parseRecentMatches(snapshot.matches, snapshot.summoner) : [], [snapshot]);

  return (
    <TrackingSection resource="matches">
      {matches.length > 0 && snapshot ? (
        <MatchHistory key={snapshot.summoner.puuid} matches={matches} />
      ) : (
        <section className="card p-8 text-center" aria-labelledby="matches-empty-heading">
          <Activity size={24} className="mx-auto mb-3 text-accent" aria-hidden="true" />
          <h2 id="matches-empty-heading" className="text-base font-semibold text-ink-bright">No recent matches</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-ink-dim">New games appear here after League reports them and sync finishes.</p>
        </section>
      )}
    </TrackingSection>
  );
}
