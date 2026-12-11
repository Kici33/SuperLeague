import { TIER_COLORS, type ChallengeTier } from './types.ts';

export type TokenChallenge = {
  id: number;
  name: string;
  description: string;
  category: string;
  level: ChallengeTier;
  nextLevel: ChallengeTier | null;
  value: number | null;
  next: number | null;
  progress: number | null;
  achievedAt: number;
  position: number | null;
  percentile: number | null;
  isCapstone: boolean;
  isChampionToken: boolean;
  availableIds: readonly number[] | null;
  completedIds: readonly number[] | null;
  gameModes: readonly string[];
  queueIds: readonly number[];
};

const TIERS = Object.keys(TIER_COLORS) as ChallengeTier[];

// Ongoing tokens using the full roster query ($[*].id) in League's challenge data.
const FULL_ROSTER_TOKENS = new Set([
  101301, 120002, 202303, 210001, 210002, 401104, 401106, 401107,
  501003, 501005, 505001, 602001, 602002,
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function positiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function ids(value: unknown): number[] | null {
  if (!Array.isArray(value) || !value.every(positiveInt)) return null;
  return Array.from(new Set(value));
}

function number(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/<\/?[a-z][^>]*>/gi, '').trim() : '';
}

function tier(value: unknown): ChallengeTier | null {
  const key = cleanText(value).toUpperCase() as ChallengeTier;
  return TIERS.includes(key) ? key : null;
}

export function normalizeChallenges(payload: unknown): TokenChallenge[] {
  const data = isRecord(payload) && Array.isArray(payload.playerChallenges)
    ? payload.playerChallenges
    : payload;
  const entries = Array.isArray(data)
    ? data.map((item): [string, unknown] => ['', item])
    : isRecord(data) ? Object.entries(data) : [];
  const result = new Map<number, TokenChallenge>();

  for (const [key, raw] of entries) {
    if (!isRecord(raw)) continue;
    const rawId = raw.id ?? raw.challengeId ?? key;
    const id = typeof rawId === 'string' && /^\d+$/.test(rawId) ? Number(rawId) : rawId;
    if (!positiveInt(id)) continue;

    const level = tier(raw.currentLevel ?? raw.level) ?? 'NONE';
    const rawNextLevel = tier(raw.nextLevel);
    const nextLevel = rawNextLevel === 'NONE' ? null : rawNextLevel;
    const nextThreshold = number(raw.nextThreshold ?? raw.nextLevelValue);
    const next = nextThreshold !== null && (nextThreshold > 0 || (nextLevel && nextThreshold === 0))
      ? nextThreshold
      : null;
    const value = number(raw.currentValue ?? raw.value);
    const base = number(raw.currentThreshold ?? raw.previousLevelValue ?? raw.previousValue)
      ?? (raw.isReverseDirection === true ? null : 0);
    const progress = base !== null && value !== null && next !== null && next !== base
      ? Math.min(1, Math.max(0, (value - base) / (next - base)))
      : null;
    const name = cleanText(raw.name) || `Token #${id}`;
    const description = cleanText(raw.description) || cleanText(raw.descriptionShort ?? raw.shortDescription);
    const category = cleanText(raw.category ?? raw.challengeCategory).toUpperCase();
    const tags = Array.isArray(raw.tags) ? raw.tags : isRecord(raw.tags) ? Object.keys(raw.tags) : [];
    const modeValues = Array.isArray(raw.gameModes) ? raw.gameModes : [];
    const gameModes = [...modeValues, ...tags, raw.source].map(cleanText).filter(Boolean);
    const idListType = cleanText(raw.idListType).toUpperCase();
    const isChampionToken = idListType === 'CHAMPION' || FULL_ROSTER_TOKENS.has(id);

    result.set(id, {
      id,
      name,
      description,
      category,
      level,
      nextLevel,
      value,
      next,
      progress,
      achievedAt: number(raw.currentLevelAchievedTime ?? raw.achievedTime) ?? 0,
      position: number(raw.position),
      percentile: number(raw.percentile),
      isCapstone: raw.isCapstone === true || raw.capstone === true || category.includes('CAPSTONE')
        || /capstone/i.test(cleanText(raw.parentName ?? raw.parentChallengeName))
        || tags.some(tag => /capstone/i.test(cleanText(tag))),
      isChampionToken,
      availableIds: idListType === 'CHAMPION' ? ids(raw.availableIds) : null,
      completedIds: idListType === 'CHAMPION' ? ids(raw.completedIds) : null,
      gameModes,
      queueIds: ids(raw.queueIds) ?? [],
    });
  }

  return Array.from(result.values());
}

export function getTokenChampionProgress(token: TokenChallenge, catalogIds: readonly number[]) {
  const completed = token.completedIds;
  if (!completed || (completed.length === 0 && token.value !== 0)) return null;

  const available = token.availableIds?.length
    ? token.availableIds
    : FULL_ROSTER_TOKENS.has(token.id) && catalogIds.length ? catalogIds : null;
  const completedSet = new Set(completed);
  const completeRoster = !FULL_ROSTER_TOKENS.has(token.id)
    || token.value === null || token.value === completed.length;
  return {
    completed,
    remaining: available && completeRoster ? available.filter(id => !completedSet.has(id)) : null,
  };
}
