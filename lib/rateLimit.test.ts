import { describe, expect, it } from "vitest";
import { CHAT_RATE_LIMITS, evaluateRateLimit, rateLimitKey } from "./rateLimit";

describe("rateLimitKey", () => {
  it("로그인 사용자는 계정 기준으로 센다", () => {
    expect(rateLimitKey("abc", new Headers({ "x-real-ip": "1.2.3.4" }))).toBe("user:abc");
  });

  it("게스트는 IP 해시 기준으로 세고, IP 원문은 키에 남기지 않는다", () => {
    const key = rateLimitKey(null, new Headers({ "x-forwarded-for": "1.2.3.4, 10.0.0.1" }));
    expect(key).toMatch(/^ip:[0-9a-f]{32}$/);
    expect(key).not.toContain("1.2.3.4");
    // 같은 IP는 같은 키, 다른 IP는 다른 키
    expect(rateLimitKey(null, new Headers({ "x-real-ip": "1.2.3.4" }))).toBe(key);
    expect(rateLimitKey(null, new Headers({ "x-real-ip": "5.6.7.8" }))).not.toBe(key);
  });
});

describe("evaluateRateLimit", () => {
  // 2024-01-10 12:00:30 UTC → 분 창은 30초 남음
  const NOW = new Date("2024-01-10T12:00:30Z");

  it("한도 이내면 허용한다", () => {
    expect(evaluateRateLimit([10, 50], CHAT_RATE_LIMITS, NOW)).toEqual({ allowed: true });
  });

  it("분당 한도를 넘으면 그 분이 끝날 때까지 기다리게 한다", () => {
    expect(evaluateRateLimit([11, 20], CHAT_RATE_LIMITS, NOW)).toEqual({
      allowed: false,
      retryAfterSeconds: 30,
      window: "minute",
    });
  });

  it("하루 한도를 넘으면 더 긴 쪽(하루 창 끝)을 알려준다", () => {
    const result = evaluateRateLimit([11, 51], CHAT_RATE_LIMITS, NOW);
    expect(result).toEqual({
      allowed: false,
      retryAfterSeconds: 12 * 60 * 60 - 30,
      window: "day",
    });
  });
});
