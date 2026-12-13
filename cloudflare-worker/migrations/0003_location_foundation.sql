-- Additive location foundation; NULL means no location was shared.
ALTER TABLE users ADD COLUMN latitude REAL CHECK(latitude IS NULL OR latitude BETWEEN -90 AND 90);
ALTER TABLE users ADD COLUMN longitude REAL CHECK(longitude IS NULL OR longitude BETWEEN -180 AND 180);
ALTER TABLE users ADD COLUMN location_updated_at TEXT;
ALTER TABLE orders ADD COLUMN pickup_latitude REAL CHECK(pickup_latitude IS NULL OR pickup_latitude BETWEEN -90 AND 90);
ALTER TABLE orders ADD COLUMN pickup_longitude REAL CHECK(pickup_longitude IS NULL OR pickup_longitude BETWEEN -180 AND 180);
ALTER TABLE orders ADD COLUMN dropoff_latitude REAL CHECK(dropoff_latitude IS NULL OR dropoff_latitude BETWEEN -90 AND 90);
ALTER TABLE orders ADD COLUMN dropoff_longitude REAL CHECK(dropoff_longitude IS NULL OR dropoff_longitude BETWEEN -180 AND 180);
CREATE INDEX IF NOT EXISTS users_driver_location_idx ON users(role, driver_status, latitude, longitude, location_updated_at);
