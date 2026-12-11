import { useEffect, useMemo, useState } from 'react';
import { ArrowDownToLine, ArrowRight, Loader2, Package, Shield, Shuffle, Swords, Flame, Lock } from 'lucide-react';
import { useLcu } from '@/hooks/useLcu';
import { useTracking } from '@/hooks/useTracking';
import { getChampionCatalog } from '@/lib/champion-catalog';
import { getChampionIconUrl, getChampionSpellMaxOrderIconUrls, getCurrentSummoner, getItemIconUrl, lcuRequest } from '@/lib/lcu-api';
import { trackingCount, trackingRecords } from '@/lib/tracking-records';
import type { LcuResponse } from '@/lib/types';

// Champion name lookup from Community Dragon
let championNames: Record<number, string> = {};
let championSpellAssetNames: Record<number, Partial<Record<'Q' | 'W' | 'E', string>>> = {};
async function loadChampionNames(): Promise<Record<number, string>> {
  if (Object.keys(championNames).length > 0) return championNames;
  try {
    for (const champion of await getChampionCatalog()) championNames[champion.id] = champion.name;
  } catch {
    // League can supply the roster when CommunityDragon is unavailable.
  }

  // Fallback to LCU static assets when external fetch is unavailable.
  if (Object.keys(championNames).length === 0) {
    try {
      const localRes = await lcuRequest({ method: 'GET', endpoint: '/lol-game-data/assets/v1/champion-summary.json' });
      if (localRes.status >= 200 && localRes.status < 300 && localRes.body) {
        const data = JSON.parse(localRes.body);
        if (Array.isArray(data)) {
          data.forEach((c: any) => {
            const id = Number(c?.id);
            if (Number.isFinite(id) && id > 0) {
              championNames[id] = c?.name ?? c?.alias ?? `#${id}`;
            }
          });
        }
      }
    } catch (e) {
      console.error('Failed to load champion names from LCU:', e);
    }
  }

  return championNames;
}

function getChampionName(championId: number): string {
  return championNames[championId] ?? `Champion #${championId}`;
}

function getChampionSpellAssetName(championId: number, spell: SpellKey): string | null {
  const rawName = championSpellAssetNames[championId]?.[spell];
  if (!rawName) return null;
  const normalized = rawName
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]/g, '');
  return normalized.length > 0 ? normalized : null;
}

async function loadChampionNameById(championId: number): Promise<string | null> {
  if (!Number.isFinite(championId) || championId <= 0) return null;

  try {
    const res = await fetch(`https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/champions/${championId}.json`);
    if (res.ok) {
      const data = await res.json();
      const name = typeof data?.name === 'string' ? data.name : null;
      if (name) {
        championNames[championId] = name;
        if (Array.isArray(data?.spells)) {
          championSpellAssetNames[championId] = data.spells
            .slice(0, 3)
            .reduce((acc: Partial<Record<'Q' | 'W' | 'E', string>>, spell: any, index: number) => {
              const key = ['Q', 'W', 'E'][index] as 'Q' | 'W' | 'E';
              const rawSpellName = typeof spell?.name === 'string'
                ? spell.name
                : typeof spell?.id === 'string'
                  ? spell.id
                  : '';
              if (rawSpellName) acc[key] = rawSpellName;
              return acc;
            }, { ...(championSpellAssetNames[championId] ?? {}) });
        }
        return name;
      }
    }
  } catch {
    // Ignore and try LCU fallback.
  }

  try {
    const localRes = await lcuRequest({ method: 'GET', endpoint: `/lol-game-data/assets/v1/champions/${championId}.json` });
    if (localRes.status >= 200 && localRes.status < 300 && localRes.body) {
      const data = JSON.parse(localRes.body);
      const name = typeof data?.name === 'string' ? data.name : null;
      if (name) {
        championNames[championId] = name;
        if (Array.isArray(data?.spells)) {
          championSpellAssetNames[championId] = data.spells
            .slice(0, 3)
            .reduce((acc: Partial<Record<'Q' | 'W' | 'E', string>>, spell: any, index: number) => {
              const key = ['Q', 'W', 'E'][index] as 'Q' | 'W' | 'E';
              const rawSpellName = typeof spell?.name === 'string'
                ? spell.name
                : typeof spell?.id === 'string'
                  ? spell.id
                  : '';
              if (rawSpellName) acc[key] = rawSpellName;
              return acc;
            }, { ...(championSpellAssetNames[championId] ?? {}) });
        }
        return name;
      }
    }
  } catch {
    // Ignore and return unresolved.
  }

  return null;
}

async function getChampionNameResolved(championId: number): Promise<string> {
  if (championNames[championId]) return championNames[championId];
  await loadChampionNames();
  if (!championNames[championId]) {
    await loadChampionNameById(championId);
  }
  return championNames[championId] ?? `Champion #${championId}`;
}

const SUMMONER_SPELLS = [
  { id: 1, name: 'Cleanse' },
  { id: 3, name: 'Exhaust' },
  { id: 4, name: 'Flash' },
  { id: 6, name: 'Ghost' },
  { id: 7, name: 'Heal' },
  { id: 11, name: 'Smite' },
  { id: 12, name: 'Teleport' },
  { id: 14, name: 'Ignite' },
  { id: 21, name: 'Barrier' },
];

