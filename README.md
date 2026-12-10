# GogoQ - 그룹 일정 관리 캘린더

그룹원들과 함께하는 게임 및 모임 일정을 간편하게 관리할 수 있는 웹 애플리케이션입니다.
복잡한 일정 조율 없이, 한 곳에서 모든 일정을 생성하고 공유할 수 있습니다.

Supabase의 실시간 동기화 기능을 활용해
누군가 일정을 추가하거나 수정하면 모든 사용자에게 즉시 반영되어,
항상 최신 상태의 일정을 유지할 수 있습니다.

## 기능

- 그룹 생성/초대, 그룹 이름 설정 (생성자만 이름 수정 가능)
- 캘린더 뷰 (일별 이벤트)
- 이벤트 CRUD (생성/참여/모집관리) — 일정은 만든 사람만 수정·삭제, 참여 취소는 본인만
- 실시간 동기화 (끊겼다 다시 연결되면 놓친 변경을 자동으로 다시 불러옴)
- 오프라인·서버 오류 안내 (끊긴 동안 누른 저장은 연결되면 이어서 처리)
- 로그인 없이 닉네임만으로 바로 이용하는 게스트 모드
- 이메일/비밀번호 또는 카카오 로그인 (선택 사항 — 게스트 모드와 병행 지원)
- 로그인 시 홈 화면에 참여한 방 목록 표시
- **AI 챗봇으로 자연어 일정 생성/수정/삭제** ("다음주 금요일 저녁 8시에 축구하자")
- AI 사용량 보호: 요청 한 번의 입력 상한 + IP·계정별 요청 횟수 제한
- 보드게임 판 콘셉트의 다크 테마 UI (홈 START 보드, 보드형 캘린더, 움직이는 말)

## 기술 스택

```
Frontend: Next.js 16 (App Router) + TypeScript + TailwindCSS 4
State: Zustand, TanStack Query v5
Backend: Supabase (Auth, DB, Realtime)
AI: Anthropic Claude API (@anthropic-ai/sdk, tool calling)
Utils: date-fns, lucide-react, nanoid
```

## AI 활용

일정 관리 챗봇(`app/api/chat`)은 "AI에게 맡기는 부분"과 "코드가 직접 검증하는 부분"을
의도적으로 분리해서 설계했습니다.

- **서버사이드 전용 호출**: Claude API는 Route Handler(`app/api/chat/route.ts`)에서만
  호출하고, API 키는 클라이언트에 절대 노출하지 않습니다.
- **자유 텍스트 파싱 금지, tool calling만 허용**: LLM 응답을 문자열로 파싱하지 않고,
  `create_schedule` / `update_schedule` / `delete_schedule` 세 가지 구조화된 tool
  호출만 신뢰합니다. 텍스트로 "등록했어요" 같은 응답이 와도 실제 처리로 취급하지 않습니다.
- **AI는 제안만, 확정은 사람이**: tool 호출 결과는 바로 DB에 반영되지 않고 확인
  카드로 먼저 보여준 뒤, 사용자가 승인 버튼을 눌러야만 Supabase insert/update/delete가
  일어납니다.
- **상대 날짜는 LLM 단독 판단에 맡기지 않음**: "다음주 금요일" 같은 표현은 LLM이 뽑은
  절대 날짜와 별개로 `lib/resolveRelativeDate.ts`(date-fns 기반)로 다시 계산해
  교차 검증하고, 값이 다르면 date-fns 계산 결과로 보정합니다.
- **수정/삭제 대상 매칭은 컨텍스트 주입으로 해결**: 그룹의 현재 일정 목록을 매 요청마다
  프롬프트에 함께 전달해, LLM이 "그 머더미스터리 일정" 같은 자연어 참조를 실제
  `event_id`로 매칭하게 합니다. 모호하면 추측하지 않고 되묻도록 프롬프트로 강제합니다.
- **모델 선택**: 날짜/시간 추출 같은 단순 구조화 작업에는 최상위 모델이 굳이 필요
  없다고 판단해 비용 효율적인 `claude-haiku-4-5`를 사용합니다. 참여자 여유시간 교집합
  계산(예정된 Phase 4) 같은 순수 로직도 LLM 대신 TS 함수로 처리할 계획입니다 — 정확도와
  비용 두 가지 이유로, LLM은 "계산"이 아니라 "이해/생성"이 필요한 지점에만 씁니다.

## AI 사용량 보호

챗봇은 로그인 없이도 쓸 수 있어야 해서(게스트 모드), 로그인을 강제하는 대신 비용이 새는 경로를
두 겹으로 막았습니다.

