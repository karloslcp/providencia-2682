-- Notifications on the phone ("avisos"): one row per phone or browser where
-- someone turned them on. The endpoint is the push service's address for that
-- phone; p256dh and auth are its keys to encrypt the messages. Who gets them
-- is decided when sending (whoever can record that day), not here.
CREATE TABLE push_subscriptions (
  id            INTEGER PRIMARY KEY,
  email         TEXT    NOT NULL,
  endpoint      TEXT    NOT NULL UNIQUE,
  p256dh        TEXT    NOT NULL,
  auth          TEXT    NOT NULL,
  user_agent    TEXT,
  created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_sent_at  TEXT,
  last_error    TEXT
);
CREATE INDEX push_subscriptions_email ON push_subscriptions (email);

-- Which bill reminders went out on which day, so a second run of the
-- morning job never repeats them.
CREATE TABLE push_sent (
  sent_on       TEXT    NOT NULL,
  recurring_id  INTEGER NOT NULL REFERENCES recurring_expenses (id),
  due_on        TEXT    NOT NULL,
  PRIMARY KEY (sent_on, recurring_id, due_on)
);
