-- 그룹/일정/참여 테이블 직접 접근 막기 (2단계).
--
-- 반드시 0003을 실행하고, 그 함수들을 쓰는 새 코드가 배포된 "뒤에" 실행한다.
-- 먼저 실행하면 이전 버전 코드(테이블을 직접 읽고 쓰는)가 동작하지 않는다.
--
-- 이 파일을 실행하면:
-- - 공개(anon) 키로 모든 그룹/초대 코드/일정/참여자를 조회하거나 직접 수정/삭제할 수 없다.
--   앱은 0003의 gq_* 함수(그룹 id를 알아야 하는)로만 읽고 쓴다.
-- - 로그인 사용자는 홈 화면에서 "참여한 방"의 그룹/일정/참여자 수를 직접 조회할 수 있다(읽기 전용).
-- - 세 테이블에 기존에 있던 RLS 정책은 모두 지우고 아래 정책만 다시 만든다
--   (기존 정책 이름을 저장소에서 알 수 없어서, 남은 허용 정책이 새 제한을 무력화하지 않게 하기 위함).

do $$
declare
  r record;
begin
  for r in
    select policyname, tablename from pg_policies
    where schemaname = 'public' and tablename in ('groups', 'events', 'participants')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

alter table groups enable row level security;
alter table events enable row level security;
alter table participants enable row level security;

-- 로그인 사용자: 내가 만들었거나 참여한(group_members) 그룹만 읽는다.
create policy "members read groups" on groups
  for select to authenticated
  using (
    creator_id = auth.uid()
    or exists (select 1 from group_members m where m.group_id = groups.id and m.user_id = auth.uid())
  );

-- 그룹 이름은 만든 로그인 사용자만 수정한다 (0001의 정책을 다시 만든다).
create policy "creator can update group name" on groups
  for update to authenticated
  using (auth.uid() = creator_id)
  with check (auth.uid() = creator_id);

create policy "members read events" on events
  for select to authenticated
  using (exists (select 1 from group_members m where m.group_id = events.group_id and m.user_id = auth.uid()));

create policy "members read participants" on participants
  for select to authenticated
  using (
    exists (
      select 1 from events e
      join group_members m on m.group_id = e.group_id
      where e.id = participants.event_id and m.user_id = auth.uid()
    )
  );

-- insert/update/delete 정책은 만들지 않는다. 쓰기는 0003의 gq_* 함수(security definer)로만 한다.

-- 예전 참여 함수(join_event)는 기기 토큰 없이 참여를 만들 수 있으므로 앱에서 쓰지 않게 막는다.
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'join_event'
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
