#!/usr/bin/env python3
"""Apply Phase 23's real migration SQL to SQLite and verify worker invariants."""
from pathlib import Path
import re
import sqlite3

root = Path(__file__).resolve().parents[1]
source = (root / 'server/src/db/migrations/22_worker_heartbeats_and_operations_readiness.ts').read_text(encoding='utf-8')
match = re.search(r"sql:\s*`([\s\S]*?)`\s*,", source)
if not match:
    raise SystemExit('Could not extract migration 22 SQL.')

connection = sqlite3.connect(':memory:')
connection.executescript(match.group(1))
jobs_source = (root / 'server/src/services/jobs.ts').read_text(encoding='utf-8')
heartbeat_match = re.search(r"function persistWorkerHeartbeat[\s\S]*?db\.prepare\(`([\s\S]*?)`\)\.run", jobs_source)
if not heartbeat_match:
    raise SystemExit('Could not extract the worker heartbeat upsert from jobs.ts.')
heartbeat_sql = heartbeat_match.group(1)
worker_id = 'host-a:123:abc-def'
params = (worker_id, 'host-a', 123, 'running', 1, 77, 77, '', 'running')
connection.execute(heartbeat_sql, params)
row = connection.execute('SELECT state,active_jobs,last_job_id,last_job_at FROM background_worker_instances').fetchone()
if row[:3] != ('running', 1, 77) or not row[3]:
    raise SystemExit(f'Unexpected worker initial state: {row!r}')
connection.execute("UPDATE background_worker_instances SET last_job_at=datetime('now','-1 hour') WHERE worker_id=?", (worker_id,))
first_job_at = connection.execute('SELECT last_job_at FROM background_worker_instances').fetchone()[0]

# A heartbeat for the same job must not falsify the last-job timestamp.
connection.execute(heartbeat_sql, (worker_id, 'host-a', 123, 'running', 0, 77, 77, '', 'running'))
if connection.execute('SELECT last_job_at FROM background_worker_instances').fetchone()[0] != first_job_at:
    raise SystemExit('A routine worker heartbeat incorrectly changed last_job_at.')

connection.execute(heartbeat_sql, (worker_id, 'host-a', 123, 'draining', 0, 77, 77, '', 'draining'))
if connection.execute('SELECT state,active_jobs FROM background_worker_instances').fetchone() != ('draining', 0):
    raise SystemExit('Worker draining transition failed.')

connection.execute(heartbeat_sql, (worker_id, 'host-a', 123, 'stopped', 0, 77, 77, '', 'stopped'))
if connection.execute('SELECT state,stopped_at IS NOT NULL FROM background_worker_instances').fetchone() != ('stopped', 1):
    raise SystemExit('Worker stopped transition failed.')

try:
    connection.execute("UPDATE background_worker_instances SET hostname='spoofed' WHERE worker_id='host-a:123:abc-def'")
except sqlite3.IntegrityError:
    pass
else:
    raise SystemExit('Worker identity immutability trigger did not reject a hostname change.')

for invalid in ('paused', 'crashed', ''):
    try:
        connection.execute("""INSERT INTO background_worker_instances
        (worker_id,hostname,process_id,state) VALUES (?,?,?,?)""", (f'invalid:{invalid or "empty"}', 'host-b', 124, invalid))
    except sqlite3.IntegrityError:
        continue
    raise SystemExit(f'Invalid worker state was accepted: {invalid!r}')

indexes = {row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='index'")}
for required in ('idx_worker_instances_heartbeat', 'idx_worker_instances_state_heartbeat'):
    if required not in indexes:
        raise SystemExit(f'Missing worker index: {required}')

connection.executescript(match.group(1))
if connection.execute('SELECT COUNT(*) FROM background_worker_instances').fetchone()[0] != 1:
    raise SystemExit('Migration re-run changed existing worker records.')

print('PASS migration 22 creates the worker registry and indexes')
print('PASS actual worker heartbeat SQL preserves last-job timestamp and lifecycle states')
print('PASS worker identity fields are immutable')
print('PASS invalid worker states are rejected')
print('PASS migration re-run preserves existing worker records')
