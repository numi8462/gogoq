import type { EventSummary } from "@/lib/chatSchedule";

// /api/chat 한 번에 Claude로 보낼 수 있는 입력의 상한.
// 요청 횟수 제한(lib/rateLimit.ts)과 별개로, 요청 한 번이 쓰는 토큰의 최댓값을 정한다.
export const CHAT_INPUT_LIMITS = {
  /** 대화는 최근 몇 개 턴만 보낸다. 오래된 턴은 잘라낸다. */
  maxTurns: 10,
  /** 사용자가 이번에 보낸 메시지 길이 */
  maxUserMessageChars: 500,
  /** 대화 기록 안의 다른 턴 길이 (이전 답변 포함) */
  maxTurnChars: 1000,
  /** 시스템 프롬프트에 넣는 일정 수 */
  maxEvents: 60,
  /** 일정 목록에서 이 일수보다 오래된 지난 일정은 뺀다 */
  pastEventDays: 7,
  maxTitleChars: 50,
} as const;

export type ChatTurn = { role: "user" | "assistant"; content: string };

export type ChatRequest = {
  history: ChatTurn[];
  nowISO: string;
  timeZone: string;
  events: EventSummary[];
};

export type ChatRequestResult =
  | { ok: true; data: ChatRequest }
  | { ok: false; error: string };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isTurn = (v: unknown): v is ChatTurn =>
  isRecord(v) && (v.role === "user" || v.role === "assistant") && typeof v.content === "string";

function toEvent(v: unknown): EventSummary | null {
  if (!isRecord(v)) return null;
  const { id, title, start_time, end_time, max_participants, color, status, can_edit } = v;
  if (
    typeof id !== "string" ||
    typeof title !== "string" ||
    typeof start_time !== "string" ||
    typeof end_time !== "string" ||
    typeof max_participants !== "number" ||
    typeof status !== "string"
  ) {
    return null;
  }
  return {
    id: id.slice(0, 64),
    title: title.slice(0, CHAT_INPUT_LIMITS.maxTitleChars),
    start_time,
    end_time,
    max_participants,
    color: typeof color === "string" ? color : undefined,
    status: status.slice(0, 20),
    can_edit: typeof can_edit === "boolean" ? can_edit : undefined,
  };
}

/**
 * 클라이언트가 보낸 /api/chat 요청 본문을 검사하고, Claude에 보낼 만큼만 남긴다.
 * - 대화는 최근 maxTurns개만 (첫 턴이 사용자 메시지가 되도록 앞쪽 답변은 버린다)
 * - 이번 사용자 메시지가 너무 길면 거절, 다른 턴이 너무 길어도 거절
 * - 일정은 최근 지난 일정 + 다가오는 일정 위주로 maxEvents개까지
 */
export function parseChatRequest(body: unknown, now: Date): ChatRequestResult {
  if (!isRecord(body)) return { ok: false, error: "요청 형식이 올바르지 않아요." };

  const rawHistory = Array.isArray(body.history) ? body.history : [];
  if (!rawHistory.every(isTurn)) return { ok: false, error: "요청 형식이 올바르지 않아요." };
  const turns = rawHistory as ChatTurn[];

  const last = turns[turns.length - 1];
  if (!last || last.role !== "user") {
    return { ok: false, error: "마지막 메시지는 사용자 메시지여야 해요." };
  }
  if (last.content.length > CHAT_INPUT_LIMITS.maxUserMessageChars) {
    return {
      ok: false,
      error: `메시지는 ${CHAT_INPUT_LIMITS.maxUserMessageChars}자까지 보낼 수 있어요.`,
    };
  }

  let history = turns.slice(-CHAT_INPUT_LIMITS.maxTurns);
  while (history.length > 0 && history[0].role !== "user") history = history.slice(1);
  if (history.some((t) => t.content.length > CHAT_INPUT_LIMITS.maxTurnChars)) {
    return { ok: false, error: "대화 내용이 너무 길어요. 챗봇을 닫았다 다시 열어주세요." };
  }

  const pastLimit = now.getTime() - CHAT_INPUT_LIMITS.pastEventDays * 24 * 60 * 60 * 1000;
  const events = (Array.isArray(body.events) ? body.events : [])
    .map(toEvent)
    .filter((e): e is EventSummary => e !== null)
    .filter((e) => {
      const end = new Date(e.end_time).getTime();
      return Number.isNaN(end) || end >= pastLimit;
    })
    .sort((a, b) => a.start_time.localeCompare(b.start_time))
    .slice(0, CHAT_INPUT_LIMITS.maxEvents);

  const nowISO =
    typeof body.nowISO === "string" && body.nowISO.length <= 40 ? body.nowISO : now.toISOString();
  const timeZone =
    typeof body.timeZone === "string" && body.timeZone.length <= 64 ? body.timeZone : "Asia/Seoul";

  return { ok: true, data: { history, nowISO, timeZone, events } };
}
