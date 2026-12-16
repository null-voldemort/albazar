#!/usr/bin/env python3
"""Isolated SQLite verification for migration 15 without requiring Node native modules."""
from pathlib import Path
import re
import sqlite3

ROOT = Path(__file__).resolve().parents[1]
source = (ROOT / 'server/src/db/migrations/15_notification_preference_delivery_and_suppression.ts').read_text()
match = re.search(r"sql:\s*`(.*?)`,\s*\n\s*};", source, re.S)
if not match:
    raise SystemExit('Could not extract migration 15 SQL.')

connection = sqlite3.connect(':memory:')
connection.execute('PRAGMA foreign_keys=ON')
connection.executescript('''
CREATE TABLE users(id INTEGER PRIMARY KEY);
CREATE TABLE notification_outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel TEXT NOT NULL CHECK (channel IN ('email','sms')),
  recipient TEXT NOT NULL CHECK (length(recipient) BETWEEN 3 AND 254),
  subject TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 5000),
  template_code TEXT NOT NULL DEFAULT 'generic',
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','sent','failed','not_configured')),
  idempotency_key TEXT NOT NULL UNIQUE CHECK (length(idempotency_key) BETWEEN 12 AND 180),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 12),
  provider_reference TEXT NOT NULL DEFAULT '',
  last_error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  sent_at TEXT
);
CREATE INDEX idx_notification_outbox_status_date ON notification_outbox(status, created_at, id);
CREATE TRIGGER trg_notification_identity_immutable BEFORE UPDATE ON notification_outbox
BEGIN SELECT RAISE(ABORT, 'immutable'); END;
CREATE TRIGGER trg_notification_terminal_status BEFORE UPDATE OF status ON notification_outbox
BEGIN SELECT RAISE(ABORT, 'terminal'); END;
CREATE TRIGGER trg_notification_no_delete BEFORE DELETE ON notification_outbox
BEGIN SELECT RAISE(ABORT, 'no delete'); END;
INSERT INTO notification_outbox(id,channel,recipient,message,idempotency_key,status)
VALUES (1,'email','customer@example.com','Queued message','legacy-queue-key-001','queued'),
       (2,'sms','01234567890','Already sent','legacy-sent-key-001','sent');
''')
connection.executescript(match.group(1))

rows = connection.execute('SELECT id,status,preference_user_id,preference_purpose FROM notification_outbox ORDER BY id').fetchall()
assert rows == [(1, 'suppressed', None, None), (2, 'sent', None, None)], rows
connection.execute("UPDATE notification_outbox SET last_error='opt-out' WHERE id=1")
try:
    connection.execute("UPDATE notification_outbox SET status='queued' WHERE id=1")
    raise AssertionError('suppressed state was not terminal')
except sqlite3.IntegrityError:
    pass
try:
    connection.execute("INSERT INTO notification_outbox(channel,recipient,message,idempotency_key,status) VALUES ('email','x@example.com','bad','invalid-status-key','unknown')")
    raise AssertionError('invalid status was accepted')
except sqlite3.IntegrityError:
    pass
assert connection.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
assert not connection.execute('PRAGMA foreign_key_check').fetchall()
print('PASS: legacy outbox rows preserved; pending legacy rows safely suppressed; suppressed state is terminal; constraints and SQLite integrity pass.')
