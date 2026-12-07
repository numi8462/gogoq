import { describe, expect, it } from "vitest";
import { CHAT_INPUT_LIMITS, parseChatRequest, type ChatTurn } from "./chatLimits";

const NOW = new Date("2024-01-10T12:00:00");

const user = (content: string): ChatTurn => ({ role: "user", content });
const assistant = (content: string): ChatTurn => ({ role: "assistant", content });

const event = (id: string, start: string, end: string) => ({
  id,
  title: id,
  start_time: start,
  end_time: end,
  max_participants: 5,
  color: "blue",
  status: "open",
});

describe("parseChatRequest", () => {
  it("정상 요청은 그대로 통과한다", () => {
    const result = parseChatRequest(
      { history: [user("내일 8시에 롤")], nowISO: "2024-01-10T12:00:00", timeZone: "Asia/Seoul" },
      NOW,
    );
    expect(result).toEqual({
      ok: true,
      data: {
        history: [user("내일 8시에 롤")],
        nowISO: "2024-01-10T12:00:00",
        timeZone: "Asia/Seoul",
        events: [],
      },
    });
  });

  it("마지막 메시지가 사용자 메시지가 아니면 거절한다", () => {
    expect(parseChatRequest({ history: [user("a"), assistant("b")] }, NOW).ok).toBe(false);
    expect(parseChatRequest({ history: [] }, NOW).ok).toBe(false);
  });

  it("형식이 다른 턴이 섞여 있으면 거절한다", () => {
    expect(parseChatRequest({ history: [{ role: "system", content: "x" }] }, NOW).ok).toBe(false);
    expect(parseChatRequest({ history: [{ role: "user", content: 1 }] }, NOW).ok).toBe(false);
    expect(parseChatRequest("nope", NOW).ok).toBe(false);
  });

  it("이번 사용자 메시지가 너무 길면 거절한다", () => {
    const long = "가".repeat(CHAT_INPUT_LIMITS.maxUserMessageChars + 1);
    const result = parseChatRequest({ history: [user(long)] }, NOW);
    expect(result).toEqual({ ok: false, error: "메시지는 500자까지 보낼 수 있어요." });
  });

  it("대화는 최근 턴만 남기고, 첫 턴이 사용자 메시지가 되게 자른다", () => {
    const turns: ChatTurn[] = [];
    for (let i = 0; i < 8; i++) turns.push(user(`u${i}`), assistant(`a${i}`));
    turns.push(user("last"));

    const result = parseChatRequest({ history: turns }, NOW);
    if (!result.ok) throw new Error("should pass");
    expect(result.data.history.length).toBeLessThanOrEqual(CHAT_INPUT_LIMITS.maxTurns);
    expect(result.data.history[0].role).toBe("user");
    expect(result.data.history.at(-1)).toEqual(user("last"));
  });

  it("오래된 지난 일정은 빼고, 시작 시간순으로 상한까지만 남긴다", () => {
    const events = [
      event("old", "2023-12-01T20:00:00", "2023-12-01T22:00:00"),
      event("later", "2024-01-20T20:00:00", "2024-01-20T22:00:00"),
      event("recent", "2024-01-08T20:00:00", "2024-01-08T22:00:00"),
      { id: 1, title: "broken" },
    ];
    const result = parseChatRequest({ history: [user("x")], events }, NOW);
    if (!result.ok) throw new Error("should pass");
    expect(result.data.events.map((e) => e.id)).toEqual(["recent", "later"]);
  });

  it("일정이 아주 많아도 상한 개수까지만 보낸다", () => {
    const events = Array.from({ length: 200 }, (_, i) =>
      event(`e${i}`, "2024-01-20T20:00:00", "2024-01-20T22:00:00"),
    );
    const result = parseChatRequest({ history: [user("x")], events }, NOW);
    if (!result.ok) throw new Error("should pass");
    expect(result.data.events).toHaveLength(CHAT_INPUT_LIMITS.maxEvents);
  });
});