- **요청 한 번의 토큰 상한** (`lib/chatLimits.ts`): 클라이언트가 보낸 값을 그대로 프롬프트에 넣지 않고
  서버에서 다시 자릅니다. 대화는 최근 10턴, 메시지는 500자, 일정 목록은 최근 지난 일정과 다가오는
  일정 위주로 60개까지, 요청 본문은 64KB까지만 받고, 답변은 `max_tokens: 1024`로 제한합니다.
  넘으면 Claude를 호출하기 전에 400/413으로 거절합니다.
- **IP·계정별 요청 횟수 제한** (`lib/rateLimit.ts`, `supabase/migrations/0002_rate_limit.sql`):
  로그인 사용자는 계정 id, 게스트는 IP 기준으로 **1분 10회, 하루 50회**까지 허용하고,
  넘으면 `429` + `Retry-After`로 응답합니다. 챗봇은 서버가 알려준 사유와 다시 시도할 시점을 보여줍니다.
  - **카운터 저장소로 Supabase를 선택**: Vercel 서버리스는 요청마다 다른 인스턴스에서 실행될 수 있어
    메모리 카운터로는 제한이 실제로 걸리지 않습니다. Redis(Upstash)가 표준적인 선택이지만, 이미 쓰는
    Supabase에 테이블과 함수 하나를 더하는 쪽이 새 외부 서비스 없이 충분하다고 판단했습니다
    (AI 응답 수 초에 비해 DB 조회 한 번은 무시할 수준).
  - **IP는 원문 대신 SHA-256 해시로 저장**하고, 카운터 테이블은 RLS로 직접 읽기/쓰기를 막아
    `hit_rate_limit` 함수(security definer)를 통해서만 올릴 수 있게 했습니다.
  - **카운터를 쓸 수 없으면 통과(fail-open)**: DB 장애나 마이그레이션 미적용 시 챗봇 자체를 막지 않고,
    입력 상한과 Anthropic 콘솔의 월 사용 한도가 남은 안전장치가 됩니다.
  - **알려진 한계**: 고정 창 방식이라 창 경계에서 잠깐 한도의 2배까지 몰릴 수 있고, 같은 통신사 망의
    게스트는 IP를 공유할 수 있어 한도를 넉넉히 잡았습니다. 공개(anon) 키로 함수를 호출할 수 있어
    다른 사람의 IP를 아는 경우 그 사람의 횟수를 소진시킬 수 있는데, 완전히 막으려면 서비스 롤 키로
    서버에서만 호출하도록 바꾸면 됩니다.

## 인증 설계

기존에 닉네임만으로 굴러가던 게스트 플로우를 깨지 않으면서, 그 위에 선택적으로
계정을 얹는 방향으로 설계했습니다. 로그인은 옵션이지 게이트가 아닙니다.

- **NextAuth 등 별도 라이브러리 없이 Supabase Auth만 사용**: 이메일/비밀번호와
  카카오 OAuth 모두 Supabase Auth의 provider 기능으로 처리합니다.
- **게스트 모드는 그대로 유지**: 로그인하지 않아도 기존처럼 닉네임 입력만으로
  그룹 생성/참여/일정 등록이 전부 가능합니다.
- **"참여한 방"은 로그인 시에만 의미**: 로그인 사용자가 그룹을 방문/생성하면
  `group_members` 테이블에 자동으로 기록되고, 홈 화면에 목록으로 노출됩니다.
- **닉네임은 기기와 계정에 함께 저장**: 닉네임은 브라우저(localStorage)에 저장되고, 로그인 사용자는 Supabase
  계정의 `user_metadata`에도 저장해 같은 계정으로 다른 기기에서 들어오면 다시 묻지 않습니다
  (`components/ui/NicknameModal.tsx`). 처음 입력할 때는 카카오 프로필 이름을 미리 채워 둡니다.
  `user_metadata`는 사용자가 바꿀 수 있는 값이라 화면 표시용으로만 쓰고, 권한 판단에는 쓰지 않습니다.
  게스트는 기기마다 입력합니다.
- **그룹 이름 수정 권한은 생성자로 제한**: `groups.creator_id`(로그인 사용자만
  값이 채워짐)와 로그인 사용자 id를 비교해 본인이 만든 그룹만 이름을 바꿀 수
  있습니다. 게스트가 만든 그룹은 소유자가 없어 이름 수정이 불가능합니다.
- **Auth 에러는 필드 단위로 매핑**: Supabase Auth가 반환하는 `error.code`를
  `lib/authErrors.ts`에서 한글 메시지 + 해당 입력 필드(이메일/비밀번호)로
  매핑해, 어느 칸이 왜 잘못됐는지 바로 보여줍니다.

## 데이터 접근 · 편집 권한

