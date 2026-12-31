import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plural } from '../src/lib/plural.ts';

test('a count takes the word that goes with it', () => {
  assert.equal(plural(0, 'cotação', 'cotações'), '0 cotações');
  assert.equal(plural(1, 'cotação', 'cotações'), '1 cotação');
  assert.equal(plural(2, 'cotação', 'cotações'), '2 cotações');
  assert.equal(plural(1200, 'pessoa', 'pessoas'), '1.200 pessoas');
});
