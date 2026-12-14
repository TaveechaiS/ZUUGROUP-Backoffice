-- TASK-313: roles from the project book. Data only; no table changes.
INSERT INTO "roles" ("id", "name") VALUES
  ('SUPERVISOR', 'Supervisor'),
  ('CEO', 'CEO')
ON CONFLICT ("id") DO NOTHING;
