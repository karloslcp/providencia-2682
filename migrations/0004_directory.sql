-- Directory: contact details and what each payee does. Logged-in only,
-- like their name; the public site keeps showing just public_label.
ALTER TABLE payees ADD COLUMN phone TEXT;
ALTER TABLE payees ADD COLUMN whatsapp INTEGER NOT NULL DEFAULT 0 CHECK (whatsapp IN (0, 1));
ALTER TABLE payees ADD COLUMN email TEXT;
ALTER TABLE payees ADD COLUMN services TEXT;
