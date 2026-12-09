-- Captions for pictures and videos, and a key that stops the same reminder being sent twice.
ALTER TABLE service_media ADD COLUMN description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 200);
ALTER TABLE notifications ADD COLUMN dedupe_key TEXT;
CREATE UNIQUE INDEX notifications_dedupe_idx ON notifications (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
