-- Add optimistic concurrency version on orders and idempotency key on status events
ALTER TABLE orders ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE order_status_events ADD COLUMN client_request_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_order_status_events_req
  ON order_status_events(order_id, client_request_id)
  WHERE client_request_id IS NOT NULL;
