-- ME2U V2 migration 9 (Stage 3 audit). OPTIONAL and SMALL. NOT EXECUTED against any database by the author
-- (no PostgreSQL was available). Apply on STAGING first, after sql/1-3, 5, 6, 8. Idempotent. One transaction.
--
-- Finding S3-04: public.reports.body_copy had no length limit, and authenticated users may insert into
-- public.reports (policy "report own messages"). A user could store arbitrarily large text through the API.
-- Messages are limited to 500 characters (1_tables.sql) and the frontend sends the message body, so 500 is safe.
-- The constraint is added NOT VALID (enforced for new rows) and then validated; if legacy rows violate it the
-- validation is skipped with a NOTICE instead of aborting.
begin;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'reports_body_copy_len' and conrelid = 'public.reports'::regclass) then
    alter table public.reports
      add constraint reports_body_copy_len check (body_copy is null or char_length(body_copy) <= 500) not valid;
  end if;
  begin
    alter table public.reports validate constraint reports_body_copy_len;
  exception when check_violation then
    raise notice 'reports_body_copy_len left NOT VALID: legacy rows exceed 500 characters; clean up and validate manually';
  end;
end $$;

-- Self-check: the constraint exists.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'reports_body_copy_len' and conrelid = 'public.reports'::regclass) then
    raise exception 'migration 9 self-check failed: reports_body_copy_len missing';
  end if;
end $$;

commit;
