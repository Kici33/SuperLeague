import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Circle, Search, Swords, Trophy, X } from 'lucide-react';
import { useTracking } from '@/hooks/useTracking';
import { useChampionCatalog } from '@/lib/champion-catalog';
import { getChampionIconUrl } from '@/lib/lcu-api';
import { getTokenChampionProgress, normalizeChallenges, type TokenChallenge } from '@/lib/challenge-progress';
import { TIER_COLORS } from '@/lib/types';

const GAMEMODES = [
  { id: 'SR', label: "Summoner's Rift", queues: [400, 420, 430, 440, 700, 490], names: ['SUMMONERSRIFT', 'CLASSIC', 'RANKED', 'NORMAL', 'SWIFTPLAY'] },
  { id: 'ARAM', label: 'ARAM', queues: [450, 100, 2400], names: ['ARAM', 'KIWI'] },
  { id: 'COOP', label: 'Co-op vs. AI', queues: [830, 840, 850], names: ['COOP', 'BOT'] },
  { id: 'ARENA', label: 'Arena', queues: [1700, 1710], names: ['ARENA', 'CHERRY'] },
] as const;

const SORT_OPTIONS = [
  ['closest', 'Closest to next tier'],
  ['rank', 'Highest tier'],
  ['recent', 'Most recently upgraded'],
  ['leaderboard', 'Leaderboard position'],
  ['name', 'Name A–Z'],
] as const;

type SortMode = typeof SORT_OPTIONS[number][0];
type ChampionFilter = 'all' | 'credited' | 'remaining';
type FilterOption = { id: string; label: string };
const TIER_ORDER = Object.keys(TIER_COLORS);
const NUMBER = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const PAGE_SIZE = 48;

function titleCase(value: string) {
  return value.toLowerCase().replace(/(^|\s|_)([a-z])/g, (_, space: string, letter: string) => (
    (space ? ' ' : '') + letter.toUpperCase()
  ));
}

function formatValue(value: number | null) {
  return value === null ? '—' : NUMBER.format(value);
}

function inGameMode(token: TokenChallenge, mode: typeof GAMEMODES[number]) {
  return mode.queues.some((queue: number) => token.queueIds.includes(queue))
    || token.gameModes.some(value => mode.names.some(name => value.toUpperCase().replace(/[^A-Z]/g, '').includes(name)));
}

function MultiFilter({ label, options, selected, change }: {
  label: string;
  options: readonly FilterOption[];
  selected: readonly string[];
  change: (ids: string[]) => void;
}) {
  const disclosure = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !disclosure.current?.contains(event.target) && disclosure.current?.open) {
        disclosure.current.open = false;
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, []);

  return (
    <details ref={disclosure} className="relative" onKeyDown={(event) => {
      if (event.key === 'Escape' && disclosure.current?.open) {
        disclosure.current.open = false;
        disclosure.current.querySelector('summary')?.focus();
      }
    }}>
      <summary className="btn-ghost min-h-9 list-none cursor-pointer text-sm [&::-webkit-details-marker]:hidden">
        {label}{selected.length ? ` (${selected.length})` : ''}<ChevronDown size={14} aria-hidden="true" />
      </summary>
      <div className="absolute left-0 top-full z-10 mt-2 max-h-60 w-44 overflow-y-auto rounded-lg border border-white/10 bg-raised p-2 shadow-float">
        {options.map(option => (
          <label key={option.id} className="flex min-h-8 cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-white/5">
            <input
              type="checkbox"
              checked={selected.includes(option.id)}
              onChange={() => change(selected.includes(option.id)
                ? selected.filter(value => value !== option.id)
                : [...selected, option.id])}
            />
            {option.label}
          </label>
        ))}
        {selected.length > 0 && (
          <button type="button" className="btn-ghost mt-1 min-h-8 w-full text-sm" onClick={() => change([])}>Clear</button>
        )}
      </div>
    </details>
  );
}

