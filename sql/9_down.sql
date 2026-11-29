-- Reverses sql/9_audit_hardening.sql. NOT executed by the author.
begin;
alter table public.reports drop constraint if exists reports_body_copy_len;
commit;
