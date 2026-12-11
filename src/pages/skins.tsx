import { useMemo, useState } from 'react';
import { Check, Palette, Search } from 'lucide-react';
import TrackingSection from '@/components/TrackingSection';
import { useTracking } from '@/hooks/useTracking';
import { trackingCount, trackingRecords } from '@/lib/tracking-records';

const PAGE_SIZE = 40;
const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'owned', label: 'Owned' },
  { value: 'unowned', label: 'Unowned' },
] as const;
type Filter = typeof FILTERS[number]['value'];

function skinImage(path: unknown): string | undefined {
  if (typeof path !== 'string') return undefined;
  const asset = path.toLowerCase().match(/^\/lol-game-data\/assets\/(assets\/[a-z\d_./-]+\.(?:jpeg|jpg|png|webp))$/)?.[1];
  if (!asset || asset.split('/').includes('..')) return undefined;
  return `https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/${asset}`;
}

function getSkins(raw: unknown) {
  return trackingRecords(raw).flatMap((record) => {
    const id = trackingCount(record.id ?? record.skinId);
    if (!id || record.isBase === true) return [];
    const ownership = record.ownership as { owned?: unknown } | undefined;
    const owned = ownership?.owned ?? record.isOwned;
    return [{
      id,
      name: typeof record.name === 'string' && record.name
        ? record.name
        : typeof record.skinName === 'string' && record.skinName ? record.skinName : `Skin #${id}`,
      owned: typeof owned === 'boolean' ? owned : undefined,
      image: skinImage(record.tilePath),
    }];
  });
}

function SkinTile({ skin }: { skin: ReturnType<typeof getSkins>[number] }) {
  const [imageFailed, setImageFailed] = useState(false);

  return (
    <li className="card min-w-0 overflow-hidden">
      <div className="relative grid aspect-square place-items-center overflow-hidden bg-raised">
        <Palette size={29} aria-hidden="true" className="text-ink-muted" />
        {skin.image && !imageFailed && (
          <img
            src={skin.image}
            alt=""
            className="absolute inset-0 h-full w-full object-cover"
            loading="lazy"
            decoding="async"
            onError={() => setImageFailed(true)}
          />
        )}
      </div>
      <div className="space-y-2 p-3">
        <h3 className="break-words text-sm font-semibold text-ink-bright">{skin.name}</h3>
        <span className={skin.owned ? 'badge-green' : 'badge-muted'}>
          {skin.owned && <Check size={12} aria-hidden="true" />}
          {skin.owned === undefined ? 'Ownership unknown' : skin.owned ? 'Owned' : 'Unowned'}
        </span>
      </div>
    </li>
  );
}

export default function Skins() {
  const { snapshot } = useTracking();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const skins = useMemo(() => getSkins(snapshot?.skins), [snapshot?.skins]);
  const owned = skins.filter(skin => skin.owned === true).length;
  const query = search.trim().toLowerCase();
  const filtered = skins.filter((skin) => {
    if (!skin.name.toLowerCase().includes(query)) return false;
    return filter === 'all' || skin.owned === (filter === 'owned');
  });

  return (
    <TrackingSection resource="skins">
      <section className="space-y-4" aria-labelledby="skin-inventory">
        <div className="card space-y-3 p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="subheading" id="skin-inventory">Skin inventory</h2>
            <p className="text-sm tabular-nums text-ink-muted">
              <span className="font-semibold text-ink-bright">{owned.toLocaleString()}</span> owned
              <span aria-hidden="true"> / </span>
              <span className="sr-only"> of </span>
              {skins.length.toLocaleString()} listed
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-0 grow sm:grow-0">
              <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
              <span className="sr-only">Search skin inventory</span>
              <input
                type="search"
                placeholder="Search skins…"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setLimit(PAGE_SIZE);
                }}
                className="input-search max-w-full"
              />
            </label>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Filter skin ownership">
              {FILTERS.map(({ value, label }) => (
                <button
                  type="button"
                  key={value}
                  onClick={() => {
                    setFilter(value);
                    setLimit(PAGE_SIZE);
                  }}
                  aria-pressed={filter === value}
                  className={filter === value ? 'btn-primary' : 'btn-ghost'}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
        {filtered.length === 0 ? (
          <p className="card page-empty p-8 text-sm text-ink-dim" role="status">
            {skins.length === 0 ? 'No skins recorded for this account.' : 'No skins match these filters.'}
          </p>
        ) : (
          <>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,9.5rem),1fr))] gap-3">
              {filtered.slice(0, limit).map(skin => <SkinTile key={`${skin.id}-${skin.image ?? ''}`} skin={skin} />)}
            </ul>
            {filtered.length > limit && (
              <button type="button" className="btn-ghost" onClick={() => setLimit(count => count + PAGE_SIZE)}>
                Show more skins
              </button>
            )}
          </>
        )}
      </section>
    </TrackingSection>
  );
}
