-- Read-only. Never return the key, verifier, owner, or password data.
SELECT CASE
  WHEN NOT EXISTS (SELECT 1 FROM admin_owner WHERE id = 1 AND password_hash IS NOT NULL)
    THEN 'setup_required'
  WHEN EXISTS (SELECT 1 FROM admission_settings WHERE id = 1 AND recovery_key = 'used')
    THEN 'used'
  WHEN EXISTS (SELECT 1 FROM admission_settings WHERE id = 1
               AND length(recovery_key) = 64 AND recovery_key NOT GLOB '*[^0-9a-f]*')
    THEN 'verifier_present'
  ELSE 'registration_required'
END AS recovery_status;
