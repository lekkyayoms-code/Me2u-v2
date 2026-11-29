alter table public.profiles enable row level security;
alter table public.messages enable row level security;
alter table public.reports enable row level security;
alter table public.rate_limits enable row level security;
revoke all on public.profiles, public.messages, public.reports, public.rate_limits from anon;
revoke all on public.rate_limits from authenticated;
revoke all on public.reports from authenticated;
revoke insert, update, delete on public.profiles from authenticated;
revoke insert, update on public.messages from authenticated;
grant insert on public.reports to authenticated;
grant update(display_name, prompt, accepting) on public.profiles to authenticated;
grant update(is_read) on public.messages to authenticated;
create policy "own profile read" on public.profiles for select to authenticated using (id = auth.uid());
create policy "own profile update" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy "own messages read" on public.messages for select to authenticated using (recipient_id = auth.uid());
create policy "own messages update" on public.messages for update to authenticated using (recipient_id = auth.uid()) with check (recipient_id = auth.uid());
create policy "own messages delete" on public.messages for delete to authenticated using (recipient_id = auth.uid());
create policy "report own messages" on public.reports for insert to authenticated
 with check (reporter_id = auth.uid() and exists(select 1 from public.messages m where m.id = message_id and m.recipient_id = auth.uid()));
