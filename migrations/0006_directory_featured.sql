-- Directorio: who shows under "Frecuentes"; everyone else is folded under
-- "Otros". Admins change it in each contact's "Editar".
ALTER TABLE payees ADD COLUMN featured INTEGER NOT NULL DEFAULT 0 CHECK (featured IN (0, 1));

-- A sensible start: anyone with an active recurring bill, paid 3 or more
-- times, or with a phone number already entered.
UPDATE payees
   SET featured = 1
 WHERE id IN (SELECT payee_id FROM recurring_expenses WHERE active = 1)
    OR id IN (SELECT payee_id FROM expenses WHERE voided_at IS NULL GROUP BY payee_id HAVING count(*) >= 3)
    OR phone IS NOT NULL;
