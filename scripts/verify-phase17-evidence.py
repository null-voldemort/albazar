#!/usr/bin/env python3
"""Exercise migration 17's trust-evidence ownership, limits and immutability guards."""
from pathlib import Path
import re
import sqlite3
import uuid

ROOT = Path(__file__).resolve().parents[1]
source = (ROOT / 'server/src/db/migrations/17_private_trust_evidence.ts').read_text()
match = re.search(r"sql:\s*`(.*?)`,\s*\n\s*};", source, re.S)
if not match:
    raise SystemExit('Could not extract migration 17 SQL.')

connection = sqlite3.connect(':memory:')
connection.executescript('''
CREATE TABLE users (id INTEGER PRIMARY KEY, role TEXT NOT NULL, is_blocked INTEGER NOT NULL DEFAULT 0);
CREATE TABLE support_tickets (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, status TEXT NOT NULL);
CREATE TABLE sellers (id INTEGER PRIMARY KEY, status TEXT NOT NULL);
CREATE TABLE order_disputes (id INTEGER PRIMARY KEY, customer_user_id INTEGER NOT NULL, seller_id INTEGER, status TEXT NOT NULL);
INSERT INTO users(id,role,is_blocked) VALUES (1,'customer',0),(2,'admin',0),(3,'staff',0),(4,'customer',0),(5,'admin',1),(6,'customer',1);
INSERT INTO sellers(id,status) VALUES (77,'approved'),(88,'approved'),(99,'suspended');
INSERT INTO support_tickets(id,user_id,status) VALUES (10,1,'open'),(11,1,'closed'),(12,1,'open'),(13,6,'open');
INSERT INTO order_disputes(id,customer_user_id,seller_id,status) VALUES (20,1,77,'open'),(21,1,77,'awaiting_customer'),(22,1,77,'resolved_customer'),(23,1,99,'open');
''')
connection.executescript(match.group(1))

def insert(case_type, case_id, uploader_type, uploader_id, key=None):
    key = key or str(uuid.uuid4())
    return connection.execute('''INSERT INTO trust_evidence_files
      (case_type,case_id,uploader_type,uploader_id,object_key,original_filename,content_type,size_bytes,sha256,expires_at)
      VALUES (?,?,?,?,?,'proof.pdf','application/pdf',128,?,datetime('now','+365 days'))''',
      (case_type,case_id,uploader_type,uploader_id,key,'a'*64)).lastrowid

def must_reject(label, action):
    try:
        action()
        raise AssertionError(f'Expected database guard to reject: {label}')
    except sqlite3.IntegrityError:
        pass

# Correct case owners and authorized trust staff can attach evidence.
customer_file = insert('support_ticket',10,'customer',1)
admin_file = insert('support_ticket',10,'admin',2)
staff_file = insert('order_dispute',20,'admin',3)
seller_file = insert('order_dispute',20,'seller',77)
customer_dispute_file = insert('order_dispute',20,'customer',1)
assert connection.execute('SELECT COUNT(*) FROM trust_evidence_files').fetchone()[0] == 5

# Cross-account, wrong seller, closed-case and blocked staff access are rejected.
must_reject('another customer support ticket', lambda: insert('support_ticket',10,'customer',4))
must_reject('seller attaching to support ticket', lambda: insert('support_ticket',10,'seller',77))
must_reject('customer attaching to closed support ticket', lambda: insert('support_ticket',11,'customer',1))
must_reject('seller attaching to another seller dispute', lambda: insert('order_dispute',20,'seller',88))
must_reject('seller attaching while awaiting customer', lambda: insert('order_dispute',21,'seller',77))
must_reject('customer attaching to resolved dispute', lambda: insert('order_dispute',22,'customer',1))
must_reject('blocked admin attaching evidence', lambda: insert('support_ticket',10,'admin',5))
must_reject('blocked customer attaching evidence', lambda: insert('support_ticket',13,'customer',6))
must_reject('suspended seller attaching evidence', lambda: insert('order_dispute',23,'seller',99))

# The per-case limit counts active files and prevents the ninth attachment.
for _ in range(8):
    insert('support_ticket',12,'customer',1)
must_reject('ninth active file', lambda: insert('support_ticket',12,'customer',1))
row_id = connection.execute("SELECT id FROM trust_evidence_files WHERE case_type='support_ticket' AND case_id=12 ORDER BY id LIMIT 1").fetchone()[0]
connection.execute("UPDATE trust_evidence_files SET status='expired', expired_at=datetime('now') WHERE id=?", (row_id,))
insert('support_ticket',12,'customer',1)

# Evidence metadata is immutable, only the retention transition is allowed,
# and the audit row itself cannot be hard-deleted.
must_reject('object key mutation', lambda: connection.execute("UPDATE trust_evidence_files SET object_key=? WHERE id=?", (str(uuid.uuid4()), customer_file)))
connection.execute("UPDATE trust_evidence_files SET status='expired', expired_at=datetime('now') WHERE id=?", (customer_file,))
must_reject('hard delete', lambda: connection.execute('DELETE FROM trust_evidence_files WHERE id=?', (customer_file,)))

assert connection.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
print('PASS: migration 17 validates case ownership, staff status, seller scope, closure state, eight-file cap, immutable metadata, expiry transition, and audit retention.')
