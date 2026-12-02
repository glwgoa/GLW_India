-- Attendance: only a developer may add or edit other people's records.
-- Everyone keeps access to their own row (clock in / clock out); admin and HR
-- keep read access to all rows but can no longer write other people's rows.

drop policy if exists "attendance_insert" on attendance;
create policy "attendance_insert" on attendance for insert
  with check (user_id = (select auth.uid()) or get_user_role() = 'developer');

drop policy if exists "attendance_update" on attendance;
create policy "attendance_update" on attendance for update
  using (user_id = (select auth.uid()) or get_user_role() = 'developer')
  with check (user_id = (select auth.uid()) or get_user_role() = 'developer');
