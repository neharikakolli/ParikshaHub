ALTER TABLE simulator.deliveries
ADD COLUMN IF NOT EXISTS available_at timestamptz;
UPDATE simulator.deliveries
SET available_at = created_at
WHERE available_at IS NULL;