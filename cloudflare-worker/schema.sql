PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
 uid TEXT PRIMARY KEY, email TEXT NOT NULL DEFAULT '', name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
 role TEXT NOT NULL DEFAULT 'customer' CHECK(role IN ('customer','driver','admin')),
 driver_status TEXT NOT NULL DEFAULT 'none', disabled INTEGER NOT NULL DEFAULT 0,
 latitude REAL CHECK(latitude IS NULL OR latitude BETWEEN -90 AND 90),
 longitude REAL CHECK(longitude IS NULL OR longitude BETWEEN -180 AND 180),
 location_updated_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS driver_applications (
 uid TEXT PRIMARY KEY REFERENCES users(uid), license_no TEXT NOT NULL, vehicle_no TEXT NOT NULL, vehicle TEXT NOT NULL,
 refrigerated INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending', rejection_reason TEXT NOT NULL DEFAULT '',
 reviewed_by TEXT, reviewed_at TEXT, updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS orders (
 id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES users(uid), pickup TEXT NOT NULL, dropoff TEXT NOT NULL,
 cargo TEXT NOT NULL, vehicle TEXT NOT NULL, weight REAL NOT NULL, price REAL NOT NULL,
 refrigerated INTEGER NOT NULL DEFAULT 0, temperature TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '',
 pickup_latitude REAL CHECK(pickup_latitude IS NULL OR pickup_latitude BETWEEN -90 AND 90),
 pickup_longitude REAL CHECK(pickup_longitude IS NULL OR pickup_longitude BETWEEN -180 AND 180),
 dropoff_latitude REAL CHECK(dropoff_latitude IS NULL OR dropoff_latitude BETWEEN -90 AND 90),
 dropoff_longitude REAL CHECK(dropoff_longitude IS NULL OR dropoff_longitude BETWEEN -180 AND 180),
 status TEXT NOT NULL DEFAULT 'open', driver_id TEXT, commission REAL NOT NULL DEFAULT 0,
 cancellation_reason TEXT NOT NULL DEFAULT '', cancelled_by TEXT,
 created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 accepted_at TEXT, loading_at TEXT, in_transit_at TEXT, delivered_at TEXT
);
CREATE INDEX IF NOT EXISTS orders_status_idx ON orders(status);
CREATE INDEX IF NOT EXISTS orders_customer_idx ON orders(customer_id);
CREATE INDEX IF NOT EXISTS orders_driver_idx ON orders(driver_id);
CREATE INDEX IF NOT EXISTS users_driver_location_idx ON users(role, driver_status, latitude, longitude, location_updated_at);
CREATE TABLE IF NOT EXISTS wallets (uid TEXT PRIMARY KEY REFERENCES users(uid), balance REAL NOT NULL DEFAULT 0 CHECK(balance >= 0), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS wallet_entries (id TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES users(uid), order_id TEXT NOT NULL REFERENCES orders(id), type TEXT NOT NULL, description TEXT NOT NULL, amount REAL NOT NULL, balance_after REAL NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS wallet_funding (id TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES users(uid), admin_uid TEXT NOT NULL REFERENCES users(uid), amount REAL NOT NULL CHECK(amount > 0), note TEXT NOT NULL DEFAULT '', balance_after REAL NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS wallet_funding_uid_idx ON wallet_funding(uid, created_at);
CREATE INDEX IF NOT EXISTS wallet_entries_uid_idx ON wallet_entries(uid, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS wallet_commission_once_per_order ON wallet_entries(order_id) WHERE type='commission';
CREATE TRIGGER IF NOT EXISTS collect_commission_on_order_accept AFTER UPDATE OF status ON orders WHEN OLD.status='open' AND NEW.status='accepted'
BEGIN
 SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM wallets WHERE uid=NEW.driver_id AND balance>=NEW.commission) THEN RAISE(ABORT, 'رصيد المحفظة لا يكفي لدفع العمولة') END;
 UPDATE wallets SET balance=balance-NEW.commission, updated_at=datetime('now') WHERE uid=NEW.driver_id AND balance>=NEW.commission;
 INSERT INTO wallet_entries(id,uid,order_id,type,description,amount,balance_after)
 SELECT lower(hex(randomblob(16))),NEW.driver_id,NEW.id,'commission','عمولة قبول طلب نقل',-NEW.commission,balance FROM wallets WHERE uid=NEW.driver_id;
END;
CREATE TABLE IF NOT EXISTS driver_review_guard (uid TEXT PRIMARY KEY REFERENCES driver_applications(uid), review_token TEXT NOT NULL);
