const path = require('node:path');
const fs = require('node:fs');
const Database = require('better-sqlite3');

const root = process.cwd();
const dbPath = process.env.DB_PATH ? path.resolve(root, process.env.DB_PATH) : path.join(root, 'data', 'albazar.db');
if (!fs.existsSync(dbPath)) {
  console.error(`Database not found: ${dbPath}`);
  console.error('Set DB_PATH to a local copy of the database you want to inspect.');
  process.exit(2);
}
const db = new Database(dbPath, {readonly: true, fileMustExist: true});
try {
  const checks = [
    ['active newest catalogue', 'SELECT id FROM products WHERE is_active = 1 ORDER BY created_at DESC, id DESC LIMIT 50', []],
    ['active popular catalogue', 'SELECT id FROM products WHERE is_active = 1 ORDER BY sales_count DESC, id DESC LIMIT 50', []],
    ['shop newest catalogue', 'SELECT id FROM products WHERE shop_id = ? AND is_active = 1 ORDER BY created_at DESC, id DESC LIMIT 50', [1]],
    ['customer order timeline', 'SELECT id FROM orders WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 50', [1]],
    ['order status timeline', 'SELECT id FROM orders WHERE status = ? ORDER BY created_at DESC, id DESC LIMIT 50', ['pending']],
  ];
  const results = checks.map(([name, sql, params]) => ({
    name,
    plan: db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params),
  }));
  console.log(JSON.stringify({database: dbPath, inspectedAt: new Date().toISOString(), results}, null, 2));
} finally {
  db.close();
}
