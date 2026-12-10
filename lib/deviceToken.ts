// 이 기기를 구분하는 무작위 토큰. 로그인 없이 쓰는 게스트도 "내가 만든 일정", "내 참여"를 구분하기 위해 쓴다.
// 원문은 이 브라우저의 localStorage에만 있고, 서버(DB)에는 SHA-256 해시만 저장된다
// (supabase/migrations/0003_event_ownership_rpc.sql).
// 브라우저 데이터를 지우거나 다른 기기에서 들어오면 새 토큰이 되어, 예전 일정은 "남이 만든 일정"으로 보인다.
// 로그인 사용자는 계정으로도 확인하므로 기기가 바뀌어도 자기 일정을 고칠 수 있다.

const STORAGE_KEY = "gogoq-device-token";
let cached: string | null = null;

function randomToken(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function getDeviceToken(): string {
  if (cached) return cached;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && saved.length >= 16) {
      cached = saved;
      return saved;
    }
  } catch {
    // 사생활 보호 모드 등으로 저장소를 못 쓰면 이번 방문 동안만 쓰는 토큰이 된다.
  }
  const token = randomToken();
  try {
    localStorage.setItem(STORAGE_KEY, token);
  } catch {
    // 위와 같은 이유로 무시
  }
  cached = token;
  return token;
}

/** 테스트용: 메모리에 기억한 토큰을 비운다. */
export function resetDeviceTokenCache() {
  cached = null;
}
