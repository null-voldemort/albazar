#!/usr/bin/env python3
"""Execute Phase 18's real SQLite migration SQL against an isolated database."""
from pathlib import Path
import re
import sqlite3

root = Path(__file__).resolve().parents[1]
source = (root / 'server/src/db/migrations/18_platform_runtime_controls.ts').read_text(encoding='utf-8')
match = re.search(r"sql:\s*`([\s\S]*?)`\s*,", source)
if not match:
    raise SystemExit('Could not locate migration SQL in migration 18.')

connection = sqlite3.connect(':memory:')
connection.execute("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT (datetime('now'))) ")
connection.executescript(match.group(1))
rows = dict(connection.execute('SELECT key, value FROM settings').fetchall())
expected = {
    'platform_maintenance_enabled': 'false',
    'platform_maintenance_message': 'The marketplace is temporarily in read-only maintenance mode. Please try again shortly.',
    'customer_registration_enabled': 'true',
}
for key, value in expected.items():
    if rows.get(key) != value:
        raise SystemExit(f'Migration default mismatch for {key}: {rows.get(key)!r}')

# Idempotency: reapplying the migration must not overwrite an administrator's chosen value.
connection.execute("UPDATE settings SET value='true' WHERE key='platform_maintenance_enabled'")
connection.executescript(match.group(1))
if connection.execute("SELECT value FROM settings WHERE key='platform_maintenance_enabled'").fetchone()[0] != 'true':
    raise SystemExit('Migration is not idempotent; existing runtime configuration was overwritten.')

print('PASS migration 18 creates runtime controls with safe defaults')
print('PASS migration 18 preserves existing administrator configuration on re-run')
