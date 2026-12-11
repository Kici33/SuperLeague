import assert from 'node:assert/strict';
import test from 'node:test';
import { parseRecentMatches } from '../src/lib/match-activity.ts';

const account = { puuid: 'signed-in-puuid', accountId: '4342', summonerId: 467 };

test('joins the history participant by identity and reports actual fields', () => {
  const date = Date.UTC(2026, 11, 6);
  const [match] = parseRecentMatches({
    accountId: 4342,
    platformId: 'EUW1',
    games: {
      games: [{
        gameId: 223355,
        queueId: 420,
        gameCreation: date,
        gameDuration: 1442,
        participants: [
          { participantId: 1, championId: 7, stats: { kills: 16, win: true } },
          { participantId: 2, championId: 15, stats: { kills: 4, deaths: 0, assists: 9, win: false, champLevel: 11 } },
        ],
        participantIdentities: [
          { participantId: 1, player: { puuid: 'other-puuid' } },
          { participantId: 2, player: { puuid: account.puuid, accountId: 'legacy-id' } },
        ],
      }],
    },
  }, account);
  assert.deepEqual(match, {
    id: 'EUW1_223355',
    queueId: 420,
    queue: 'Ranked Solo/Duo',
    championId: 15,
    championName: null,
    championLevel: 11,
    result: 'loss',
    kills: 4,
    deaths: 0,
    assists: 9,
    startedAt: date,
    durationSeconds: 1442,
    masteryPointsEarned: null,
    masteryPointsAfterGame: null,
  });
});

test('does not use a different account history envelope', () => {
  assert.deepEqual(parseRecentMatches({
    accountId: 'someone-else',
    games: [{ gameId: 1, participants: [{ championId: 7, stats: { win: true } }] }],
  }, account), []);
});

test('uses a single account-scoped row without identifiers but does not guess among players', () => {
  const [one, many] = parseRecentMatches({
    games: [
      { gameId: 1, participants: [{ championId: 7, stats: { win: true, kills: 3 } }] },
      { gameId: 2, participants: [{ championId: 7, stats: { win: true } }, { championId: 15, stats: { win: false } }] },
    ],
  }, account);
  assert.equal(one.championId, 7);
  assert.equal(one.result, 'win');
  assert.equal(one.kills, 3);
  assert.equal(many.championId, null);
  assert.equal(many.result, 'unknown');
  assert.equal(many.kills, null);
  assert.equal(many.startedAt, null);
});

test('does not apply the single participant fallback when the PUUID explicitly differs', () => {
  const [match] = parseRecentMatches({
    games: [{
      gameId: 1,
      participants: [{ participantId: 2, championId: 15, stats: { kills: 4, win: false } }],
      participantIdentities: [{ participantId: 2, player: { puuid: 'other-puuid', summonerId: 467 } }],
    }],
  }, account);
  assert.equal(match.result, 'unknown');
  assert.equal(match.championId, null);
});

test('accepts a legacy current account identity and de-duplicates and sorts matches', () => {
  const date = '2026-12-10T12:30:00Z';
  const [recent, older] = parseRecentMatches({
    games: {
      games: [
        { gameId: 1, queueId: 9999, participants: [{ participantId: 1, stats: {} }] },
        {
          gameId: 2,
          gameCreationDate: date,
          participants: [{ participantId: 2, stats: { gameEndedInEarlySurrender: true, win: true } }],
          participantIdentities: [{ participantId: 2, player: { currentAccountId: 4342, accountId: 'legacy-id' } }],
        },
        { gameId: 1 },
      ],
    },
  }, account);
  assert.equal(recent.id, '2');
  assert.equal(recent.startedAt, Date.parse(date));
  assert.equal(recent.result, 'remake');
  assert.equal(older.queue, 'Queue 9999');
  assert.equal(older.startedAt, null);
});

test('does not invent a queue from an unrecognized mode', () => {
  const [match] = parseRecentMatches({ games: [{ gameId: 1, gameMode: '__proto__' }] }, account);
  assert.equal(match.queue, 'Unknown queue');
});
