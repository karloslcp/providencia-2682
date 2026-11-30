-- When each substitution was granted, to the second. Substitutions run by
-- whole days, so without it a substitution revoked and granted again the same
-- day would let the substitute change what they recorded in the first one.
ALTER TABLE substitutes ADD COLUMN granted_at TEXT;

-- Existing ones: the moment the change log recorded the grant.
UPDATE substitutes
   SET granted_at = (SELECT min(a.at) FROM audit_log a
                      WHERE a.entity = 'substitutes' AND a.action = 'create' AND a.entity_id = CAST(substitutes.id AS TEXT))
 WHERE granted_at IS NULL;
