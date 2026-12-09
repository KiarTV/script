-- Sync compares a macro's content hash with the newest version's; keep that hash on the
-- macro row so one query gives it. Null = no version written yet (push again).
alter table public.macros add column latest_hash text;
