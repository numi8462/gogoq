import { createHash } from "node:crypto";

// AI 챗봇 요청 횟수 제한. 카운트는 Supabase의 hit_rate_limit 함수(supabase/migrations/0002_rate_limit.sql)가
// 저장하고, 여기서는 키를 만들고 한도와 비교한다.
// 같은 통신사 망을 쓰는 게스트는 IP를 공유할 수 있어서 한도를 너무 빡빡하게 잡지 않는다.
export const CHAT_RATE_LIMITS = [
  { windowSeconds: 60, max: 10 },
  { windowSeconds: 24 * 60 * 60, max: 50 },
] as const;

export type RateLimitRule = { windowSeconds: number; max: number };

/**
 * 누구의 요청인지 나타내는 키. 로그인 사용자는 계정, 게스트는 IP 기준이다.
 * IP는 원문 대신 해시를 저장한다.
 */
export function rateLimitKey(userId: string | null, headers: Headers): string {
  if (userId) return `user:${userId}`;
  // Vercel이 실제 접속 IP를 x-real-ip / x-forwarded-for(첫 번째 값)에 넣어준다.
  const ip =
    headers.get("x-real-ip") ??
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown";
  return `ip:${createHash("sha256").update(ip).digest("hex").slice(0, 32)}`;
}

export type RateLimitDecision =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number; window: "minute" | "day" };

/** 올린 뒤의 카운트를 한도와 비교한다. 넘었다면 그 시간 창이 끝날 때까지 남은 초를 알려준다. */
export function evaluateRateLimit(
  counts: number[],
  rules: readonly RateLimitRule[],
  now: Date,
): RateLimitDecision {
  const nowSeconds = Math.floor(now.getTime() / 1000);
  let blocked: { retryAfterSeconds: number; windowSeconds: number } | null = null;

  for (const [i, rule] of rules.entries()) {
    if ((counts[i] ?? 0) <= rule.max) continue;
    const retryAfterSeconds = rule.windowSeconds - (nowSeconds % rule.windowSeconds);
    if (!blocked || retryAfterSeconds > blocked.retryAfterSeconds) {
      blocked = { retryAfterSeconds, windowSeconds: rule.windowSeconds };
    }
  }

  if (!blocked) return { allowed: true };
  const { retryAfterSeconds, windowSeconds } = blocked;
  return {
    allowed: false,
    retryAfterSeconds,
    window: windowSeconds >= 24 * 60 * 60 ? "day" : "minute",
  };
}
