#!/usr/bin/env python3
"""Isolated SQLite verification for migration 16 without Node native modules."""
from pathlib import Path
import re
import sqlite3

ROOT = Path(__file__).resolve().parents[1]
source = (ROOT / 'server/src/db/migrations/16_financial_identity_guards.ts').read_text()
match = re.search(r"sql:\s*`(.*?)`,\s*\n\s*};", source, re.S)
if not match:
    raise SystemExit('Could not extract migration 16 SQL.')

connection = sqlite3.connect(':memory:')
connection.execute('PRAGMA foreign_keys=ON')
connection.executescript('''
CREATE TABLE orders (
  id INTEGER PRIMARY KEY, subtotal REAL DEFAULT 0, discount_amount REAL DEFAULT 0,
  tax_amount REAL DEFAULT 0, delivery_charge REAL DEFAULT 0, service_fee REAL DEFAULT 0,
  total_amount REAL DEFAULT 0, platform_commission REAL DEFAULT 0, seller_net_amount REAL DEFAULT 0,
  subtotal_minor INTEGER DEFAULT 0, discount_amount_minor INTEGER DEFAULT 0,
  tax_amount_minor INTEGER DEFAULT 0, delivery_charge_minor INTEGER DEFAULT 0,
  service_fee_minor INTEGER DEFAULT 0, total_amount_minor INTEGER DEFAULT 0,
  platform_commission_minor INTEGER DEFAULT 0, seller_net_amount_minor INTEGER DEFAULT 0,
  payment_method TEXT, currency_code TEXT, shop_id INTEGER, user_id INTEGER, order_note TEXT DEFAULT ''
);
CREATE TABLE order_items (
  id INTEGER PRIMARY KEY, order_id INTEGER, shop_id INTEGER, product_id INTEGER,
  product_name TEXT, product_sku TEXT, product_unit TEXT, unit_price REAL,
  quantity INTEGER, line_total REAL
);
CREATE TABLE payment_intents (id INTEGER PRIMARY KEY, order_id INTEGER, status TEXT, amount_minor INTEGER);
CREATE TABLE financial_journals (
  id INTEGER PRIMARY KEY, source_type TEXT, source_id TEXT, journal_type TEXT, status TEXT
);
CREATE TABLE seller_payout_requests (
  id INTEGER PRIMARY KEY, seller_id INTEGER, shop_id INTEGER, currency_code TEXT,
  amount_minor INTEGER, status TEXT
);
CREATE TABLE financial_entries (
  id INTEGER PRIMARY KEY, journal_id INTEGER, account_id INTEGER, debit_minor INTEGER,
  credit_minor INTEGER, seller_id INTEGER, shop_id INTEGER, currency_code TEXT
);
CREATE TABLE financial_accounts (id INTEGER PRIMARY KEY, code TEXT);
''')
connection.executescript(match.group(1))

connection.execute("INSERT INTO orders(id,subtotal,total_amount,payment_method) VALUES(1,100,100,'Bank Transfer')")
connection.execute("INSERT INTO order_items(id,order_id,shop_id,product_name,unit_price,quantity,line_total) VALUES(1,1,2,'Initial item',100,1,100)")
connection.execute("INSERT INTO payment_intents(order_id,status,amount_minor) VALUES(1,'awaiting_reference',10000)")

blocked = [
    "DELETE FROM order_items WHERE id=1",
    "UPDATE orders SET total_amount=120 WHERE id=1",
    "UPDATE orders SET payment_method='Cash on Delivery' WHERE id=1",
    "UPDATE order_items SET line_total=120 WHERE id=1",
    "INSERT INTO order_items(order_id,product_name,unit_price,quantity,line_total) VALUES(1,'Extra item',20,1,20)",
]
for statement in blocked:
    try:
        connection.execute(statement)
        raise AssertionError(f'Financial identity guard did not block: {statement}')
    except sqlite3.IntegrityError:
        pass
connection.execute("UPDATE orders SET order_note='Leave at reception' WHERE id=1")
assert connection.execute('SELECT order_note FROM orders WHERE id=1').fetchone()[0] == 'Leave at reception'

# Exercise the exact payout-reservation reconciliation query from finance.ts.
connection.execute("INSERT INTO financial_accounts(id,code) VALUES(1,'2000')")
connection.execute("INSERT INTO financial_journals(id,source_type,source_id,journal_type,status) VALUES(1,'order','9','order_delivery','posted')")
connection.execute("INSERT INTO financial_entries(id,journal_id,account_id,debit_minor,credit_minor,seller_id,shop_id,currency_code) VALUES(1,1,1,0,10000,7,8,'BDT')")
connection.execute("INSERT INTO seller_payout_requests(id,seller_id,shop_id,currency_code,amount_minor,status) VALUES(1,7,8,'BDT',7000,'requested')")
query = '''
SELECT COUNT(*) AS c FROM (
  SELECT p.seller_id, p.shop_id, p.currency_code, SUM(p.amount_minor) AS reserved_minor,
    COALESCE((SELECT SUM(e.credit_minor - e.debit_minor)
      FROM financial_entries e
      JOIN financial_accounts a ON a.id = e.account_id
      JOIN financial_journals j ON j.id = e.journal_id
      WHERE a.code = '2000' AND j.status = 'posted'
        AND e.seller_id = p.seller_id AND e.shop_id = p.shop_id AND e.currency_code = p.currency_code), 0) AS payable_minor
  FROM seller_payout_requests p
  WHERE p.status IN ('requested','approved')
  GROUP BY p.seller_id, p.shop_id, p.currency_code
  HAVING SUM(p.amount_minor) > payable_minor
)
'''
assert connection.execute(query).fetchone()[0] == 0
connection.execute("UPDATE seller_payout_requests SET amount_minor=11000 WHERE id=1")
assert connection.execute(query).fetchone()[0] == 1

assert connection.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
assert connection.execute('PRAGMA foreign_key_check').fetchall() == []
print('PASS: migration 16 blocks financial/item mutations, permits note edits, and payout reservation reconciliation detects over-reservation.')
