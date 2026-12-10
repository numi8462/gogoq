-- 일정 편집 권한 + 그룹/일정/참여 데이터를 함수로만 다루기 위한 준비 (1단계: 추가만 한다).
--
-- 이 파일은 열과 함수를 "추가"만 하므로, 실행해도 지금 배포된 코드는 그대로 동작한다.
-- 새 코드를 배포한 뒤 0004_lock_down_tables.sql을 실행해 테이블 직접 접근을 막는다.
--
-- 권한 모델
-- - 그룹 id(UUID)는 초대 링크와 같은 역할을 한다. 그룹 id를 아는 사람만 그 방의 일정을 읽고 쓸 수 있다.
-- - 일정과 참여에는 만든 기기의 토큰 해시를 저장한다. 토큰 원문은 브라우저(localStorage)에만 있고,
--   DB에는 SHA-256 해시만 남는다.
-- - 일정은 만든 사람(같은 기기 토큰, 또는 같은 로그인 계정)과 그 그룹을 만든 로그인 사용자만 수정/삭제할 수 있다.
--   이 기능 이전에 만들어져 만든 사람 정보가 없는 일정은 예전처럼 누구나 수정할 수 있다.
-- - 참여 취소는 참여한 본인(같은 기기 토큰)만 할 수 있다. 예전 참여 기록은 같은 닉네임이면 취소할 수 있다.
--
-- 기존 테이블의 열 형식(uuid/text, enum 등)을 저장소에서 확인할 수 없어서,
-- id는 text로 비교하고, insert/update 값은 jsonb_populate_record로 테이블 형식에 맞춰 변환한다.

alter table events add column if not exists creator_token_hash text;
alter table events add column if not exists creator_user_id uuid references auth.users(id) on delete set null;
-- 동시 수정 감지용. 일정 내용(제목/시간/인원/색)이 바뀔 때만 갱신한다. 참여로 인한 마감 상태 변경은 제외.
alter table events add column if not exists updated_at timestamptz not null default now();
alter table participants add column if not exists token_hash text;

-- 토큰 → 해시. 형식이 맞지 않는 토큰은 null.
create or replace function gq_hash(p_token text)
returns text
language sql
immutable
as $$
  select case
    when p_token is null or length(p_token) < 16 or length(p_token) > 100 then null
    else encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
  end
$$;

