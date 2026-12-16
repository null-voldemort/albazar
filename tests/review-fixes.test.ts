import test from 'node:test';
import assert from 'node:assert/strict';
import {escapeCsvCell, parseCsv, toCsv} from '../server/src/utils/csv.ts';
import {errorHandler} from '../server/src/middleware/errorHandler.ts';

test('CSV export neutralizes formula cells and import restores the original value', () => {
  const risky = ['=SUM(A1)', '+8801700000000', '-Fresh Mango', '@handle', 'Plain name'];
  for (const value of risky.slice(0, 4)) assert.equal(escapeCsvCell(value).startsWith("'"), true, value);
  const csv = toCsv(['name'], risky.map((name) => ({name})));
  const parsed = parseCsv(csv).map((row) => row.name);
  assert.deepEqual(parsed, risky, 'import must undo the export-side apostrophe guard');
});

test('CSV import keeps a legitimate leading apostrophe that does not guard a formula character', () => {
  const parsed = parseCsv("name\r\n'Tis the season\r\n");
  assert.equal(parsed[0].name, "'Tis the season");
});

test('CSV round trip preserves values that start with an apostrophe before a formula character', () => {
  const values = ["'=SUM(A1)", "'-Pack", "'@name", "'+1", "''=x", "'", "'hello", '=1+1', '-5'];
  const parsed = parseCsv(toCsv(['name'], values.map((name) => ({name})))).map((row) => row.name);
  assert.deepEqual(parsed, values);
  for (const value of values) {
    if (/^'*[=+\-@\t\r]/.test(value)) assert.equal(escapeCsvCell(value).startsWith("'"), true, value);
  }
});

function runHandler(url: string, err: Error) {
  let status = 0;
  let body: any = null;
  const res = {status(code: number) { status = code; return this; }, json(payload: unknown) { body = payload; return this; }};
  errorHandler(err, {originalUrl: url} as any, res as any, (() => undefined) as any);
  return {status, body};
}

test('upload size errors name the correct limit for evidence and image uploads', () => {
  const multerError = Object.assign(new Error('File too large'), {name: 'MulterError', code: 'LIMIT_FILE_SIZE'});
  const evidence = runHandler('/api/account/support/tickets/4/evidence', multerError);
  assert.equal(evidence.status, 413);
  assert.match(evidence.body.error, /10MB/);
  const image = runHandler('/api/seller/products', multerError);
  assert.equal(image.status, 413);
  assert.match(image.body.error, /5MB/);
  assert.doesNotMatch(image.body.error, /Evidence/);
});
