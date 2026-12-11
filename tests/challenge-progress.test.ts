import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getTokenChampionProgress, normalizeChallenges } from '../src/lib/challenge-progress.ts';

const pentaToken = {
  name: 'Same Penta, Different Champ',
  idListType: 'CHAMPION',
  availableIds: [1, 2, 3, 5],
  completedIds: [1, 2, 4],
  currentValue: 3,
  currentThreshold: 3,
  nextThreshold: 5,
  nextLevel: 'SILVER',
};

test('uses the League token roster without dropping credited champions absent from availableIds', () => {
  const [token] = normalizeChallenges({ 210002: pentaToken });
  assert.equal(token.id, 210002);
  assert.deepEqual(getTokenChampionProgress(token, []), { completed: [1, 2, 4], remaining: [3, 5] });
});

test('deduplicates completion IDs and uses the full catalog for mapped roster-wide tokens', () => {
  const [token] = normalizeChallenges([{ ...pentaToken, id: 210002, availableIds: [], completedIds: [1, 1, 2, 4] }]);
  assert.deepEqual(getTokenChampionProgress(token, [1, 2, 3, 4]), { completed: [1, 2, 4], remaining: [3] });
});

test('preserves aggregate progress when League omits or does not recognize champion identities', () => {
  for (const change of [{ completedIds: [] }, { completedIds: [1, '2'] }, { idListType: 'NONE' }]) {
    const [token] = normalizeChallenges({ 210002: { ...pentaToken, ...change } });
    assert.equal(token.isChampionToken, true);
    assert.equal(token.value, 3);
    assert.equal(getTokenChampionProgress(token, [1, 2, 3]), null);
  }
});

test('partial champion identities disclose supplied credits without inferring the remaining roster', () => {
  const [token] = normalizeChallenges({ 210002: { ...pentaToken, completedIds: [1] } });
  assert.deepEqual(getTokenChampionProgress(token, [1, 2, 3]), { completed: [1], remaining: null });
});

test('zero progress plus a verified empty list leaves every eligible champion remaining', () => {
  const [token] = normalizeChallenges([{ ...pentaToken, id: 900001, availableIds: [1, 2], completedIds: [], currentValue: 0 }]);
  assert.deepEqual(getTokenChampionProgress(token, [1, 2, 3]), { completed: [], remaining: [1, 2] });
  assert.equal(getTokenChampionProgress({ ...token, value: -1 }, [1, 2, 3]), null);
});