-- 이 요청자가 이 일정을 수정/삭제할 수 있는지
create or replace function gq_can_edit(p_event events, p_token text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    (p_event.creator_token_hash is null and p_event.creator_user_id is null)
    or (p_event.creator_token_hash is not null and p_event.creator_token_hash = gq_hash(p_token))
    or (p_event.creator_user_id is not null and p_event.creator_user_id = auth.uid())
    or exists (
      select 1 from groups g
      where g.id = p_event.group_id and g.creator_id is not null and g.creator_id = auth.uid()
    )
$$;

-- ── 그룹 ──

create or replace function gq_get_group(p_group_id text)
returns table (id text, name text, invite_code text, creator_id text)
language sql
stable
security definer
set search_path = public
as $$
  select g.id::text, g.name::text, g.invite_code::text, g.creator_id::text
  from groups g
  where g.id::text = p_group_id
$$;

create or replace function gq_find_group_by_invite(p_code text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select g.id::text from groups g where g.invite_code = p_code limit 1
$$;

create or replace function gq_create_group(p_name text, p_invite_code text)
returns table (id text, name text, invite_code text, creator_id text)
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_invite_code is null or length(p_invite_code) not between 4 and 32
     or length(coalesce(p_name, '')) > 30 then
    raise exception 'invalid_input';
  end if;

  return query
  insert into groups as g (invite_code, name, creator_id)
  values (p_invite_code, nullif(trim(p_name), ''), auth.uid())
  returning g.id::text, g.name::text, g.invite_code::text, g.creator_id::text;
end;
$$;

-- ── 일정 ──

create or replace function gq_get_events(p_group_id text, p_token text)
returns table (
  id text,
  group_id text,
  title text,
  start_time timestamptz,
  end_time timestamptz,
  max_participants int,
  status text,
  color text,
  updated_at timestamptz,
  can_edit boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    e.id::text, e.group_id::text, e.title::text,
    e.start_time::timestamptz, e.end_time::timestamptz, e.max_participants::int,
    e.status::text, e.color::text, e.updated_at,
    gq_can_edit(e, p_token)
  from events e
  where e.group_id::text = p_group_id
  order by e.start_time
$$;

create or replace function gq_create_event(
  p_group_id text,
  p_title text,
  p_start timestamptz,
  p_end timestamptz,
  p_max int,
  p_color text,
  p_token text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_group_id_json jsonb;
  v_id text;
begin
  if gq_hash(p_token) is null then raise exception 'invalid_token'; end if;
  if p_title is null or length(trim(p_title)) = 0 or length(p_title) > 50
     or p_start is null or p_end is null or p_max is null or p_max not between 1 and 20 then
    raise exception 'invalid_input';
  end if;

  select to_jsonb(g.id) into v_group_id_json from groups g where g.id::text = p_group_id;
  if v_group_id_json is null then raise exception 'group_not_found'; end if;

  insert into events (group_id, title, start_time, end_time, max_participants, color, status,
                      creator_token_hash, creator_user_id, updated_at)
  select r.group_id, r.title, r.start_time, r.end_time, r.max_participants, r.color, r.status,
         gq_hash(p_token), auth.uid(), now()
  from jsonb_populate_record(null::events, jsonb_build_object(
    'group_id', v_group_id_json,
    'title', trim(p_title),
    'start_time', p_start,
    'end_time', p_end,
    'max_participants', p_max,
    'color', coalesce(p_color, 'blue'),
    'status', 'open'
  )) r
  returning events.id::text into v_id;

  return v_id;
end;
$$;

-- p_expected_updated_at: 수정 화면을 열 때 받은 updated_at. 그 사이 다른 사람이 바꿨으면 'conflict'.
-- 바꾸지 않을 필드는 null로 보낸다.
create or replace function gq_update_event(
  p_event_id text,
  p_token text,
  p_expected_updated_at timestamptz,
  p_title text,
  p_start timestamptz,
  p_end timestamptz,
  p_max int,
  p_color text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  e events;
begin
  select * into e from events where events.id::text = p_event_id for update;
  if not found then raise exception 'not_found'; end if;
  if not gq_can_edit(e, p_token) then raise exception 'not_owner'; end if;
  if p_expected_updated_at is not null and e.updated_at is distinct from p_expected_updated_at then
    raise exception 'conflict';
  end if;
  if (p_title is not null and (length(trim(p_title)) = 0 or length(p_title) > 50))
     or (p_max is not null and p_max not between 1 and 20) then
    raise exception 'invalid_input';
  end if;

  update events t set
    title = coalesce(r.title, t.title),
    start_time = coalesce(r.start_time, t.start_time),
    end_time = coalesce(r.end_time, t.end_time),
    max_participants = coalesce(r.max_participants, t.max_participants),
    color = coalesce(r.color, t.color),
    updated_at = now()
  from jsonb_populate_record(null::events, jsonb_strip_nulls(jsonb_build_object(
    'title', trim(p_title),
    'start_time', p_start,
    'end_time', p_end,
    'max_participants', p_max,
    'color', p_color
  ))) r
  where t.id = e.id;
end;
$$;

create or replace function gq_delete_event(p_event_id text, p_token text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  e events;
begin
  select * into e from events where events.id::text = p_event_id for update;
  if not found then raise exception 'not_found'; end if;
  if not gq_can_edit(e, p_token) then raise exception 'not_owner'; end if;

  delete from participants where participants.event_id = e.id;
  delete from events where events.id = e.id;
end;
$$;

-- ── 참여 ──

create or replace function gq_get_participants(p_event_id text, p_token text, p_nickname text)
returns table (id text, event_id text, nickname text, joined_at timestamptz, is_mine boolean)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id::text, p.event_id::text, p.nickname::text, p.joined_at::timestamptz,
    (p.token_hash is not null and p.token_hash = gq_hash(p_token))
      or (p.token_hash is null and p.nickname = p_nickname)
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

  if exists (select 1 from participants p where p.event_id = e.id and p.token_hash = v_hash) then
    raise exception 'already_joined';
  end if;
  if exists (select 1 from participants p where p.event_id = e.id and p.nickname = trim(p_nickname)) then
    raise exception 'duplicate_nickname';
  end if;

  select count(*) into v_count from participants p where p.event_id = e.id;
  if v_count >= e.max_participants then raise exception 'full'; end if;

  insert into participants (event_id, nickname, token_hash) values (e.id, trim(p_nickname), v_hash);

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
  where p.event_id = e.id
    and (
      (p.token_hash is not null and p.token_hash = gq_hash(p_token))
      or (p.token_hash is null and p.nickname = p_nickname)
    );
  get diagnostics v_deleted = row_count;
  if v_deleted = 0 then raise exception 'not_joined'; end if;

  select count(*) into v_count from participants p where p.event_id = e.id;
  if e.status::text = 'closed' and v_count < e.max_participants then
    update events set status = 'open' where events.id = e.id;
  end if;
end;
$$;

-- 함수 실행 권한: 내부 도우미는 막고, 앱이 부르는 함수만 연다.
revoke all on function gq_hash(text) from public;
revoke all on function gq_can_edit(events, text) from public;
do $$
declare
  f text;
begin
  foreach f in array array[
    'gq_get_group(text)',
    'gq_find_group_by_invite(text)',
    'gq_create_group(text, text)',
    'gq_get_events(text, text)',
    'gq_create_event(text, text, timestamptz, timestamptz, int, text, text)',
    'gq_update_event(text, text, timestamptz, text, timestamptz, timestamptz, int, text)',
    'gq_delete_event(text, text)',
    'gq_get_participants(text, text, text)',
    'gq_join_event(text, text, text)',
    'gq_leave_event(text, text, text)'
  ] loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end $$;
