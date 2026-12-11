import { useEffect, useState } from 'react';

export type ChampionCatalogEntry = {
  id: number;
  name: string;
  alias: string;
  roles: readonly string[];
};

type CatalogCache = {
  champions: readonly ChampionCatalogEntry[];
  savedAt: number;
};

const STORAGE_KEY = 'superleague_champion_catalog_v1';
const MAX_AGE = 24 * 60 * 60 * 1000;
const CATALOG_URL = 'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/champion-summary.json';

function parseCatalog(value: unknown): ChampionCatalogEntry[] {
  if (!Array.isArray(value)) return [];
  const champions = new Map<number, ChampionCatalogEntry>();
  for (const candidate of value) {
    if (!candidate || typeof candidate !== 'object') continue;
    const { id, name, alias, roles } = candidate as Record<string, unknown>;
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) continue;
    if (typeof name !== 'string' || name.trim().length === 0) continue;
    champions.set(id, {
      id,
      name,
      alias: typeof alias === 'string' ? alias : '',
      roles: Array.isArray(roles) ? roles.filter((role): role is string => typeof role === 'string') : [],
    });
  }
  return [...champions.values()];
}

function readCache(): CatalogCache {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<CatalogCache> | null;
    if (value && typeof value.savedAt === 'number' && Number.isFinite(value.savedAt)) {
      return { champions: parseCatalog(value.champions), savedAt: value.savedAt };
    }
  } catch {
    // The catalog can still be fetched if browser storage is unavailable.
  }
  return { champions: [], savedAt: 0 };
}

let cache = readCache();
let pending: Promise<readonly ChampionCatalogEntry[]> | null = null;

export async function getChampionCatalog(): Promise<readonly ChampionCatalogEntry[]> {
  if (cache.champions.length && Date.now() - cache.savedAt < MAX_AGE) return cache.champions;
  if (pending) return pending;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  pending = fetch(CATALOG_URL, { signal: controller.signal }).then(async response => {
    if (!response.ok) throw new Error(`Champion catalog returned HTTP ${response.status}.`);
    const champions = parseCatalog(await response.json());
    if (!champions.length) throw new Error('Champion catalog was empty.');
    cache = { champions, savedAt: Date.now() };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
    } catch {
      // The in-memory data remains available.
    }
    return champions;
  }).catch((error: unknown) => {
    if (cache.champions.length) return cache.champions;
    throw error;
  }).finally(() => {
    clearTimeout(timeout);
    pending = null;
  });

  return pending;
}

export function useChampionCatalog(): readonly ChampionCatalogEntry[] {
  const [champions, setChampions] = useState(cache.champions);

  useEffect(() => {
    let active = true;
    void getChampionCatalog().then(result => {
      if (active) setChampions(result);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  return champions;
}