function TokenIcon({ token, size = 40 }: { token: TokenChallenge; size?: number }) {
  const [unavailable, setUnavailable] = useState(false);
  const tier = token.level === 'NONE' ? 'iron' : token.level.toLowerCase();
  return (
    <span className="grid flex-none place-items-center rounded-lg border border-white/10 bg-black/20 text-ink-dim" style={{ width: size, height: size }}>
      {unavailable ? <Trophy size={size / 2} aria-hidden="true" /> : (
        <img
          alt=""
          src={`https://raw.communitydragon.org/latest/game/assets/challenges/config/${token.id}/tokens/${tier}.png`}
          loading="lazy"
          width={Math.round(size * .76)}
          height={Math.round(size * .76)}
          onError={() => setUnavailable(true)}
        />
      )}
    </span>
  );
}

function TierLabel({ level }: { level: TokenChallenge['level'] }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-ink-dim">
      <span className="size-2 rounded-full" aria-hidden="true" style={{ backgroundColor: TIER_COLORS[level] }} />
      {level === 'NONE' ? 'Unranked' : titleCase(level)}
    </span>
  );
}

function TokenProgress({ token }: { token: TokenChallenge }) {
  const fraction = token.value !== null && token.next !== null && token.next > 0
    ? Math.max(0, Math.min(1, token.value / token.next))
    : null;
  return (
    <span className="flex items-center gap-3">
      {fraction !== null && (
        <span
          role="progressbar"
          aria-label="Progress to next tier"
          aria-valuenow={Math.round(fraction * 100)}
          aria-valuetext={`${formatValue(token.value)} of ${formatValue(token.next)}`}
          className="h-1.5 min-w-8 flex-1 overflow-hidden rounded-full bg-white/10"
        >
          <span className="block h-full rounded-full bg-gold-light" style={{ width: `${fraction * 100}%` }} />
        </span>
      )}
      <span className="text-sm font-medium tabular-nums text-ink-bright">
        {formatValue(token.value)}{token.next !== null && ` / ${formatValue(token.next)}`}
      </span>
    </span>
  );
}

