-- Neighbours' fee reminders (15th, 20th, 25th and last day of the month):
-- which apartments got one on which day, so a second run of the morning job
-- never repeats them.
CREATE TABLE fee_reminders_sent (
  sent_on       TEXT    NOT NULL,
  apartment_id  INTEGER NOT NULL REFERENCES apartments (id),
  PRIMARY KEY (sent_on, apartment_id)
);
