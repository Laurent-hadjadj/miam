'use strict';

/**
 * Tests de modules.js : analyse de `MIAM_MODULES` (CAS seul par défaut, privacyIDEA en option,
 * jamais sans CAS).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseModules, KNOWN_MODULES } = require('../modules');

test('MIAM_MODULES absent ou vide : CAS seul (comportement de la 1.x)', () => {
  assert.deepEqual(parseModules(undefined), ['cas']);
  assert.deepEqual(parseModules(''), ['cas']);
  assert.deepEqual(parseModules('   '), ['cas']);
});

test('MIAM_MODULES : casse, espaces et doublons sont ignorés, ordre canonique', () => {
  assert.deepEqual(parseModules('cas'), ['cas']);
  assert.deepEqual(parseModules(' CAS , PrivacyIDEA '), ['cas', 'privacyidea']);
  assert.deepEqual(parseModules('privacyidea,cas,cas'), ['cas', 'privacyidea']);
  assert.deepEqual(parseModules('cas,,'), ['cas']);
});

test('MIAM_MODULES : un module inconnu est refusé et nommé', () => {
  assert.throws(() => parseModules('cas,radius'), /module inconnu : radius/);
  assert.throws(() => parseModules('cas,radius,ldap'), /radius, ldap/);
});

test('MIAM_MODULES : privacyIDEA sans CAS est refusé', () => {
  assert.throws(() => parseModules('privacyidea'), /doit contenir "cas"/);
  assert.throws(() => parseModules(','), /doit contenir "cas"/);
});

test('les modules connus sont cas et privacyidea', () => {
  assert.deepEqual(KNOWN_MODULES, ['cas', 'privacyidea']);
});
