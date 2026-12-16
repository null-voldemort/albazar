import re, sqlite3, pathlib, json
root=pathlib.Path(__file__).resolve().parents[1]
p=root/'server/src/db/migrations/13_marketplace_engagement_wishlist_qa_alerts_and_preferences.ts'
s=p.read_text()
start=s.index('    id: 13,')
sub=s[start:]
m=re.search(r"sql:\s*`(.*?)`\s*,\s*\}\s*;", sub, re.S)
if not m: raise SystemExit('migration SQL not found')
sql=m.group(1)
con=sqlite3.connect(':memory:')
con.execute('PRAGMA foreign_keys=ON')
con.executescript('''
CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT NOT NULL DEFAULT '',email TEXT,phone TEXT,is_blocked INTEGER NOT NULL DEFAULT 0);
CREATE TABLE sellers(id INTEGER PRIMARY KEY,status TEXT NOT NULL,is_blocked INTEGER NOT NULL DEFAULT 0);
CREATE TABLE shops(id INTEGER PRIMARY KEY,name TEXT NOT NULL,status TEXT NOT NULL,seller_id INTEGER REFERENCES sellers(id));
CREATE TABLE products(id INTEGER PRIMARY KEY,name TEXT NOT NULL,slug TEXT NOT NULL,price REAL NOT NULL,discount_price REAL,stock_quantity INTEGER NOT NULL,is_active INTEGER NOT NULL,shop_id INTEGER REFERENCES shops(id));
CREATE TABLE background_jobs(id INTEGER PRIMARY KEY AUTOINCREMENT,queue_name TEXT,job_type TEXT,payload_json TEXT,status TEXT,priority INTEGER,run_after TEXT,attempts INTEGER,max_attempts INTEGER,idempotency_key TEXT UNIQUE);
''')
con.executescript(sql)
con.execute("INSERT INTO users(id,name,email,phone) VALUES(1,'Customer','cust@example.test','01700000000')")
con.execute("INSERT INTO sellers(id,status,is_blocked) VALUES(1,'approved',0)")
con.execute("INSERT INTO shops(id,name,status,seller_id) VALUES(1,'Shop','active',1)")
con.execute("INSERT INTO products(id,name,slug,price,discount_price,stock_quantity,is_active,shop_id) VALUES(1,'Test product','test-product',100,NULL,0,1,1)")
# questions policy + daily cap
for i in range(5):
    con.execute("INSERT INTO product_questions(product_id,shop_id,seller_id,user_id,question_text) VALUES(1,1,1,1,?)", ('Question number '+str(i)+' enough length?',))
try:
    con.execute("INSERT INTO product_questions(product_id,shop_id,seller_id,user_id,question_text) VALUES(1,1,1,1,'One more long enough question?')")
    raise AssertionError('daily question limit not enforced')
except sqlite3.IntegrityError: pass
con.execute("UPDATE settings SET value='1' WHERE key='questions_per_customer_daily'")
# reports need product_reviews table for only target validation not SQL trigger. no.
con.execute("UPDATE settings SET value='1' WHERE key='abuse_reports_per_customer_daily'")
con.execute("INSERT INTO marketplace_abuse_reports(reporter_user_id,target_type,target_id,reason_code,details) VALUES(1,'product',1,'spam','')")
try:
    con.execute("INSERT INTO marketplace_abuse_reports(reporter_user_id,target_type,target_id,reason_code,details) VALUES(1,'product',2,'spam','')")
    raise AssertionError('daily report limit not enforced')
except sqlite3.IntegrityError: pass
# wishlist cap
con.execute("UPDATE settings SET value='1' WHERE key='wishlist_items_per_customer'")
con.execute('INSERT INTO customer_wishlist_items(user_id,product_id) VALUES(1,1)')
try:
    con.execute('INSERT INTO customer_wishlist_items(user_id,product_id) VALUES(1,2)')
    raise AssertionError('wishlist cap not enforced')
except sqlite3.IntegrityError: pass
# saved carts cap
con.execute("UPDATE settings SET value='1' WHERE key='saved_carts_per_customer'")
con.execute("INSERT INTO customer_saved_carts(user_id,title,item_count) VALUES(1,'First cart',0)")
try:
    con.execute("INSERT INTO customer_saved_carts(user_id,title,item_count) VALUES(1,'Second cart',0)")
    raise AssertionError('saved cart cap not enforced')
except sqlite3.IntegrityError: pass
# alerts cap
con.execute("UPDATE settings SET value='1' WHERE key='product_alerts_per_customer'")
con.execute("INSERT INTO customer_product_alerts(user_id,product_id,alert_type,target_price_minor) VALUES(1,1,'price_below',9000)")
# create second product
con.execute("INSERT INTO products(id,name,slug,price,discount_price,stock_quantity,is_active,shop_id) VALUES(2,'Test product 2','test-product-2',100,NULL,0,1,1)")
try:
    con.execute("INSERT INTO customer_product_alerts(user_id,product_id,alert_type,target_price_minor) VALUES(1,2,'price_below',9000)")
    raise AssertionError('alert cap not enforced')
except sqlite3.IntegrityError: pass
# policy disable checks
con.execute("UPDATE settings SET value='false' WHERE key='wishlists_enabled'")
try:
    con.execute('INSERT INTO customer_wishlist_items(user_id,product_id) VALUES(1,2)')
    raise AssertionError('wishlist disable not enforced')
except sqlite3.IntegrityError: pass
# alert scan trigger
before=con.execute('SELECT COUNT(*) FROM background_jobs').fetchone()[0]
con.execute('UPDATE products SET stock_quantity=7 WHERE id=1')
after=con.execute('SELECT COUNT(*) FROM background_jobs').fetchone()[0]
assert after==before+1, (before,after)
assert con.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
assert con.execute('PRAGMA foreign_key_check').fetchall()==[]
print(json.dumps({'migration':'13','tests':['daily question cap','daily abuse-report cap','wishlist count cap and disabled policy','saved-cart cap','active product-alert cap','stock-change job enqueue','integrity_check','foreign_key_check'],'background_jobs':after},indent=2))