type RuneTree = {
  id: number;
  name: string;
};

const RUNE_TREES: RuneTree[] = [
  { id: 8000, name: 'Precision' },
  { id: 8100, name: 'Domination' },
  { id: 8200, name: 'Sorcery' },
  { id: 8300, name: 'Resolve' },
  { id: 8400, name: 'Inspiration' },
];

type RuneTemplate = {
  name: string;
  primaryStyleId: number;
  subStyleId: number;
  selectedPerkIds: number[];
  highlight: string;
};

type SpellKey = 'Q' | 'W' | 'E';

type PerkStyle = {
  id: number;
  name: string;
  allowedSubStyles?: number[];
  slots?: Array<{
    type?: string;
    perks?: Array<number | { id: number; name?: string }>;
  }>;
};

const RUNE_TEMPLATES: RuneTemplate[] = [
  { name: 'Conqueror Frontline', primaryStyleId: 8000, subStyleId: 8300, selectedPerkIds: [8010, 9111, 9104, 8014, 8444, 8451, 5008, 5010, 5011], highlight: 'Sustain and all-in pressure' },
  { name: 'Dark Harvest Pick', primaryStyleId: 8100, subStyleId: 8200, selectedPerkIds: [8128, 8126, 8138, 8135, 8236, 8210, 5008, 5010, 5001], highlight: 'Burst, snowballing, and cleanup' },
  { name: 'Phase Rush Control', primaryStyleId: 8200, subStyleId: 8400, selectedPerkIds: [8230, 8226, 8210, 8237, 8304, 8347, 5008, 5010, 5013], highlight: 'Spacing and spell-driven fights' },
  { name: 'Grasp Bulwark', primaryStyleId: 8300, subStyleId: 8400, selectedPerkIds: [8437, 8446, 8473, 8451, 8304, 8345, 5005, 5001, 5011], highlight: 'Lane durability and teamfight stability' },
  { name: 'First Strike Tempo', primaryStyleId: 8400, subStyleId: 8200, selectedPerkIds: [8369, 8304, 8345, 8347, 8226, 8237, 5008, 5010, 5001], highlight: 'Gold generation and advantage windows' },
];

type BuildTemplate = {
  name: string;
  role: string;
  note: string;
  startingItems: number[];
  coreItems: number[];
  situationalItems: number[];
};

type RollChampion = { championId: number; championLevel?: number };
type ItemRoll = BuildTemplate & { uid: string };
const RUNE_PAGE_NAME = 'SuperLeague · Randomizer';

const BOOTS_POOL = [3158, 3047, 3111, 3006, 3009, 3020];

const LEGENDARY_POOLS = {
  FIGHTER: [3091, 3004, 6692, 6662, 3742, 3302, 3073, 6609, 3071, 3181, 2517, 3156, 6610, 3161, 3153, 3026, 3139, 3053, 6631, 3074, 6333, 3748, 2501, 3078, 3072],
  MARKSMAN: [3046, 2512, 3085, 6675, 3094, 3087, 2523, 3091, 3004, 3115, 3124, 6676, 6673, 3033, 6672, 3302, 3508, 3032, 3156, 3095, 3153, 3026, 3139, 3036, 3072, 3031],
  ASSASSIN: [6695, 6701, 6696, 3179, 6697, 3142, 6698, 3004, 3146, 6699, 3814, 6676, 6609, 6694, 3156, 2520, 3026],
  MAGE: [3041, 6657, 3116, 3152, 3118, 4628, 6655, 2503, 2522, 4646, 3165, 3003, 3100, 3115, 4010, 3102, 3135, 3146, 3137, 4629, 6653, 2510, 4645, 3157, 3089],
  TANK: [3050, 3190, 2524, 3109, 3119, 3002, 3075, 3110, 2525, 8020, 3065, 3068, 3143, 2502, 6664, 4401, 6662, 2504, 3742, 3084, 3083, 6665, 3748, 2501],
  SUPPORT: [2065, 3504, 6620, 6617, 3050, 3190, 2526, 4005, 6616, 3107, 3222, 2524, 3109, 3002, 3075, 3110, 6621, 8020, 3165],
};

type PlayerRole = 'ADC' | 'JUNGLE' | 'TOP' | 'MID' | 'SUPPORT' | 'UNKNOWN';

const HEALTH_POTION_ID = 2003;
const REFILLABLE_POTION_ID = 2031;
const CONTROL_WARD_ID = 2055;
const SUPPORT_STARTER_ID = 3865;
const JUNGLE_PET_IDS = [1101, 1102, 1103];
const VALID_LANE_STARTER_BASE_IDS = [1054, 1055, 1056, 1036, 1083, 1082];
const LEGENDARY_EXCLUSION_GROUPS: number[][] = [
  [3036, 3033, 6694, 3071, 3302],
  [3135, 4010, 3137, 3302],
  [3078, 3508, 2510, 3100, 6662],
  [6631, 6698, 3074, 3748],
  [3053, 6673, 3156, 3003, 2525],
  [3814, 3102],
  [3002, 3742],
  [3068, 6664],
];

