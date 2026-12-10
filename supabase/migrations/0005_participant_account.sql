-- (1) 0003 권한 확인의 null 버그 수정 (보안)
-- (2) 참여에도 로그인 계정을 기록한다.
--
-- (1) SQL에서 null과 비교하면 거짓이 아니라 null이 나온다. 0003의 gq_can_edit는 토큰이 형식에 안 맞거나
--     (gq_hash가 null) 로그인하지 않은 경우(auth.uid()가 null) 결과가 null이 될 수 있었고,
--     함수 안의 "if not gq_can_edit(...) then raise" 는 조건이 null이면 실행되지 않아 수정/삭제가 통과됐다.
--     권한 판단 함수가 항상 true/false만 돌려주도록 coalesce로 감싼다.
--
-- (2) 0003까지는 참여를 기기 토큰으로만 구분해서, 로그인 사용자라도 다른 기기에서는 자기 참여가
-- 남의 것처럼 보이고 취소할 수 없었다. 이제 로그인 상태로 참여하면 계정도 함께 저장하고,
-- 같은 계정이면 어느 기기에서든 "내 참여"로 보고 취소할 수 있게 한다. 게스트는 지금처럼 기기 토큰으로만 구분한다.
--
-- 함수의 매개변수와 반환 형식은 0003과 같다. 그래서 앱 코드를 바꾸지 않아도 되고, 언제 실행해도 된다.

-- (1) 이 요청자가 이 일정을 수정/삭제할 수 있는지. 어떤 경우에도 null이 아니라 true/false.
create or replace function gq_can_edit(p_event events, p_token text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (p_event.creator_token_hash is null and p_event.creator_user_id is null)
    or coalesce(p_event.creator_token_hash = gq_hash(p_token), false)
    or coalesce(p_event.creator_user_id = auth.uid(), false)
    or exists (
      select 1 from groups g
      where g.id = p_event.group_id and g.creator_id is not null and g.creator_id = auth.uid()
    ),
    false
  )
$$;

alter table participants add column if not exists user_id uuid references auth.users(id) on delete set null;

-- (2) 이 참여 기록이 요청자 본인 것인지: 같은 기기 토큰 / 같은 로그인 계정 / (예전 기록이면) 같은 닉네임.
-- 마찬가지로 항상 true/false.
create or replace function gq_is_my_participation(p participants, p_token text, p_nickname text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    coalesce(p.token_hash = gq_hash(p_token), false)
    or coalesce(p.user_id = auth.uid(), false)
    or (p.token_hash is null and p.user_id is null and coalesce(p.nickname = p_nickname, false)),
    false
  )
$$;

create or replace function gq_get_participants(p_event_id text, p_token text, p_nickname text)
returns table (id text, event_id text, nickname text, joined_at timestamptz, is_mine boolean)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id::text, p.event_id::text, p.nickname::text, p.joined_at::timestamptz,
    gq_is_my_participation(p, p_token, p_nickname)
  from participants p
  where p.event_id::text = p_event_id
  order by p.joined_at
$$;

create or replace function gq_join_event(p_event_id text, p_nickname text, p_token text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  e events;
  v_count int;
  v_hash text := gq_hash(p_token);
begin
  if v_hash is null then raise exception 'invalid_token'; end if;
  if p_nickname is null or length(trim(p_nickname)) = 0 or length(p_nickname) > 20 then
    raise exception 'invalid_input';
  end if;

  -- 같은 일정에 동시에 참여해도 정원을 넘지 않도록 일정 행을 잠근다.
  select * into e from events where events.id::text = p_event_id for update;
  if not found then raise exception 'not_found'; end if;
  if e.status::text = 'cancelled' then raise exception 'cancelled'; end if;

  -- 이 기기 또는 이 계정으로 이미 참여했으면 (다른 기기에서 참여한 경우 포함)
  if exists (
    select 1 from participants p
    where p.event_id = e.id
      and (p.token_hash = v_hash or (p.user_id is not null and p.user_id = auth.uid()))
  ) then
    raise exception 'already_joined';
  end if;
  if exists (select 1 from participants p where p.event_id = e.id and p.nickname = trim(p_nickname)) then
    raise exception 'duplicate_nickname';
  end if;

  select count(*) into v_count from participants p where p.event_id = e.id;
  if v_count >= e.max_participants then raise exception 'full'; end if;

  insert into participants (event_id, nickname, token_hash, user_id)
  values (e.id, trim(p_nickname), v_hash, auth.uid());

  if v_count + 1 >= e.max_participants then
    update events set status = 'closed' where events.id = e.id;
  end if;
end;
$$;

create or replace function gq_leave_event(p_event_id text, p_token text, p_nickname text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  e events;
  v_deleted int;
  v_count int;
begin
  select * into e from events where events.id::text = p_event_id for update;
  if not found then raise exception 'not_found'; end if;

  delete from participants p
  where p.event_id = e.id and gq_is_my_participation(p, p_token, p_nickname);
  get diagnostics v_deleted = row_count;
  if v_deleted = 0 then raise exception 'not_joined'; end if;

  select count(*) into v_count from participants p where p.event_id = e.id;
  if e.status::text = 'closed' and v_count < e.max_participants then
    update events set status = 'open' where events.id = e.id;
  end if;
end;
$$;

-- 내부 도우미 함수는 앱(anon/authenticated)이 직접 부를 수 없게 막는다.
-- (0003의 revoke ... from public만으로는 Supabase가 기본으로 주는 anon/authenticated 실행 권한이 남는다)
revoke all on function gq_hash(text) from public, anon, authenticated;
revoke all on function gq_can_edit(events, text) from public, anon, authenticated;
revoke all on function gq_is_my_participation(participants, text, text) from public, anon, authenticated;

-- 다시 만든 함수의 실행 권한을 0003과 같게 맞춘다.
revoke all on function gq_get_participants(text, text, text) from public;
revoke all on function gq_join_event(text, text, text) from public;
revoke all on function gq_leave_event(text, text, text) from public;
grant execute on function gq_get_participants(text, text, text) to anon, authenticated;
grant execute on function gq_join_event(text, text, text) to anon, authenticated;
grant execute on function gq_leave_event(text, text, text) to anon, authenticated;
