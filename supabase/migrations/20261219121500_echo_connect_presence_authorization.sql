-- Keep ECHO CONNECT visitor presence ephemeral and available only to anonymous
-- Auth sessions on the dedicated private Presence channel.
drop policy if exists echo_connect_presence_read on realtime.messages;
create policy echo_connect_presence_read
  on realtime.messages
  for select
  to authenticated
  using (
    (select realtime.topic()) = 'echo-connect:live-visitors'
    and extension = 'presence'
    and (select auth.jwt() ->> 'is_anonymous') = 'true'
  );

drop policy if exists echo_connect_presence_track on realtime.messages;
create policy echo_connect_presence_track
  on realtime.messages
  for insert
  to authenticated
  with check (
    (select realtime.topic()) = 'echo-connect:live-visitors'
    and extension = 'presence'
    and (select auth.jwt() ->> 'is_anonymous') = 'true'
  );
