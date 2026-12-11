import { useMemo, useState } from 'react';
import { Gem, Search, Sparkles, Trophy } from 'lucide-react';
import TrackingSection from '@/components/TrackingSection';
import { useTracking } from '@/hooks/useTracking';
import { useChampionCatalog } from '@/lib/champion-catalog';
import { getChampionIconUrl } from '@/lib/lcu-api';
import { trackingCount, trackingRecords } from '@/lib/tracking-records';

type EternalSet = {
  name: string;
  milestones: number | undefined;
  owned: number | undefined;
  illuminated: number | undefined;
};

function sumKnown(values: (number | undefined)[]): number | undefined {
  return values.length && values.every((value) => value !== undefined)
    ? values.reduce<number>((sum, value) => sum + (value ?? 0), 0)
    : undefined;
}

function getEternalSummaries(raw: unknown) {
  return trackingRecords(raw).flatMap((record) => {
    const id = trackingCount(record.championId ?? record.champion_id);
    if (!id) return [];
    const sets = trackingRecords(record.sets).map((set, index): EternalSet => ({
      name: typeof set.name === 'string' && set.name ? set.name : `Set ${index + 1}`,
      milestones: trackingCount(set.milestonesPassed),
      owned: trackingCount(set.stonesOwned),
      illuminated: trackingCount(set.stonesIlluminated),
    }));
    const milestones = trackingCount(record.milestonesPassed) ?? sumKnown(sets.map((set) => set.milestones));
    const owned = trackingCount(record.stonesOwned) ?? sumKnown(sets.map((set) => set.owned));
    const illuminated = trackingCount(record.stonesIlluminated) ?? sumKnown(sets.map((set) => set.illuminated));
    return (owned === 0 && !milestones && !illuminated)
      ? []
      : [{ id, sets, milestones, illuminated }];
  }).sort((a, b) => (b.milestones ?? 0) - (a.milestones ?? 0));
}

function EternalMetrics({ milestones, owned, illuminated }: Omit<EternalSet, 'name'>) {
  return (
    <dl className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
      {[
        ['Milestones', milestones],
        ['Owned', owned],
        ['Illuminated', illuminated],
      ].map(([label, count]) => (
        <div key={label} className="flex items-center gap-1.5">
          <dt className="text-ink-muted">{label}</dt>
          <dd className="font-semibold tabular-nums text-ink-bright">{count?.toLocaleString() ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function Eternals() {
  const { snapshot } = useTracking();
  const catalog = useChampionCatalog();
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(24);
  const names = useMemo(() => new Map(catalog.map(champion => [champion.id, champion.name])), [catalog]);
  const eternals = useMemo(() => getEternalSummaries(snapshot?.eternals), [snapshot?.eternals]);
  const query = search.trim().toLowerCase();
  const nameFor = (id: number) => names.get(id) ?? `Champion #${id}`;
  const filtered = eternals.filter(({ id, sets }) =>
    nameFor(id).toLowerCase().includes(query) || sets.some(set => set.name.toLowerCase().includes(query)),
  );

  return (
    <TrackingSection resource="eternals">
      {eternals.length > 0 && (
        <dl className="grid gap-3 sm:grid-cols-3">
          {[
            { label: 'Champions with Eternals', value: eternals.length, icon: Gem },
            { label: 'Milestones reached', value: sumKnown(eternals.map((entry) => entry.milestones)), icon: Trophy },
            { label: 'Illuminated Eternals', value: sumKnown(eternals.map((entry) => entry.illuminated)), icon: Sparkles },
          ].map(({ label, value, icon: Icon }) => (
            <div className="card flex min-w-0 items-center gap-3 p-4" key={label}>
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/[0.05] text-accent">
                <Icon size={17} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <dt className="text-sm text-ink-muted">{label}</dt>
                <dd className="mt-1 break-words text-xl font-bold tabular-nums text-ink-bright">{value?.toLocaleString() ?? '—'}</dd>
              </div>
            </div>
          ))}
        </dl>
      )}

      <section className="space-y-4" aria-labelledby="eternal-sets">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="subheading" id="eternal-sets">Eternal sets</h2>
          {eternals.length > 0 && (
            <label className="relative w-full max-w-xs">
              <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
              <span className="sr-only">Search Eternal sets</span>
              <input
                type="search"
                placeholder="Search champion or set…"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setLimit(24);
                }}
                className="input-search"
              />
            </label>
          )}
        </div>

        {filtered.length === 0 ? (
          <div className="card page-empty p-8 text-sm text-ink-dim">
            {eternals.length === 0 ? 'No Eternal progress recorded for this account.' : 'No Eternal sets match your search.'}
          </div>
        ) : (
          <ul className="grid items-start gap-4 lg:grid-cols-2 2xl:grid-cols-3">
            {filtered.slice(0, limit).map(({ id, sets, milestones, illuminated }) => (
              <li key={id} className="card min-w-0 p-4">
                <div className="mb-3 flex items-center gap-3">
                  <img src={getChampionIconUrl(id)} alt="" loading="lazy" decoding="async" className="h-10 w-10 shrink-0 rounded-lg bg-raised object-cover" />
                  <div className="min-w-0">
                    <h3 className="break-words font-semibold text-ink-bright">{nameFor(id)}</h3>
                    <p className="text-sm tabular-nums text-ink-muted">
                      {milestones === undefined ? 'Milestone count unavailable' : `${milestones.toLocaleString()} milestone${milestones === 1 ? '' : 's'}`}
                    </p>
                  </div>
                </div>
                {sets.length > 0 ? (
                  <ul className="space-y-2">
                    {sets.map(({ name, milestones, owned, illuminated }, index) => (
                      <li key={`${name}-${index}`} className="card-inset space-y-1">
                        <h4 className="text-sm font-semibold text-ink-bright">{name}</h4>
                        <EternalMetrics milestones={milestones} owned={owned} illuminated={illuminated} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-ink-muted">
                    {illuminated === undefined ? 'Set breakdown unavailable.' : `${illuminated.toLocaleString()} illuminated`}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
        {filtered.length > limit && (
          <button type="button" className="btn-ghost" onClick={() => setLimit(count => count + 24)}>
            Show more champions
          </button>
        )}
      </section>
    </TrackingSection>
  );
}
