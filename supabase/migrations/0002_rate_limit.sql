-- AI 챗봇(/api/chat) 요청 횟수 제한용 카운터.
-- 키는 서버가 만든다: 로그인 사용자는 "user:<id>", 게스트는 "ip:<IP의 SHA-256 앞부분>" (IP 원문은 저장하지 않는다).
-- 시간 창(window)마다 한 줄씩, 그 창 안에서 몇 번 요청했는지 센다 (고정 창 방식).
create table if not exists rate_limit_counters (
  key text not null,
  window_seconds int not null,
  window_start timestamptz not null,
  count int not null default 0,
  primary key (key, window_seconds, window_start)
);

create index if not exists rate_limit_counters_window_start_idx
  on rate_limit_counters (window_start);

-- RLS를 켜고 정책은 만들지 않는다. 그래서 anon/authenticated는 이 테이블을 직접 읽거나 쓸 수 없고,
-- 아래 함수(security definer)를 통해서만 카운트를 올릴 수 있다.
alter table rate_limit_counters enable row level security;

-- p_key의 각 시간 창 카운트를 1씩 올리고, 올린 뒤의 값을 p_window_seconds와 같은 순서로 돌려준다.
-- 허용 여부(한도와 비교)는 서버(lib/rateLimit.ts)가 판단한다.
create or replace function hit_rate_limit(p_key text, p_window_seconds int[])
returns int[]
language plpgsql
security definer
set search_path = public
as $$
declare
  w int;
  bucket timestamptz;
  c int;
  result int[] := '{}';
begin
  if p_key is null or length(p_key) = 0 or length(p_key) > 100 then
    raise exception 'invalid key';
  end if;
  if p_window_seconds is null or cardinality(p_window_seconds) = 0 or cardinality(p_window_seconds) > 3 then
    raise exception 'invalid windows';
  end if;

  -- 이틀보다 오래된 창은 더 이상 쓰지 않으므로 지운다 (테이블이 계속 커지지 않게).
  delete from rate_limit_counters where window_start < now() - interval '2 days';

  foreach w in array p_window_seconds loop
    if w < 1 or w > 86400 then
      raise exception 'invalid window';
    end if;
    bucket := to_timestamp(floor(extract(epoch from now()) / w) * w);
    insert into rate_limit_counters as r (key, window_seconds, window_start, count)
    values (p_key, w, bucket, 1)
    on conflict (key, window_seconds, window_start)
      do update set count = r.count + 1
    returning r.count into c;
    result := result || c;
  end loop;

  return result;
end;
$$;

revoke all on function hit_rate_limit(text, int[]) from public;
grant execute on function hit_rate_limit(text, int[]) to anon, authenticated;