function pickOne<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomizeSpellMaxOrder(): SpellKey[] {
  return ['Q', 'W', 'E'].sort(() => Math.random() - 0.5) as SpellKey[];
}

function pickManyUnique(items: number[], count: number): number[] {
  const unique = Array.from(new Set(items));
  const shuffled = unique.sort(() => Math.random() - 0.5);
  return shuffled.slice(0, Math.min(count, shuffled.length));
}

function conflictsWithExclusionGroups(itemId: number, pickedIds: number[]): boolean {
  return LEGENDARY_EXCLUSION_GROUPS.some((group) => {
    if (!group.includes(itemId)) return false;
    return pickedIds.some((pickedId) => group.includes(pickedId));
  });
}

function pickLegendaryItemsWithExclusions(items: number[], count: number): number[] {
  const unique = Array.from(new Set(items));
  const shuffled = unique.sort(() => Math.random() - 0.5);
  const picked: number[] = [];

  for (const itemId of shuffled) {
    if (picked.length >= count) break;
    if (conflictsWithExclusionGroups(itemId, picked)) continue;
    picked.push(itemId);
  }

  return picked;
}

function getAllLegendaryItems(): number[] {
  return Array.from(new Set([
    ...LEGENDARY_POOLS.FIGHTER,
    ...LEGENDARY_POOLS.MARKSMAN,
    ...LEGENDARY_POOLS.ASSASSIN,
    ...LEGENDARY_POOLS.MAGE,
    ...LEGENDARY_POOLS.TANK,
    ...LEGENDARY_POOLS.SUPPORT,
  ]));
}

function mapPositionToRole(value: string | undefined): PlayerRole {
  const v = (value ?? '').toUpperCase();
  if (v.includes('JUNGLE')) return 'JUNGLE';
  if (v.includes('BOTTOM') || v.includes('BOT') || v.includes('ADC')) return 'ADC';
  if (v.includes('MIDDLE') || v.includes('MID')) return 'MID';
  if (v.includes('UTILITY') || v.includes('SUPPORT')) return 'SUPPORT';
  if (v.includes('TOP')) return 'TOP';
  return 'UNKNOWN';
}

// Starting items based on role
function getStartingItemsForRole(role: PlayerRole): number[] {
  // Jungle: exactly one random pet + 0-1 health potions.
  if (role === 'JUNGLE') {
    const start = [pickOne(JUNGLE_PET_IDS)];
    const potionCount = randomInt(0, 1);
    for (let i = 0; i < potionCount; i++) {
      start.push(HEALTH_POTION_ID);
    }
    return start;
  }

  // Support: always World Atlas + either potions (0-2) OR one control ward.
  if (role === 'SUPPORT') {
    const start = [SUPPORT_STARTER_ID];
    const useControlWard = Math.random() < 0.5;

    if (useControlWard) {
      start.push(CONTROL_WARD_ID);
      return start;
    }

    const potionCount = randomInt(0, 2);
    for (let i = 0; i < potionCount; i++) {
      start.push(HEALTH_POTION_ID);
    }
    return start;
  }

  // Lane roles (TOP/MID/ADC/UNKNOWN): strict valid starter base pool only.
  const baseStarter = pickOne(VALID_LANE_STARTER_BASE_IDS);
  const start = [baseStarter];

  if (baseStarter === 1036) {
    const potionCount = randomInt(0, 3);
    for (let i = 0; i < potionCount; i++) {
      start.push(HEALTH_POTION_ID);
    }
    return start;
  }

  if (baseStarter === 1082) {
    const useRefillable = Math.random() < 0.5;
    if (useRefillable) {
      start.push(REFILLABLE_POTION_ID);
      return start;
    }

    const potionCount = randomInt(0, 3);
    for (let i = 0; i < potionCount; i++) {
      start.push(HEALTH_POTION_ID);
    }
    return start;
  }

  const potionCount = baseStarter === 1083 ? randomInt(0, 1) : randomInt(0, 1);
  for (let i = 0; i < potionCount; i++) {
    start.push(HEALTH_POTION_ID);
  }

  return start;
}

function buildLegendaryPath(role: PlayerRole): BuildTemplate {
  const legendaryPool = getAllLegendaryItems();
  const boot = pickOne(BOOTS_POOL);
  const legendaries = pickLegendaryItemsWithExclusions(
    legendaryPool.filter((id) => id !== boot),
    5,
  );

  // Build starting items based on role
  const startingItems = getStartingItemsForRole(role);

  return {
    name: 'Mystery Path',
    role: 'All-Purpose',
    note: 'Boots first + 5 fully random legendary items',
    startingItems,
    coreItems: [boot, ...legendaries],
    situationalItems: [],
  };
}

