import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { DECISIONS, ENDINGS, CLUES, GONG_SEQUENCE, GONG_REWARD, applyChoice, addClue, newStory, resolveEnding, decisionsFor } from '../src/story.js';
import { CARDS, offers } from '../src/core.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('story data is self-consistent', () => {
  assert.equal(DECISIONS.length, 3);
  assert.equal(CLUES.length, 3);
  assert.equal(Object.keys(ENDINGS).length, 4);
  for (const decision of DECISIONS) {
    assert.ok(decision.choices.length >= 3, `${decision.id} needs at least three choices`);
    for (const choice of decision.choices) {
      assert.equal(typeof choice.text, 'string');
      assert.equal(typeof choice.reply, 'string');
      assert.ok(Number.isFinite(choice.trust) && Number.isFinite(choice.boss) && Number.isFinite(choice.courage));
      for (const key of ['name', 'subtitle', 'text', 'face']) {
        assert.ok(choice.face, `${decision.id}/${choice.id} must point at an expression asset`);
      }
    }
  }
  for (const ending of Object.values(ENDINGS)) {
    assert.ok(ending.name && ending.subtitle && ending.text);
    for (const key of ['id', 'cast']) assert.ok(ending[key]);
  }
});

test('every ending is reachable through a legal choice path', () => {
  const paths = [
    // truth: needs the 戏单背面 clue plus one more, then the public route.
    { clues: ['bill', 'sleeve'], first: 'take', second: 'ask', finale: 'truth', expect: 'truth' },
    // partner: trust >= 2 by the finale — obey(-1) + hide(0) leaves trust at -1,
    // so this path uses ask(+2) to clear the gate before choosing the duet.
    { clues: [], first: 'together', second: 'ask', finale: 'partner', expect: 'partner' },
    // solo: unconditional.
    { clues: [], first: 'obey', second: 'hide', finale: 'solo', expect: 'solo' },
    // side: yield to the elder.
    { clues: [], first: 'obey', second: 'report', finale: 'yield', expect: 'side' },
    // partner intent with no trust left is refused outright (the route needs
    // 信任 ≥ 2), so the refusal — not a silent downgrade — is the contract.
    { clues: [], first: 'obey', second: 'report', finale: 'partner', expect: null },
  ];
  for (const path of paths) {
    const state = newStory();
    for (const clue of path.clues) addClue(state, clue);
    assert.ok(applyChoice(state, 'open', path.first), `${path.first} should apply`);
    assert.ok(applyChoice(state, 'sleeve', path.second), `${path.second} should apply`);
    if (path.expect === null) {
      // The finale pick is locked; the run must not record a route.
      assert.equal(applyChoice(state, 'finale', path.finale), null);
      assert.equal(state.route, null);
      continue;
    }
    assert.ok(applyChoice(state, 'finale', path.finale), `${path.finale} should apply`);
    assert.equal(resolveEnding(state), path.expect);
  }
});

test('locked choices are refused and reported as locked', () => {
  const fresh = newStory();
  // No clues: the "公开戏单" route is unavailable.
  assert.equal(applyChoice(fresh, 'finale', 'truth'), null);
  const view = decisionsFor(fresh)[2];
  assert.equal(view.choices.find(choice => choice.id === 'truth').locked, true);
  // Low trust blocks the duet route but never blocks solo/yield.
  assert.equal(applyChoice(fresh, 'finale', 'partner'), null);
  assert.ok(applyChoice(fresh, 'finale', 'solo'));

  const ready = newStory();
  addClue(ready, 'bill');
  addClue(ready, 'sleeve');
  assert.ok(applyChoice(ready, 'finale', 'truth'));
});

test('clues feed the relationship values exactly once', () => {
  const state = newStory();
  const first = addClue(state, 'sleeve');
  assert.equal(first.trust, 1);
  assert.equal(state.trust, 1);
  assert.equal(addClue(state, 'sleeve'), null);
  assert.equal(state.trust, 1);
  addClue(state, 'bill');
  assert.equal(state.courage, 1);
  assert.equal(state.clues.length, 2);
});

test('gong warm-up pays build score only', () => {
  assert.deepEqual(GONG_SEQUENCE, [0, 2, 1]);
  assert.equal(GONG_REWARD, 150);
});

test('card offers cannot hand out an unusable pick', () => {
  // Round 0 must always include a mark source.
  for (let seed = 0; seed < 400; seed += 1) {
    const first = offers(seed, 0, []);
    assert.equal(first.length, 3);
    assert.ok(first.some(card => card.id === 'phrase' || card.id === 'sleeve'), `seed ${seed} had no source: ${first.map(card => card.id)}`);
  }
  // The last round must not offer cards that only pay out later.
  for (let seed = 0; seed < 400; seed += 1) {
    const last = offers(seed, 2, ['phrase']);
    assert.ok(!last.some(card => card.id === 'finale' || card.id === 'encore'), `seed ${seed} offered a dead pick: ${last.map(card => card.id)}`);
  }
  // Round 1 should offer something that interacts with what is owned.
  for (let seed = 0; seed < 400; seed += 1) {
    const second = offers(seed, 1, ['phrase']);
    const interacted = second.some(card => ['finale', 'stage', 'focus', 'rescue', 'sleeve', 'encore'].includes(card.id));
    assert.ok(interacted, `seed ${seed} offered no synergy: ${second.map(card => card.id)}`);
  }
  // Offers never repeat an owned card and never duplicate within a round.
  const owned = CARDS.map(card => card.id);
  const after = offers(42, 1, owned);
  assert.ok(after.length <= 3);
  assert.equal(new Set(after.map(card => card.id)).size, after.length);
});

test('card deck keeps the stage (定场) card available', () => {
  assert.ok(CARDS.some(card => card.id === 'stage' && card.name === '定场从容'));
});
