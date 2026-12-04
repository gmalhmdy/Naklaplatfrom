PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  uid TEXT PRIMARY KEY,
  email TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'customer' CHECK(role IN ('customer','driver','admin')),
  driver_status TEXT NOT NULL DEFAULT 'none',
  disabled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS driver_applications (
  uid TEXT PRIMARY KEY REFERENCES users(uid),
  license_no TEXT NOT NULL,
  vehicle_no TEXT NOT NULL,
  vehicle TEXT NOT NULL,
  refrigerated INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  rejection_reason TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT,
  reviewed_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES users(uid),
  pickup TEXT NOT NULL,
  dropoff TEXT NOT NULL,
  cargo TEXT NOT NULL,
  vehicle TEXT NOT NULL,
  weight REAL NOT NULL,
  price REAL NOT NULL,
  refrigerated INTEGER NOT NULL DEFAULT 0,
  temperature TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  driver_id TEXT,
  commission REAL NOT NULL DEFAULT 0,
  cancellation_reason TEXT NOT NULL DEFAULT '',
  cancelled_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  accepted_at TEXT,
  loading_at TEXT,
  in_transit_at TEXT,
  delivered_at TEXT
);

CREATE INDEX IF NOT EXISTS orders_status_idx ON orders(status);
CREATE INDEX IF NOT EXISTS orders_customer_idx ON orders(customer_id);
CREATE INDEX IF NOT EXISTS orders_driver_idx ON orders(driver_id);

CREATE TABLE IF NOT EXISTS wallets (
  uid TEXT PRIMARY KEY REFERENCES users(uid),
  balance REAL NOT NULL DEFAULT 0 CHECK(balance >= 0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS wallet_entries (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES users(uid),
  order_id TEXT NOT NULL REFERENCES orders(id),
  type TEXT NOT NULL,
  description TEXT NOT NULL,
  amount REAL NOT NULL,
  balance_after REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS wallet_entries_uid_idx ON wallet_entries(uid, created_at);

CREATE UNIQUE INDEX IF NOT EXISTS wallet_commission_once_per_order ON wallet_entries(order_id) WHERE type='commission';
