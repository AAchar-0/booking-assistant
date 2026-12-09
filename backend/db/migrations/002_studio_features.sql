-- Studio features: owner role, categories, service media and links, notifications, chat, sign-in codes.

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('CUSTOMER', 'ADMIN', 'OWNER'));
-- Accounts that existed before sign-in codes count as confirmed.
ALTER TABLE users ADD COLUMN email_verified_at TIMESTAMPTZ;
UPDATE users SET email_verified_at = created_at;

CREATE TABLE categories (
  id   INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  icon TEXT NOT NULL DEFAULT 'tag' CHECK (length(icon) <= 20)
);
CREATE UNIQUE INDEX categories_name_lower_idx ON categories (lower(name));

ALTER TABLE services
  ADD COLUMN category_id  INTEGER REFERENCES categories (id) ON DELETE SET NULL,
  ADD COLUMN keywords     TEXT NOT NULL DEFAULT '' CHECK (length(keywords) <= 200),
  ADD COLUMN link_text    TEXT NOT NULL DEFAULT '' CHECK (length(link_text) <= 40),
  ADD COLUMN link_url     TEXT NOT NULL DEFAULT '' CHECK (length(link_url) <= 500),
  ADD COLUMN show_minutes BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN created_by   INTEGER REFERENCES users (id) ON DELETE SET NULL;

-- The person a staff member is: links the calendar to a login. Only that admin sees this calendar (the owner sees all).
ALTER TABLE staff ADD COLUMN user_id INTEGER UNIQUE REFERENCES users (id) ON DELETE SET NULL;

-- Pictures and videos of a service. Pictures and small videos are stored here; a video can also be just a link.
CREATE TABLE service_media (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  service_id   INTEGER NOT NULL REFERENCES services (id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('IMAGE', 'VIDEO', 'VIDEO_LINK')),
  content_type TEXT NOT NULL DEFAULT '',
  data         BYTEA,
  url          TEXT NOT NULL DEFAULT '',
  position     INTEGER NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX service_media_service_idx ON service_media (service_id, position);

CREATE TABLE notifications (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  booking_id INTEGER REFERENCES bookings (id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at    TIMESTAMPTZ
);
CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);

-- One conversation per customer and admin, and per service when it began with "Ask about this service".
CREATE TABLE chat_threads (
  id               INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id      INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  admin_id         INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  service_id       INTEGER REFERENCES services (id) ON DELETE SET NULL,
  customer_read_msg INTEGER NOT NULL DEFAULT 0,   -- id of the last message the customer has seen
  admin_read_msg    INTEGER NOT NULL DEFAULT 0,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX chat_threads_unique_idx ON chat_threads (customer_id, admin_id, COALESCE(service_id, 0));

CREATE TABLE chat_messages (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  thread_id  INTEGER NOT NULL REFERENCES chat_threads (id) ON DELETE CASCADE,
  sender_id  INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  body       TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX chat_messages_thread_idx ON chat_messages (thread_id, id);

-- Six-digit sign-in codes. Only a hash is stored, never the code itself.
CREATE TABLE login_codes (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  code_hash  TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts   INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX login_codes_user_idx ON login_codes (user_id, created_at DESC);
