#!/usr/bin/env python3
"""Apply migration 21 to a minimal SQLite schema and verify its timeline indexes."""
from pathlib import Path
import re
import sqlite3

ROOT = Path(__file__).resolve().parents[1]
source = (ROOT / 'server/src/db/migrations/21_identity_timeline_indexes.ts').read_text(encoding='utf-8')
match = re.search(r"sql:\s*`([\s\S]*?)`\s*,", source)
if not match:
    raise SystemExit('Could not extract migration 21 SQL.')

conn = sqlite3.connect(':memory:')
conn.executescript('''
CREATE TABLE admin_logs(id INTEGER PRIMARY KEY, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE orders(id INTEGER PRIMARY KEY, user_id INTEGER, created_at TEXT NOT NULL);
CREATE TABLE order_status_history(id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL, created_at TEXT NOT NULL);
''')
conn.executescript(match.group(1))
indexes = {row[1] for row in conn.execute("PRAGMA index_list('admin_logs')")}
if 'idx_admin_logs_entity_timeline' not in indexes:
    raise SystemExit('Missing admin log timeline index.')
indexes = {row[1] for row in conn.execute("PRAGMA index_list('orders')")}
if 'idx_orders_user_timeline' not in indexes:
    raise SystemExit('Missing customer order timeline index.')
indexes = {row[1] for row in conn.execute("PRAGMA index_list('order_status_history')")}
if 'idx_order_history_timeline' not in indexes:
    raise SystemExit('Missing order-history timeline index.')
print('PASS migration 21 creates all three identity timeline indexes')
