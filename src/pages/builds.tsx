import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Search, Wrench } from 'lucide-react';
import { getAllChampions, getChampionIconUrl, getItemIconUrl, lcuRequest } from '@/lib/lcu-api';

type DataObject = Record<string, unknown>;
type Champion = { id: number; name: string; alias: string };
type Ability = { key: string; name: string; description: string; icon: string | null };
type ItemGroup = { label: string; items: { id: number; count: number | null }[] };
type ItemSet = { label: string; groups: ItemGroup[] };
type BuildData = { abilities: Ability[]; itemSets: ItemSet[]; hasUnsupportedItemSets: boolean };
type BuildResult = { championId: number; data: BuildData | null };

function object(value: unknown): DataObject | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as DataObject : null;
}

function positiveInteger(value: unknown): number | null {
  const parsed = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof parsed === 'number' && Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function label(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function abilityIcon(path: unknown): string | null {
  const match = label(path).match(/^\/lol-game-data\/assets\/(assets\/[a-z\d_./-]+\.(?:png|dds))$/i);
  if (!match || match[1].split('/').some(segment => segment === '..' || segment === '.')) return null;
  const asset = match[1].toLowerCase().replace(/\.dds$/, '.png');
  return `https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/${asset}`;
}

function readBuildData(value: unknown, championId: number): BuildData | null {
  const data = object(value);
  if (!data || positiveInteger(data.id) !== championId) return null;

  const abilities = (Array.isArray(data.spells) ? data.spells : []).flatMap((value: unknown) => {
    const spell = object(value);
    if (!spell) return [];
    const key = label(spell.spellKey).toUpperCase();
    const name = label(spell.name);
    if (!['Q', 'W', 'E', 'R'].includes(key) || !name) return [];
    // League's localized descriptions can contain display markup.
    const description = label(spell.description).replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '');
    return [{ key, name, description, icon: abilityIcon(spell.abilityIconPath) }];
  });

  const rawSets: unknown[] = Array.isArray(data.recommendedItemDefaults) ? data.recommendedItemDefaults : [];
  const itemSets = rawSets.flatMap((value, setIndex): ItemSet[] => {
    const set = object(value);
    if (!set || !Array.isArray(set.blocks)) return [];
    const groups = set.blocks.flatMap((value: unknown, groupIndex): ItemGroup[] => {
      const block = object(value);
      if (!block || !Array.isArray(block.items)) return [];
      const items = block.items.flatMap((value: unknown) => {
        const item = object(value);
        const id = positiveInteger(item?.id ?? item?.itemId);
        return id ? [{ id, count: positiveInteger(item?.count) }] : [];
      });
      return items.length ? [{ label: label(block.type) || `Item group ${groupIndex + 1}`, items }] : [];
    });
    return groups.length ? [{ label: label(set.title) || `Item set ${setIndex + 1}`, groups }] : [];
  });

  return {
    abilities,
    itemSets,
    hasUnsupportedItemSets: rawSets.length > itemSets.length
      || (data.recommendedItemDefaults != null && !Array.isArray(data.recommendedItemDefaults)),
  };
}

function readRoster(roster: unknown[]): Champion[] {
  return roster.flatMap((value): Champion[] => {
    const champion = object(value);
    const id = positiveInteger(champion?.id);
    const alias = label(champion?.alias);
    const name = label(champion?.name) || alias;
    if (!id || !name || champion?.isVisibleInClient === false) return [];
    return [{ id, name, alias }];
  }).sort((left, right) => left.name.localeCompare(right.name));
}

export default function Builds() {
  const [roster, setRoster] = useState<Champion[] | null>(null);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [result, setResult] = useState<BuildResult | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    void getAllChampions().then(data => {
      if (active) setRoster(readRoster(data));
    }).catch(() => { if (active) setRoster([]); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (selectedId === null) return;
    let active = true;
    const request = async () => {
      let data: BuildData | null = null;
      try {
        const response = await lcuRequest({
          method: 'GET',
          endpoint: `/lol-game-data/assets/v1/champions/${selectedId}.json`,
        });
        if (response.status >= 200 && response.status < 300) {
          data = readBuildData(JSON.parse(response.body), selectedId);
        }
      } catch {
        // The retry action handles a temporary client or payload failure.
      }
      if (active) setResult({ championId: selectedId, data });
    };
    void request();
    return () => { active = false; };
  }, [selectedId, retry]);

  const query = search.trim().toLocaleLowerCase();
  const activeChampion = roster?.find(champion => champion.id === selectedId);
  const options = useMemo(() => (roster ?? []).filter(({ id, name, alias }) =>
    id === selectedId || name.toLocaleLowerCase().includes(query) || alias.toLocaleLowerCase().includes(query),
  ), [roster, selectedId, query]);
  const current = result?.championId === selectedId ? result : null;
  const championData = current?.data;

  return (
    <div className="space-y-5">
      <section className="card p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1.5 text-sm text-ink-muted">
            Search champions
            <span className="relative">
              <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
              <input type="search" value={search} onChange={event => setSearch(event.target.value)} className="input-search" />
            </span>
          </label>
          <label className="grid gap-1.5 text-sm text-ink-muted">
            Champion
            <select
              value={selectedId ?? ''}
              disabled={options.length === 0}
              onChange={event => {
                setSelectedId(positiveInteger(event.target.value));
                setResult(null);
              }}
              className="select"
            >
              <option value="">{roster === null ? 'Loading the roster…' : options.length ? 'Select a champion' : 'No champions found'}</option>
              {options.map(champion => <option key={champion.id} value={champion.id}>{champion.name}</option>)}
            </select>
          </label>
        </div>
      </section>

      {!activeChampion ? (
        <div className="page-empty">
          <Wrench size={26} className="text-accent" aria-hidden="true" />
          <h2>{roster === null ? 'Loading champion roster' : roster.length ? 'Select a champion' : 'Champion roster unavailable'}</h2>
          {roster && <p>{roster.length ? 'Browse League’s item data and ability descriptions.' : 'Reconnect to League to load the champion roster.'}</p>}
        </div>
      ) : (
        <>
          <div className="card flex items-center gap-3 p-4">
            <img src={getChampionIconUrl(activeChampion.id)} alt="" className="h-10 w-10 rounded object-cover" />
            <h2 className="subheading">{activeChampion.name}</h2>
          </div>

          {!current ? (
            <p role="status" className="card p-4 text-sm text-ink-muted">Loading champion data…</p>
          ) : !championData ? (
            <div className="page-empty">
              <h2>Champion data unavailable</h2>
              <button type="button" className="btn-ghost" onClick={() => { setResult(null); setRetry(value => value + 1); }}>Try again</button>
            </div>
          ) : (
            <div className="space-y-4">
              <section className="card space-y-3 p-4">
                <h3 className="subheading flex items-center gap-2"><Wrench size={16} aria-hidden="true" className="text-accent" />Recommended item sets</h3>
                {championData.itemSets.map((set, index) => (
                  <div key={index} className="card-inset space-y-3">
                    <h4 className="font-semibold">{set.label}</h4>
                    <div className="page-grid">
                      {set.groups.map((group, groupIndex) => (
                        <div key={groupIndex}>
                          <h5 className="mb-1.5 text-sm capitalize text-ink-muted">{group.label}</h5>
                          <ul className="flex flex-wrap gap-2">
                            {group.items.map(({ id, count }, itemIndex) => (
                              <li key={itemIndex} className="relative rounded border border-line bg-surface">
                                <img src={getItemIconUrl(id)} alt={`Item ${id}`} className="h-9 w-9 rounded" />
                                {count !== null && count > 1 && <span className="absolute -bottom-1 -right-1 rounded bg-void px-1 text-[10px]">×{count}</span>}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
                {championData.hasUnsupportedItemSets ? (
                  <p className="text-sm text-ink-muted">The client returned item sets in an unsupported format.</p>
                ) : championData.itemSets.length === 0 && (
                  <p className="text-sm text-ink-muted">League’s client data has no recommended item sets for this champion.</p>
                )}
              </section>

              <section className="card space-y-3 p-4">
                <h3 className="subheading flex items-center gap-2"><BookOpen size={16} aria-hidden="true" className="text-accent" />Abilities</h3>
                <p className="text-sm text-ink-muted">Rune recommendations and level-up order are unavailable in the League client data.</p>
                {championData.abilities.length ? (
                  <div className="page-grid">
                    {championData.abilities.map(({ key, name, description, icon }) => (
                      <article key={key} className="card-inset min-w-0">
                        <div className="mb-2 flex items-center gap-2">
                          {icon && <img src={icon} alt="" className="h-8 w-8 rounded" onError={event => { event.currentTarget.hidden = true; }} />}
                          <kbd className="rounded border border-line bg-raised px-1.5 py-0.5 text-xs text-accent">{key}</kbd>
                          <h4 className="font-semibold text-ink-bright">{name}</h4>
                        </div>
                        {description && <p className="text-sm leading-relaxed text-ink-muted">{description}</p>}
                      </article>
                    ))}
                  </div>
                ) : <p className="text-sm text-ink-muted">The client provides no ability descriptions for this champion.</p>}
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}