function randomizeSummonerSpells(role: PlayerRole) {
  const flash = SUMMONER_SPELLS.find((s) => s.id === 4) ?? SUMMONER_SPELLS[0];
  const smite = SUMMONER_SPELLS.find((s) => s.id === 11) ?? SUMMONER_SPELLS[0];

  if (role === 'JUNGLE') {
    // Keep jungle-specific invariant: always include smite.
    const secondPool = SUMMONER_SPELLS.filter((s) => s.id !== 11);
    const second = pickOne(secondPool);
    return { first: smite, second };
  }

  // Non-jungle: roll 2 unique spells, flash may or may not be present.
  const pool = SUMMONER_SPELLS.filter((s) => s.id !== 11);
  const first = pickOne(pool);
  const second = pickOne(pool.filter((s) => s.id !== first.id));
  return { first, second };
}

function placeSpellsByFlashPreference(
  spells: { first: { id: number; name: string }; second: { id: number; name: string } } | null,
  flashPreference: 'D' | 'F',
) {
  if (!spells) return null;

  const dSlot = flashPreference;
  const fSlot = flashPreference === 'D' ? 'F' : 'D';
  const pair = [spells.first, spells.second];
  const flash = pair.find((s) => s.id === 4);

  // If flash is rolled, lock flash to preferred slot.
  if (flash) {
    const other = pair.find((s) => s.id !== flash.id) ?? flash;
    return dSlot === 'D'
      ? { first: flash, second: other }
      : { first: other, second: flash };
  }

  // Otherwise, force key combat spells to the opposite side of flash preference.
  const priorityOrder = [11, 12, 14, 3, 1, 21, 6, 7];
  const keySpell = priorityOrder
    .map((id) => pair.find((s) => s.id === id))
    .find((s): s is { id: number; name: string } => Boolean(s));

  const opposite = keySpell ?? pair[1];
  const other = pair.find((s) => s.id !== opposite.id) ?? pair[0];

  return fSlot === 'F'
    ? { first: other, second: opposite }
    : { first: opposite, second: other };
}

function isSuccess(response: LcuResponse) {
  return response.status >= 200 && response.status < 300;
}

function readResponse(response: LcuResponse): unknown {
  if (!isSuccess(response) || !response.body) return null;
  try {
    return JSON.parse(response.body);
  } catch {
    return null;
  }
}

function SpellMaxOrderIcon({
  championId,
  championName,
  spell,
}: {
  championId: number;
  championName: string;
  spell: SpellKey;
}) {
  const spellName = getChampionSpellAssetName(championId, spell);
  const urls = useMemo(
    () => getChampionSpellMaxOrderIconUrls(championName, spell, spellName),
    [championName, spell, spellName],
  );
  const [urlIndex, setUrlIndex] = useState(0);

  useEffect(() => {
    setUrlIndex(0);
  }, [championId, championName, spell, spellName]);

  if (urls.length === 0) return null;

  const currentUrl = urls[Math.min(urlIndex, urls.length - 1)];

  return (
    <img
      src={currentUrl}
      alt={`${championName} ${spell}`}
      className="w-full h-full object-cover"
      onError={() => {
        setUrlIndex((index) => Math.min(index + 1, urls.length - 1));
      }}
    />
  );
}