function TokenDetails({ token, close }: { token: TokenChallenge; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ChampionFilter>('all');
  const catalog = useChampionCatalog();
  const names = useMemo(() => new Map(catalog.map(champion => [champion.id, champion.name])), [catalog]);
  const progress = useMemo(
    () => getTokenChampionProgress(token, catalog.map(champion => champion.id)),
    [token, catalog],
  );
  const champions = useMemo(() => {
    if (!progress) return [];
    const credited = filter === 'remaining' ? [] : progress.completed.map(id => ({ id, credited: true }));
    const remaining = filter === 'credited' ? [] : (progress.remaining ?? []).map(id => ({ id, credited: false }));
    const term = search.trim().toLowerCase();
    return [...credited, ...remaining]
      .map(row => ({ ...row, name: names.get(row.id) ?? `Champion #${row.id}` }))
      .filter(champion => champion.name.toLowerCase().includes(term))
      .sort((a, b) => Number(b.credited) - Number(a.credited) || a.name.localeCompare(b.name));
  }, [filter, names, progress, search]);

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="m-auto max-h-[calc(100vh-3rem)] w-[calc(100%-2rem)] max-w-3xl overflow-auto rounded-xl border border-white/10 bg-surface p-0 text-ink shadow-float backdrop:bg-black/65"
      aria-labelledby="token-details-title"
      onClose={close}
      onClick={event => {
        if (event.target !== event.currentTarget) return;
        const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
        if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
          event.currentTarget.close();
        }
      }}
    >
      <div className="space-y-5 p-4 sm:p-6">
        <div className="flex items-start gap-3">
          <TokenIcon token={token} size={52} />
          <div className="min-w-0 flex-1">
            <h2 id="token-details-title" className="text-xl font-semibold text-ink-bright">{token.name}</h2>
            {token.description && <p className="mt-1 text-sm text-ink-dim">{token.description}</p>}
          </div>
          <button type="button" className="btn-ghost size-9 p-0" aria-label="Close token details" onClick={() => dialog.current?.close()}>
            <X size={18} />
          </button>
        </div>

        <div className="rounded-lg border border-white/10 bg-dark p-4">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-ink-bright">Token progress</h3>
            <TierLabel level={token.level} />
          </div>
          <TokenProgress token={token} />
          {token.nextLevel && token.next !== null && (
            <p className="mt-2 text-sm text-ink-dim">Next tier · {titleCase(token.nextLevel)}</p>
          )}
        </div>

        {token.isChampionToken && (
          <section aria-labelledby="champion-progress-title" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="champion-progress-title" className="text-base font-semibold text-ink-bright">Champion progress</h3>
              {progress && (
                <p className="text-sm text-ink-dim">
                  {progress.completed.length} credited
                  {progress.remaining !== null && ` · ${progress.remaining.length} remaining`}
                </p>
              )}
            </div>
            {!progress ? (
              <p className="rounded-lg border border-white/10 bg-dark p-4 text-sm text-ink-dim">
                Champion credits are unavailable in this League snapshot.
              </p>
            ) : (
              <>
                {progress.remaining === null && (
                  <p className="text-sm text-ink-dim">Remaining champions are unavailable in this League snapshot.</p>
                )}
                <div className="flex flex-wrap gap-2">
                  <label className="relative min-w-44 flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-dim" size={16} aria-hidden="true" />
                    <input className="input-search" type="search" value={search} placeholder="Find champions" aria-label="Find champions" onChange={event => setSearch(event.target.value)} />
                  </label>
                  {progress.remaining !== null && (
                    <select className="input w-auto" aria-label="Champion credit status" value={filter} onChange={event => setFilter(event.target.value as ChampionFilter)}>
                      <option value="all">All champions</option>
                      <option value="credited">Credited</option>
                      <option value="remaining">Remaining</option>
                    </select>
                  )}
                </div>
                {champions.length === 0 ? (
                  <p className="py-4 text-sm text-ink-dim" role="status">{search.trim() ? 'No champions match your search.' : 'No champions in this view.'}</p>
                ) : (
                  <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-2">
                    {champions.map(champion => (
                      <li key={champion.id} className="flex items-center gap-2 rounded-lg border border-white/10 bg-dark p-2">
                        <img
                          src={getChampionIconUrl(champion.id)}
                          alt=""
                          loading="lazy"
                          width={36}
                          height={36}
                          className="size-9 flex-none rounded bg-raised"
                          onError={event => { event.currentTarget.style.visibility = 'hidden'; }}
                        />
                        <span className="min-w-0">
                          <span className="block break-words text-sm font-medium text-ink-bright">{champion.name}</span>
                          <span className="mt-0.5 flex items-center gap-1 text-xs text-ink-dim">
                            {champion.credited ? <Check size={12} className="text-emerald" aria-hidden="true" /> : <Circle size={10} aria-hidden="true" />}
                            {champion.credited ? 'Credited' : 'Remaining'}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </section>
        )}
      </div>
    </dialog>
  );
}

export default function Challenges() {
  const { snapshot, account, loading, syncing, error } = useTracking();
  const [onlyChampionTokens, setOnlyChampionTokens] = useState(false);
  const [hideCapstones, setHideCapstones] = useState(false);
  const [hideMaxed, setHideMaxed] = useState(false);
  const [sort, setSort] = useState<SortMode>('closest');
  const [search, setSearch] = useState('');
  const [categories, setCategories] = useState<string[]>([]);
  const [gameModes, setGameModes] = useState<string[]>([]);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const tokens = useMemo(() => normalizeChallenges(snapshot?.challenges), [snapshot?.challenges]);
  const categoryOptions = useMemo(() => Array.from(new Set(tokens.map(token => token.category).filter(Boolean)))
    .sort().map(id => ({ id, label: id === 'RETIRED' ? 'Retired seasonal' : titleCase(id) })), [tokens]);
  const tiers = useMemo(() => {
    const totals = new Map<string, number>();
    for (const token of tokens) totals.set(token.level, (totals.get(token.level) ?? 0) + 1);
    return totals;
  }, [tokens]);
  const championCount = useMemo(() => tokens.filter(token => token.isChampionToken).length, [tokens]);
  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    const activeModes = GAMEMODES.filter(mode => gameModes.includes(mode.id));
    const matching = tokens.filter(token => (
      (!onlyChampionTokens || token.isChampionToken)
      && (!term || `${token.name} ${token.description} ${token.id}`.toLowerCase().includes(term))
      && (!hideCapstones || !token.isCapstone)
      && (!hideMaxed || (token.next !== null && TIER_ORDER.indexOf(token.level) < TIER_ORDER.indexOf('MASTER')))
      && (!categories.length || categories.includes(token.category))
      && (!activeModes.length || activeModes.some(mode => inGameMode(token, mode)))
    ));

    return matching.sort((a, b) => {
      const byName = a.name.localeCompare(b.name);
      switch (sort) {
        case 'closest': return (b.progress ?? -1) - (a.progress ?? -1) || byName;
        case 'rank': return TIER_ORDER.indexOf(b.level) - TIER_ORDER.indexOf(a.level) || byName;
        case 'recent': return b.achievedAt - a.achievedAt || byName;
        case 'leaderboard':
          return ((a.position && a.position > 0 ? a.position : Infinity) - (b.position && b.position > 0 ? b.position : Infinity))
            || (a.percentile ?? Infinity) - (b.percentile ?? Infinity)
            || byName;
        case 'name': return byName;
      }
    });
  }, [tokens, categories, gameModes, hideCapstones, hideMaxed, onlyChampionTokens, search, sort]);
  const selected = tokens.find(token => token.id === selectedId);
  const updatedAt = snapshot?.syncedAt.challenges;
  const syncedDate = typeof updatedAt === 'number' && Number.isFinite(updatedAt) && updatedAt > 0 ? new Date(updatedAt) : null;

  return (
    <div className="space-y-5">
      <section className="card-flat space-y-4 p-4 sm:p-5" aria-label="Challenge totals">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-10 flex-none place-items-center rounded-lg border border-gold/20 bg-gold/10 text-gold-light"><Trophy size={19} aria-hidden="true" /></span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-ink-bright">Challenge tokens</h2>
              <p className="break-words text-sm text-ink-dim">{account?.name ?? 'League of Legends'}</p>
            </div>
          </div>
          {syncedDate && (
            <p className="text-sm text-ink-dim">Last synced <time dateTime={syncedDate.toISOString()}>{syncedDate.toLocaleString()}</time></p>
          )}
        </div>
        {tiers.size > 0 && (
          <ul className="flex flex-wrap gap-2" aria-label="Tokens by tier">
            {TIER_ORDER.filter(level => tiers.has(level)).map(level => (
              <li key={level} className="flex items-center gap-2 rounded-full border border-white/10 bg-black/10 px-2.5 py-1">
                <TierLabel level={level as TokenChallenge['level']} />
                <span className="text-xs tabular-nums text-ink-bright">{tiers.get(level)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="space-y-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Token views">
          <button type="button" className={!onlyChampionTokens ? 'btn-primary' : 'btn-ghost'} aria-pressed={!onlyChampionTokens} onClick={() => { setOnlyChampionTokens(false); setLimit(PAGE_SIZE); }}>
            All tokens <span className="opacity-80">{tokens.length}</span>
          </button>
          <button type="button" className={onlyChampionTokens ? 'btn-primary' : 'btn-ghost'} aria-pressed={onlyChampionTokens} onClick={() => { setOnlyChampionTokens(true); setLimit(PAGE_SIZE); }}>
            <Swords size={16} aria-hidden="true" /> Champion tokens <span className="opacity-80">{championCount}</span>
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="relative min-w-44 flex-1">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-dim" aria-hidden="true" />
            <input
              className="input-search"
              type="search"
              placeholder="Search tokens"
              aria-label="Search tokens"
              value={search}
              onChange={event => { setSearch(event.target.value); setLimit(PAGE_SIZE); }}
            />
          </label>
          <MultiFilter label="Category" options={categoryOptions} selected={categories} change={setCategories} />
          <MultiFilter label="Game mode" options={GAMEMODES} selected={gameModes} change={setGameModes} />
          <select className="input max-w-full sm:w-auto" aria-label="Sort tokens" value={sort} onChange={event => setSort(event.target.value as SortMode)}>
            {SORT_OPTIONS.map(([value, name]) => <option value={value} key={value}>{name}</option>)}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-dim">
          <label className="inline-flex min-h-8 items-center gap-2">
            <input type="checkbox" checked={hideCapstones} onChange={event => setHideCapstones(event.target.checked)} />
            Hide capstones
          </label>
          <label className="inline-flex min-h-8 items-center gap-2">
            <input type="checkbox" checked={hideMaxed} onChange={event => setHideMaxed(event.target.checked)} />
            Hide Master+ and maxed
          </label>
          <span className="sm:ml-auto" role="status">
            {syncing ? 'Syncing tokens…' : `Showing ${Math.min(limit, filtered.length)} of ${filtered.length}`}
          </span>
        </div>
      </div>

      {loading || (syncing && !tokens.length) ? (
        <p className="card-flat p-6 text-sm text-ink-dim" role="status">Loading challenge tokens…</p>
      ) : filtered.length === 0 ? (
        <div className="card-flat p-6">
          <p className="font-medium text-ink-bright">
            {tokens.length ? 'No tokens match these filters.' : error ? 'Challenge sync is unavailable.' : 'No challenge tokens saved yet.'}
          </p>
          {!tokens.length && <p className="mt-1 text-sm text-ink-dim">Connect to the League client to sync this account’s challenges.</p>}
        </div>
      ) : (
        <>
          <p id="token-open-hint" className="sr-only">Open token details</p>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15.5rem),1fr))] gap-3">
            {filtered.slice(0, limit).map(token => (
              <li key={token.id}>
                <button
                  type="button"
                  className="card-flat flex h-full w-full flex-col gap-3 p-3.5 text-left hover:border-white/25"
                  aria-describedby="token-open-hint"
                  aria-haspopup="dialog"
                  onClick={() => setSelectedId(token.id)}
                >
                  <span className="flex w-full items-start gap-3">
                    <TokenIcon key={token.level} token={token} />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-sm font-semibold leading-snug text-ink-bright">{token.name}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-2">
                        <TierLabel level={token.level} />
                        {token.isChampionToken && <Swords size={13} className="text-emerald" aria-label="Champion token" />}
                      </span>
                    </span>
                    <ChevronRight className="mt-1 flex-none text-ink-dim" size={16} aria-hidden="true" />
                  </span>
                  {token.description && <span className="line-clamp-2 text-sm leading-snug text-ink-dim">{token.description}</span>}
                  <span className="mt-auto w-full"><TokenProgress token={token} /></span>
                </button>
              </li>
            ))}
          </ul>
          {filtered.length > limit && (
            <button type="button" className="btn-ghost" onClick={() => setLimit(value => value + PAGE_SIZE)}>
              Show more · {Math.min(limit, filtered.length)} of {filtered.length}
            </button>
          )}
        </>
      )}
      {selected && <TokenDetails key={selected.id} token={selected} close={() => setSelectedId(null)} />}
    </div>
  );
}