공개(anon) 키는 브라우저 코드에 들어 있어 누구나 볼 수 있으므로, 테이블을 직접 열어두지 않고
권한 확인을 DB 함수 안에 둡니다 (`supabase/migrations/0003_event_ownership_rpc.sql`, `0004_lock_down_tables.sql`,
`0005_participant_account.sql`).

- **그룹 id = 초대 링크**: 그룹/일정/참여 데이터는 `gq_*` 함수(security definer)로만 읽고 씁니다.
  함수는 그룹 id(UUID)를 받아야 동작하므로, 초대 링크를 받은 사람만 그 방에 접근합니다.
  테이블 직접 조회는 막혀서 공개 키로 전체 그룹·초대 코드·일정을 나열할 수 없습니다.
  로그인 사용자는 홈 화면용으로 "참여한 방"의 데이터만 직접 읽을 수 있습니다(RLS).
- **기기 토큰으로 게스트도 "내 일정"을 구분**: 로그인 없이 쓰는 게스트를 위해 브라우저마다 무작위 토큰을
  만들어 localStorage에 두고(`lib/deviceToken.ts`), DB에는 SHA-256 해시만 저장합니다.
  일정은 만든 기기(또는 같은 로그인 계정)와 그 그룹을 만든 로그인 사용자만 수정·삭제할 수 있고,
  참여 취소는 같은 기기 또는 같은 로그인 계정으로 참여한 본인만 할 수 있습니다. 그래서 여러 기기를 쓰는 사람은
  로그인하면 어느 기기에서든 자기 일정과 참여를 관리할 수 있고, 게스트는 링크를 연 그 기기에서 관리합니다.
  닉네임은 표시용이라, 같은 닉네임을 써도 남의 참여를 취소할 수 없습니다.
  이 기능 전에 만들어진 일정은 만든 사람 정보가 없어 예전처럼 누구나 수정할 수 있습니다.
- **권한 판단은 항상 참/거짓**: SQL에서 null과 비교하면 거짓이 아니라 null이 되어 "권한 없으면 거절" 조건을
  빠져나갈 수 있으므로, 권한 판단 함수는 `coalesce(..., false)`로 감싸 null을 돌려주지 않습니다
  (0003에서 발견해 0005에서 수정, DB 테스트로 회귀 확인).
- **동시 수정 감지**: 일정에 `updated_at`을 두고, 수정 화면을 연 시점의 값과 저장 시점의 값이 다르면
  덮어쓰지 않고 "그 사이 다른 사람이 바꿨어요"라고 알립니다. 참여로 인한 마감 상태 변경은 충돌로 보지 않습니다.
- **정원 초과 방지**: 참여 함수가 일정 행을 잠근 뒤 인원을 세어, 동시에 눌러도 정원을 넘지 않습니다.
- **실시간 동기화는 Broadcast로**: 테이블 직접 접근을 막으면 DB 변경 구독(postgres_changes)을 쓸 수 없어서,
  변경한 쪽이 그룹 채널에 "바뀌었어요" 신호만 보내고 받은 쪽이 함수로 다시 불러옵니다(`lib/groupSignal.ts`).
  신호에 데이터가 없어서 가짜 신호가 와도 다시 불러오기만 일어납니다.
- **한계**: 기기 토큰은 브라우저 데이터를 지우거나 다른 기기로 들어오면 바뀌어, 게스트는 예전 기기에서 만든 일정을
  더 이상 고칠 수 없습니다(로그인 사용자는 계정으로 확인되어 괜찮습니다). 그룹 id를 아는 사람은 그 방의 일정을
  볼 수 있다는 점은 의도된 설계(초대 링크 공유)입니다.

## 연결이 끊겼을 때

- **오프라인**: 화면 위에 안내가 뜨고(`components/common/OfflineBanner.tsx`), 그동안 누른 저장/참여는 실패하지 않고
  대기했다가 연결되면 이어서 처리됩니다(TanStack Query 기본 동작). 받아둔 일정은 그대로 보이고, 연결되면 다시 불러옵니다.
- **서버 오류**: Supabase 오류를 원인과 다음 행동을 담은 한글 문구로 바꿔 보여줍니다(`lib/actionError.ts`).
  일정을 처음부터 못 불러오면 빈 캘린더(일정이 없다는 오해) 대신 "다시 시도"를 보여줍니다.
  화면에 먼저 반영하지 않고 서버 성공 후에만 바꾸므로 실패해도 잘못된 상태가 남지 않습니다.
- **실시간 연결 끊김**: 한 번만 알리고, 다시 연결되면 끊긴 동안 놓친 변경을 자동으로 다시 불러옵니다.

## 시작하기

```bash
npm install
npm run dev
```