export default function Randomizer() {
  const { summoner } = useLcu();
  const { isLive, snapshot } = useTracking();
  const livePuuid = summoner?.puuid;
  const ownMasteries = !livePuuid || isLive ? snapshot?.masteries : null;
  const [excludeMastery10Plus, setExcludeMastery10Plus] = useState(false);
  const [randomizeChampion, setRandomizeChampion] = useState(true);
  const [randomizeRunes, setRandomizeRunes] = useState(true);
  const [randomizeSpells, setRandomizeSpells] = useState(true);
  const [randomizeBuild, setRandomizeBuild] = useState(true);
  const [flashPosition, setFlashPosition] = useState<'D' | 'F'>('D');
  const [randomChampion, setRandomChampion] = useState<RollChampion | null>(null);
  const [banSuggestion, setBanSuggestion] = useState<RollChampion | null>(null);
  const [randomRunePage, setRandomRunePage] = useState<RuneTemplate | null>(null);
  const [perkStyles, setPerkStyles] = useState<PerkStyle[]>([]);
  const [randomSpells, setRandomSpells] = useState<{ first: { id: number; name: string }; second: { id: number; name: string } } | null>(null);
  const [randomSpellMaxOrder, setRandomSpellMaxOrder] = useState<SpellKey[] | null>(null);
  const [randomBuild, setRandomBuild] = useState<ItemRoll | null>(null);
  const [importedRunePage, setImportedRunePage] = useState<{ puuid: string; page: RuneTemplate } | null>(null);
  const [importedItemSet, setImportedItemSet] = useState<{ puuid: string; uid: string } | null>(null);
  const [rolling, setRolling] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [namesLoadedTick, setNamesLoadedTick] = useState(0);

  useEffect(() => {
    let active = true;
    void loadChampionNames().then(() => { if (active) setNamesLoadedTick(value => value + 1); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setPerkStyles([]);
    if (livePuuid) {
      void lcuRequest({ method: 'GET', endpoint: '/lol-perks/v1/styles' }).then(response => {
        const styles = readResponse(response);
        if (active && Array.isArray(styles)) setPerkStyles(styles);
      });
    }
    return () => { active = false; };
  }, [livePuuid]);

  useEffect(() => {
    const championId = Number(randomChampion?.championId);
    if (!Number.isFinite(championId) || championId <= 0) return;
    if (championNames[championId]) return;

    getChampionNameResolved(championId)
      .then(() => setNamesLoadedTick((v) => v + 1))
      .catch(() => undefined);
  }, [randomChampion]);

  const masteries = useMemo(() => trackingRecords(ownMasteries).flatMap(record => {
    const championId = trackingCount(record.championId);
    if (!championId || !Number.isSafeInteger(championId)) return [];
    return [{ championId, championLevel: trackingCount(record.championLevel) }];
  }), [ownMasteries]);

  const roster = useMemo(() => Object.keys(championNames).map(Number).map(championId => ({ championId })), [namesLoadedTick]);
  const canFilterMastery = masteries.some(champion => champion.championLevel !== undefined);
  const pool = masteries.length ? masteries : roster;
  const eligibleChampions = excludeMastery10Plus && canFilterMastery
    ? masteries.filter(champion => champion.championLevel !== undefined && champion.championLevel < 10)
    : pool;

  const runeTreeById = useMemo(() => new Map(RUNE_TREES.map(t => [t.id, t.name])), []);

  const detectRoleFromChampSelect = async (): Promise<PlayerRole> => {
    const candidates = ['/lol-champ-select/v1/session', '/lol-champ-select-legacy/v1/session'];
    for (const endpoint of candidates) {
      const res = await lcuRequest({ method: 'GET', endpoint });
      const session = readResponse(res) as { localPlayerCellId?: number; myTeam?: unknown[] } | null;
      const localCellId = session?.localPlayerCellId;
      if (typeof localCellId !== 'number') continue;
      const me = Array.isArray(session?.myTeam)
        ? trackingRecords(session.myTeam).find(member => member.cellId === localCellId)
        : null;
      const position = me?.assignedPosition
        ?? me?.position
        ?? me?.selectedPosition
        ?? me?.role;
      return mapPositionToRole(typeof position === 'string' ? position : undefined);
    }
    return 'UNKNOWN';
  };

  const buildRandomRuneTemplate = (): RuneTemplate => {
    if (!perkStyles.length) return pickOne(RUNE_TEMPLATES);

    const perkIdsFromSlot = (slot?: { perks?: Array<number | { id: number; name?: string }> }): number[] => {
      if (!slot?.perks || !Array.isArray(slot.perks)) return [];
      return slot.perks
        .map((perk) => (typeof perk === 'number' ? perk : perk?.id))
        .filter((id): id is number => typeof id === 'number');
    };

    for (let attempt = 0; attempt < 10; attempt++) {
      const primaryPool = perkStyles.filter((style) => {
        const regular = (style.slots ?? []).filter((slot) => slot.type !== 'kStatMod');
        const stat = (style.slots ?? []).filter((slot) => slot.type === 'kStatMod');
        return regular.length >= 4 && stat.length >= 3;
      });
      const primary = primaryPool.length > 0 ? pickOne(primaryPool) : pickOne(perkStyles);

      const secondaryPool = perkStyles.filter((style) => {
        if (style.id === primary.id) return false;
        if (Array.isArray(primary.allowedSubStyles) && primary.allowedSubStyles.length > 0) {
          return primary.allowedSubStyles.includes(style.id);
        }
        return true;
      });
      const secondaryCandidates = secondaryPool.length > 0 ? secondaryPool : perkStyles.filter((s) => s.id !== primary.id);
      const secondaryValid = secondaryCandidates.filter((style) => ((style.slots ?? []).filter((slot) => slot.type !== 'kStatMod').length >= 3));
      if (secondaryValid.length === 0) continue;
      const secondary = pickOne(secondaryValid);

      const primarySlots = primary.slots ?? [];
      const primaryRegularSlots = primarySlots.filter((slot) => slot.type !== 'kStatMod');
      const primaryStatSlots = primarySlots.filter((slot) => slot.type === 'kStatMod');
      if (primaryRegularSlots.length < 4 || primaryStatSlots.length < 3) continue;

      const kPool = perkIdsFromSlot(primaryRegularSlots[0]);
      const p1Pool = perkIdsFromSlot(primaryRegularSlots[1]);
      const p2Pool = perkIdsFromSlot(primaryRegularSlots[2]);
      const p3Pool = perkIdsFromSlot(primaryRegularSlots[3]);
      if (!kPool.length || !p1Pool.length || !p2Pool.length || !p3Pool.length) continue;

      const keystone = pickOne(kPool);
      const p1 = pickOne(p1Pool);
      const p2 = pickOne(p2Pool);
      const p3 = pickOne(p3Pool);

      const secondarySlots = (secondary.slots ?? []).filter((slot) => slot.type !== 'kStatMod').slice(1);
      const validSecondarySlots = secondarySlots.filter((slot) => perkIdsFromSlot(slot).length > 0);
      if (validSecondarySlots.length < 2) continue;
      const firstSecondarySlot = pickOne(validSecondarySlots);
      const secondSecondaryPool = validSecondarySlots.filter((s) => s !== firstSecondarySlot);
      if (secondSecondaryPool.length === 0) continue;
      const secondSecondarySlot = pickOne(secondSecondaryPool);
      const s1 = pickOne(perkIdsFromSlot(firstSecondarySlot));
      const s2 = pickOne(perkIdsFromSlot(secondSecondarySlot));

      const stat1Pool = perkIdsFromSlot(primaryStatSlots[0]);
      const stat2Pool = perkIdsFromSlot(primaryStatSlots[1]);
      const stat3Pool = perkIdsFromSlot(primaryStatSlots[2]);
      if (!stat1Pool.length || !stat2Pool.length || !stat3Pool.length) continue;
      const stat1 = pickOne(stat1Pool);
      const stat2 = pickOne(stat2Pool);
      const stat3 = pickOne(stat3Pool);

      const selectedPerkIds = [keystone, p1, p2, p3, s1, s2, stat1, stat2, stat3]
        .filter((id): id is number => typeof id === 'number');

      if (selectedPerkIds.length !== 9 || new Set(selectedPerkIds).size !== 9) continue;

      return {
        name: `${primary.name} / ${secondary.name}`,
        primaryStyleId: primary.id,
        subStyleId: secondary.id,
        selectedPerkIds,
        highlight: `${primary.name} core with ${secondary.name} secondary`,
      };
    }

    return pickOne(RUNE_TEMPLATES);
  };

  const canImportRunes = Boolean(randomRunePage && (importedRunePage?.puuid !== livePuuid || importedRunePage?.page !== randomRunePage));
  const itemSet = randomBuild && (importedItemSet?.puuid !== livePuuid || importedItemSet?.uid !== randomBuild.uid) ? randomBuild : null;
  const canRoll = (randomizeChampion && eligibleChampions.length > 0) || randomizeRunes || randomizeSpells || randomizeBuild;

  const randomizeAll = async () => {
    setRolling(true);
    try {
      const role = livePuuid ? await detectRoleFromChampSelect() : 'UNKNOWN';
      if (randomizeChampion && eligibleChampions.length > 0) setRandomChampion(pickOne(eligibleChampions));
      if (randomizeRunes) setRandomRunePage(buildRandomRuneTemplate());
      if (randomizeSpells) setRandomSpells(placeSpellsByFlashPreference(randomizeSummonerSpells(role), flashPosition));
      if (randomizeBuild) setRandomBuild({ ...buildLegendaryPath(role), uid: crypto.randomUUID() });
      setRandomSpellMaxOrder(randomizeSpellMaxOrder());
      setFeedback('New loadout rolled.');
    } finally {
      setRolling(false);
    }
  };

  const suggestBan = () => {
    const banPool = roster.length > 0 ? roster : pool;
    if (banPool.length > 0) setBanSuggestion(pickOne(banPool));
  };

  const importRunes = async (runes: RuneTemplate, puuid: string) => {
    const pages = readResponse(await lcuRequest({ method: 'GET', endpoint: '/lol-perks/v1/pages' }));
    if (!Array.isArray(pages)) return false;
    const existing = trackingRecords(pages).find(page => (
      page.name === RUNE_PAGE_NAME && page.isEditable === true
      && typeof page.id === 'number' && Number.isSafeInteger(page.id) && page.id > 0
    ));
    if ((await getCurrentSummoner())?.puuid !== puuid) return false;
    const body = {
      name: RUNE_PAGE_NAME,
      primaryStyleId: runes.primaryStyleId,
      subStyleId: runes.subStyleId,
      selectedPerkIds: runes.selectedPerkIds,
      current: existing?.current === true,
    };
    const response = existing
      ? await lcuRequest({ method: 'PUT', endpoint: `/lol-perks/v1/pages/${existing.id}`, body: { ...body, id: existing.id } })
      : await lcuRequest({ method: 'POST', endpoint: '/lol-perks/v1/pages', body });
    return isSuccess(response);
  };

  const importItems = async (build: ItemRoll, puuid: string) => {
    const current = await getCurrentSummoner();
    const summonerId = current?.summonerId;
    if (current?.puuid !== puuid || !summonerId || !Number.isSafeInteger(summonerId)) return false;
    const endpoint = `/lol-item-sets/v1/item-sets/${summonerId}/sets`;
    const data = readResponse(await lcuRequest({ method: 'GET', endpoint })) as { itemSets?: unknown[] } | null;
    if (!data || !Array.isArray(data.itemSets)) return false;
    if (trackingRecords(data.itemSets).some(set => set.uid === build.uid)) return true;

    const response = await lcuRequest({
      method: 'POST',
      endpoint,
      body: {
        title: `SuperLeague · ${build.name}`,
        type: 'custom',
        map: 'SR',
        mode: 'CLASSIC',
        sortrank: 0,
        uid: build.uid,
        associatedChampions: randomChampion ? [randomChampion.championId] : [],
        associatedMaps: [11],
        preferredItemSlots: [],
        startedFrom: 'blank',
        blocks: [
          { type: 'Starting', items: build.startingItems },
          { type: 'Core', items: build.coreItems },
          { type: 'Situational', items: build.situationalItems },
        ].filter(block => block.items.length > 0).map(block => ({
          type: block.type,
          items: block.items.map(id => ({ id: String(id), count: 1 })),
          hideIfSummonerSpell: '',
          showIfSummonerSpell: '',
        })),
      },
    });
    return isSuccess(response);
  };

  const importLoadout = async () => {
    if (!livePuuid || exporting || (!canImportRunes && !itemSet)) return;
    setExporting(true);
    setFeedback('Importing loadout…');
    const outcomes: { label: string; ok: boolean }[] = [];

    try {
      if (canImportRunes && randomRunePage) {
        const ok = await importRunes(randomRunePage, livePuuid).catch(() => false);
        outcomes.push({ label: 'Rune page', ok });
        if (ok) setImportedRunePage({ puuid: livePuuid, page: randomRunePage });
      }
      if (itemSet) {
        const ok = await importItems(itemSet, livePuuid).catch(() => false);
        outcomes.push({ label: 'Item set', ok });
        if (ok) setImportedItemSet({ puuid: livePuuid, uid: itemSet.uid });
      }
      setFeedback(outcomes.map(({ label, ok }) => `${label} ${ok ? 'imported' : 'could not be imported'}.`).join(' '));
    } finally {
      setExporting(false);
    }
  };

  const selectedChampionName = randomChampion ? getChampionName(randomChampion.championId) : 'No champion rolled';
  const selectedSpellMaxOrderChampionName = randomChampion ? getChampionName(randomChampion.championId) : null;

  return (
    <div className="space-y-4">
      <section className="card p-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h2 className="subheading">Roll a loadout</h2>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="badge-muted">{eligibleChampions.length} champions in pool</span>
            {canFilterMastery && (
              <span className={excludeMastery10Plus ? 'badge-gold' : 'badge-muted'}>
                <Lock size={11} /> M10+ {excludeMastery10Plus ? 'excluded' : 'included'}
              </span>
            )}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,137px),1fr))] gap-2">
          <button
            type="button"
            onClick={() => void randomizeAll()}
            disabled={rolling || exporting || !canRoll}
            className="btn-primary"
          >
            <Shuffle size={14} /> Roll
          </button>
          <button
            type="button"
            onClick={() => void importLoadout()}
            disabled={!livePuuid || rolling || exporting || (!canImportRunes && !itemSet)}
            className="btn-ghost"
          >
            {exporting ? <Loader2 size={14} className="animate-spin" /> : <ArrowDownToLine size={14} />}
            Import loadout
          </button>
          <button
            type="button"
            onClick={suggestBan}
            disabled={roster.length === 0 && pool.length === 0}
            className="btn-ghost"
          >
            <Shield size={14} /> Suggest ban
          </button>
        </div>

        <p className="mt-3 text-xs text-ink-muted">Import saves the rune page and item set. Choose champions, bans, and spells in League.</p>
        {feedback && (
          <p role="status" className="mt-2 text-sm text-ink-dim">
            {feedback}
          </p>
        )}
      </section>

      <div className="page-grid items-start">
        <section className="card min-w-0 p-4 space-y-3">
          <h2 className="subheading">What to roll</h2>

          <label className="flex items-center gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2.5 cursor-pointer">
            <input type="checkbox" checked={randomizeChampion} onChange={(e) => setRandomizeChampion(e.target.checked)} className="w-4 h-4 accent-accent cursor-pointer" />
            <Swords size={14} className="text-accent" />
            <span className="text-sm text-ink">Random Champion</span>
          </label>

          <label className="flex items-center gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2.5 cursor-pointer">
            <input type="checkbox" checked={randomizeRunes} onChange={(e) => setRandomizeRunes(e.target.checked)} className="w-4 h-4 accent-accent cursor-pointer" />
            <Flame size={14} className="text-accent" />
            <span className="text-sm text-ink">Full Rune Page</span>
          </label>

          <label className="flex items-center gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2.5 cursor-pointer">
            <input type="checkbox" checked={randomizeSpells} onChange={(e) => setRandomizeSpells(e.target.checked)} className="w-4 h-4 accent-accent cursor-pointer" />
            <span className="text-sm text-ink">Summoner Spells</span>
          </label>

          {randomizeSpells && (
            <>
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="Flash preference">
                <button onClick={() => setFlashPosition('D')} aria-pressed={flashPosition === 'D'} className={`btn-ghost ${flashPosition === 'D' ? 'bg-accent/10 text-accent border-accent/30' : ''}`}>Flash on D</button>
                <button onClick={() => setFlashPosition('F')} aria-pressed={flashPosition === 'F'} className={`btn-ghost ${flashPosition === 'F' ? 'bg-accent/10 text-accent border-accent/30' : ''}`}>Flash on F</button>
              </div>
              <p className="text-[11px] text-ink-ghost px-1">If Flash is not rolled, key spells (Smite/Teleport/Ignite/Exhaust) are placed opposite to your flash preference.</p>
            </>
          )}

          <label className="flex items-center gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2.5 cursor-pointer">
            <input type="checkbox" checked={randomizeBuild} onChange={(e) => setRandomizeBuild(e.target.checked)} className="w-4 h-4 accent-accent cursor-pointer" />
            <Package size={14} className="text-accent" />
            <span className="text-sm text-ink">Build Path</span>
          </label>

          <label className="flex items-center gap-2 cursor-pointer text-xs text-ink-muted px-1 pt-1">
            <input type="checkbox" checked={canFilterMastery && excludeMastery10Plus} disabled={!canFilterMastery} onChange={(e) => setExcludeMastery10Plus(e.target.checked)} className="w-3.5 h-3.5 accent-accent cursor-pointer" />
            Exclude Mastery 10+ champions
          </label>
        </section>

        <section className="card min-w-0 p-4 space-y-3">
          <h2 className="subheading">Current roll</h2>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,156px),1fr))] gap-3">
            <div className="card-inset min-h-[86px] min-w-0">
              <div className="text-[10px] text-ink-ghost mb-1">Champion</div>
              {randomChampion ? (
                <div className="flex items-center gap-2">
                  <img src={getChampionIconUrl(randomChampion.championId)} alt="" className="w-10 h-10 rounded-lg object-cover border border-white/[0.08]" onError={(e) => { (e.target as HTMLImageElement).style.opacity = '0.35'; }} />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink-bright truncate">{selectedChampionName}</p>
                    {randomChampion.championLevel !== undefined && <p className="text-[10px] text-ink-ghost">Mastery {randomChampion.championLevel}</p>}
                  </div>
                </div>
              ) : <p className="text-sm text-ink-dim">Not rolled</p>}
            </div>

            {banSuggestion && (
              <div className="card-inset min-h-[86px] min-w-0" role="status">
                <div className="text-[10px] text-ink-ghost mb-1">Suggested ban</div>
                <p className="text-sm font-semibold text-ink-bright">{getChampionName(banSuggestion.championId)}</p>
              </div>
            )}
            <div className="card-inset min-h-[86px] min-w-0">
              <div className="text-[10px] text-ink-ghost mb-1">Full Rune Page</div>
              {randomRunePage ? (
                <>
                  <p className="text-sm font-semibold text-ink-bright truncate">{randomRunePage.name}</p>
                  <p className="text-[10px] text-ink-ghost">{runeTreeById.get(randomRunePage.primaryStyleId) ?? 'Unknown'} / {runeTreeById.get(randomRunePage.subStyleId) ?? 'Unknown'}</p>
                </>
              ) : <p className="text-sm text-ink-dim">Not rolled</p>}
            </div>

            <div className="card-inset min-h-[86px] min-w-0">
              <div className="text-[10px] text-ink-ghost mb-1">Summoner Spells</div>
              {randomSpells ? (
                <>
                  <p className="text-sm font-semibold text-ink-bright truncate">{randomSpells.first.name} / {randomSpells.second.name}</p>
                  <p className="text-[10px] text-ink-ghost">Flash pref {flashPosition} · key spell opposite</p>
                </>
              ) : <p className="text-sm text-ink-dim">Not rolled</p>}
            </div>

            <div className="card-inset min-h-[86px] min-w-0 col-span-full">
              <div className="text-[10px] text-ink-ghost mb-2">Spell Max order</div>
              {randomChampion && randomSpellMaxOrder && selectedSpellMaxOrderChampionName ? (
                <div className="flex items-center justify-center gap-2 sm:gap-3 flex-wrap">
                  {randomSpellMaxOrder.map((spell, index) => (
                    <div key={`${spell}-${index}`} className="flex items-center gap-2">
                      <div className="flex flex-col items-center gap-1">
                        <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-lg border border-white/[0.1] bg-black/20 overflow-hidden shadow-[0_0_0_1px_rgba(255,255,255,0.02)]">
                          <SpellMaxOrderIcon
                            championId={randomChampion.championId}
                            championName={selectedSpellMaxOrderChampionName}
                            spell={spell}
                          />
                        </div>
                        <span className="text-[10px] font-semibold text-white tracking-wide">{spell}</span>
                      </div>
                      {index < randomSpellMaxOrder.length - 1 && <ArrowRight size={12} className="text-ink-ghost/70 shrink-0" />}
                    </div>
                  ))}
                </div>
              ) : <p className="text-sm text-ink-dim">Not rolled</p>}
            </div>

            <div className="card-inset min-h-[86px] min-w-0">
              <div className="text-[10px] text-ink-ghost mb-1">Build Path</div>
              {randomBuild ? (
                <>
                  <p className="text-sm font-semibold text-ink-bright truncate">{randomBuild.name}</p>
                  <div className="flex flex-wrap gap-1 mt-2">
                    {randomBuild.coreItems.map((id, idx) => (
                      <img key={`${id}-${idx}`} src={getItemIconUrl(id)} alt="" className="w-7 h-7 rounded-md border border-white/[0.08]" />
                    ))}
                  </div>
                </>
              ) : <p className="text-sm text-ink-dim">Not rolled</p>}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
