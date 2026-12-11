export type MatchAccount = {
  puuid?: string;
  accountId?: string | number;
  summonerId?: string | number;
};

export type MatchResult = 'win' | 'loss' | 'remake' | 'unknown';

export type RecentMatch = {
  id: string;
  queueId: number | null;
  queue: string;
  championId: number | null;
  championName: string | null;
  championLevel: number | null;
  result: MatchResult;
  kills: number | null;
  deaths: number | null;
  assists: number | null;
  startedAt: number | null;
  durationSeconds: number | null;
  masteryPointsEarned: number | null;
  masteryPointsAfterGame: number | null;
};

type JsonRecord = Record<string, unknown>;

const QUEUE_NAMES: Readonly<Record<number, string>> = {
  0: 'Custom',
  400: 'Draft Pick',
  420: 'Ranked Solo/Duo',
  430: 'Blind Pick',
  440: 'Ranked Flex',
  450: 'ARAM',
  480: 'Swiftplay',
  490: 'Quickplay',
  700: 'Clash',
  720: 'ARAM Clash',
  830: 'Co-op vs. AI (Intro)',
  840: 'Co-op vs. AI (Beginner)',
  850: 'Co-op vs. AI (Intermediate)',
  900: 'ARURF',
  1020: 'One for All',
  1300: 'Nexus Blitz',
  1400: 'Ultimate Spellbook',
  1700: 'Arena',
  1710: 'Arena',
  1810: 'Swarm',
  1900: 'URF',
  2400: 'ARAM: Mayhem',
};

const QUEUE_TYPES = new Map([
  ['RANKED_SOLO_5x5', 'Ranked Solo/Duo'],
  ['RANKED_FLEX_SR', 'Ranked Flex'],
  ['ARAM', 'ARAM'],
  ['CLASSIC', "Summoner's Rift"],
  ['CHERRY', 'Arena'],
  ['URF', 'URF'],
  ['ONEFORALL', 'One for All'],
  ['STRAWBERRY', 'Swarm'],
]);

function record(value: unknown): JsonRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function natural(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function positive(value: unknown): number | null {
  const parsed = natural(value);
  return parsed === 0 ? null : parsed;
}

function identifier(value: unknown): string | null {
  const key = text(value);
  if (key) return key === '0' || key === '-1' ? null : key;
  const parsed = positive(value);
  return parsed === null ? null : String(parsed);
}

function scoreIdentity(player: JsonRecord, account: MatchAccount): number {
  const puuid = identifier(player.puuid);
  const accountPuuid = identifier(account.puuid);
  if (accountPuuid && puuid) return puuid === accountPuuid ? 3 : -1;

  const accountId = identifier(account.accountId);
  const accountIds = [identifier(player.currentAccountId), identifier(player.accountId)];
  if (accountId && accountIds.some(Boolean)) return accountIds.includes(accountId) ? 2 : -1;

  const summonerId = identifier(account.summonerId);
  const playerSummonerId = identifier(player.summonerId);
  if (summonerId && playerSummonerId) return summonerId === playerSummonerId ? 1 : -1;

  return 0;
}

function findParticipant(game: JsonRecord, account: MatchAccount): JsonRecord | null {
  const participants = Array.isArray(game.participants) ? game.participants : [];
  const identities = Array.isArray(game.participantIdentities) ? game.participantIdentities : [];
  const scored = participants.flatMap(candidate => {
    const participant = record(candidate);
    if (!participant) return [];
    const id = identifier(participant.participantId);
    const identity = identities.map(record).find(candidate => id && identifier(candidate?.participantId) === id);
    const linked = record(identity?.player);
    const embedded = record(participant.player);
    const player = { ...linked, ...embedded, ...participant };
    return [{ participant, score: scoreIdentity(player, account) }];
  });
  const best = Math.max(0, ...scored.map(candidate => candidate.score));
  if (best > 0) {
    const matches = scored.filter(candidate => candidate.score === best);
    return matches.length === 1 ? matches[0].participant : null;
  }

  // The current-summoner history endpoint can return only the account's
  // participant, sometimes with no identity fields. Full teams need an ID match.
  const single = scored[0];
  if (participants.length !== 1 || single?.score !== 0 || identities.length > 1) return null;
  const onlyIdentity = record(identities[0]);
  const participantId = identifier(single.participant.participantId);
  const identityId = identifier(onlyIdentity?.participantId);
  if (participantId && identityId && participantId !== identityId) return null;
  const linked = record(onlyIdentity?.player);
  if (linked && scoreIdentity(linked, account) < 0) return null;
  return single.participant;
}

function matchDate(game: JsonRecord): number | null {
  const milliseconds = positive(game.gameCreation);
  if (milliseconds !== null && milliseconds >= Date.UTC(2009, 0, 1) && milliseconds <= 8.64e15) return milliseconds;
  const date = text(game.gameCreationDate);
  if (!date) return null;
  const parsed = Date.parse(date);
  return Number.isFinite(parsed) ? parsed : null;
}

function matchResult(stats: JsonRecord | null): MatchResult {
  if (stats?.gameEndedInEarlySurrender === true) return 'remake';
  if (stats?.win === true) return 'win';
  if (stats?.win === false) return 'loss';
  return 'unknown';
}

/** Reads the current-summoner endpoint or a cached copy stored for this account. */
export function parseRecentMatches(payload: unknown, account: MatchAccount): RecentMatch[] {
  if (!identifier(account.puuid) && !identifier(account.accountId) && !identifier(account.summonerId)) return [];
  const envelope = record(payload);
  if (envelope && scoreIdentity(envelope, account) < 0) return [];
  const games = Array.isArray(payload)
    ? payload
    : Array.isArray(envelope?.games)
      ? envelope.games
      : record(envelope?.games)?.games;
  if (!Array.isArray(games)) return [];

  const matches = new Map<string, RecentMatch>();
  for (const candidate of games) {
    const game = record(candidate);
    const gameId = identifier(game?.gameId);
    if (!game || !gameId) continue;
    const platform = text(game.platformId) ?? text(envelope?.platformId);
    const id = platform ? `${platform}_${gameId}` : gameId;
    if (matches.has(id)) continue;

    const participant = findParticipant(game, account);
    const stats = record(participant?.stats) ?? participant;
    const queueId = natural(game.queueId);
    const queueType = text(game.queueType);
    const mode = text(game.gameMode);
    const queue = (queueId === null ? null : QUEUE_NAMES[queueId])
      ?? (queueType ? QUEUE_TYPES.get(queueType) : null)
      ?? (queueId === null ? null : `Queue ${queueId}`)
      ?? (mode ? QUEUE_TYPES.get(mode) : null)
      ?? 'Unknown queue';

    matches.set(id, {
      id,
      queueId,
      queue,
      championId: positive(participant?.championId),
      championName: text(participant?.championName),
      championLevel: positive(stats?.champLevel ?? participant?.championLevel),
      result: matchResult(stats),
      kills: natural(stats?.kills),
      deaths: natural(stats?.deaths),
      assists: natural(stats?.assists),
      startedAt: matchDate(game),
      durationSeconds: natural(game.gameDuration),
      masteryPointsEarned: natural(stats?.championPointsGained),
      masteryPointsAfterGame: natural(stats?.championPointsAfterGame),
    });
  }

  return [...matches.values()].sort((first, second) => (second.startedAt ?? -1) - (first.startedAt ?? -1));
}