[http://localhost:3000](http://localhost:3000)

### 환경 변수 (`.env.local`)

```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
ANTHROPIC_API_KEY=
```

`ANTHROPIC_API_KEY`가 없으면 캘린더/그룹 기능은 정상 동작하지만 AI 챗봇만 비활성화됩니다.
배포 환경에서는 코드와 별개의 마지막 안전장치로 Anthropic Console에서 월 사용 한도를 걸어두는 것을 권장합니다.

### DB 마이그레이션 · 로그인 설정

로그인/그룹 이름/참여한 방 기능을 쓰려면 아래 작업이 필요합니다 (env 변수가
아니라 Supabase 대시보드에서 직접 설정).

1. `supabase/migrations/` 아래 SQL을 번호 순서대로 Supabase SQL Editor에서 실행
   - `0001_auth_and_groups.sql`: 그룹 이름/생성자, 참여한 방(`group_members`)
   - `0002_rate_limit.sql`: AI 챗봇 요청 횟수 제한 카운터 (없으면 횟수 제한만 꺼진 채로 동작)
   - `0003_event_ownership_rpc.sql`: 일정 편집 권한 열과 `gq_*` 함수 (추가만 하므로 이전 코드도 동작)
   - `0004_lock_down_tables.sql`: 테이블 직접 접근 차단. **0003을 쓰는 코드가 배포된 뒤에** 실행
     (먼저 실행하면 이전 버전 코드가 동작하지 않음)
   - `0005_participant_account.sql`: 권한 판단 null 버그 수정 + 참여에 로그인 계정 기록 (함수 형식이 같아 언제 실행해도 됨)
2. Authentication → URL Configuration에서 **Site URL**을 배포 주소로, **Redirect URLs**에
   `https://<배포 주소>/auth/callback`(로컬 개발 시 `http://localhost:3000/auth/callback`)을 추가.
   빠지면 소셜 로그인 후 `/home?code=...`로 돌아오고 로그인이 완료되지 않습니다.
3. Authentication → Providers → Email의 "Confirm email" 여부 결정
4. 카카오 로그인을 쓰려면 Kakao Developers에서 앱 등록 후 Authentication →
   Providers → Kakao에 REST API 키(Client ID)/Client Secret 입력, Redirect URI로
   `https://<project-ref>.supabase.co/auth/v1/callback` 등록. 이메일 동의항목을
   못 받는 개인 개발자 앱이라면 같은 Provider 설정의 "Allow users without an
   email"을 켜면 됩니다.

이 설정 없이도 게스트 모드(닉네임만으로 그룹 생성/참여)는 그대로 동작합니다.

### 그룹 초대

- 생성 후 `/invite/[code]` 공유
- 게스트는 닉네임 설정 후 바로 참여, 로그인 사용자는 방문 시 "참여한 방"에 자동 기록

## 📁 프로젝트 구조

```
app/
├── group/[groupId]/  # 그룹 캘린더 페이지
├── login/            # 로그인/회원가입 페이지
├── auth/callback/    # 카카오 OAuth 콜백
├── api/groups/       # Supabase API
├── api/chat/         # Claude API 챗봇 Route Handler
├── api/og/           # 공유 미리보기 이미지
components/
├── calendar/         # 캘린더 UI
├── event/            # 이벤트 카드/폼
├── chat/             # 챗봇 위젯 · 확인 카드
├── group/            # 그룹 이름 수정 모달
├── home/             # 홈 START 보드, 이번 주 보드
├── board/            # 3D 징검다리 보드(three.js), 말 아이콘
├── common/           # 버튼/인풋/로고/모달/토스트 등 공용 컴포넌트
hooks/                # TanStack Query hooks, useUser(로그인 상태)
lib/supabase/         # Supabase 클라이언트 · 세션 미들웨어
lib/authErrors.ts     # Supabase Auth 에러 → 한글 메시지/필드 매핑
lib/resolveRelativeDate.ts  # 상대 날짜 date-fns 검증 유틸
lib/chatLimits.ts     # 챗봇 요청 입력 상한 (토큰 사용 제한)
lib/rateLimit.ts      # 챗봇 요청 횟수 제한 (IP·계정별)
lib/deviceToken.ts    # 게스트도 "내 일정/내 참여"를 구분하는 기기 토큰
lib/actionError.ts    # Supabase 오류 → 원인과 다음 행동을 담은 한글 문구
lib/groupSignal.ts    # 실시간 동기화 신호 (Supabase Realtime Broadcast)
supabase/migrations/  # DB 마이그레이션 SQL (SQL Editor에서 순서대로 실행)
proxy.ts              # 세션 리프레시 (Next.js 16 middleware)
```
