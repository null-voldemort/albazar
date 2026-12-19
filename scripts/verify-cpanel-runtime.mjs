#!/usr/bin/env node
/**
 * Run inside the selected cPanel Node.js application environment after NPM Install.
 * This verifies the exact native add-ons needed by the production backend.
 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';

const require = createRequire(new URL('../package.json', import.meta.url));

try {
  const BetterSqlite3 = require('better-sqlite3');
  const db = new BetterSqlite3(':memory:');
  try {
    const result = db.prepare('SELECT 7 * 6 AS answer').get();
    assert.equal(result.answer, 42);
    console.log('PASS better-sqlite3 native binding');
  } finally {
    db.close();
  }

  const bcrypt = require('bcrypt');
  const secret = 'AlBazar-cPanel-native-runtime-check';
  const hash = bcrypt.hashSync(secret, 4);
  assert.equal(bcrypt.compareSync(secret, hash), true);
  assert.equal(bcrypt.compareSync(`${secret}-wrong`, hash), false);
  console.log('PASS bcrypt native binding');

  console.log(`Native runtime checks passed on Node.js ${process.versions.node} (${process.platform}/${process.arch}).`);
} catch (error) {
  console.error('Native runtime check failed. The application must not be started until the native dependencies load correctly.');
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
