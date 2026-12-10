// 서버(Supabase)에서 온 오류를 사용자에게 보여줄 한글 문구로 바꾼다.
// 문구는 사과 대신 무엇이 문제이고 다음에 무엇을 하면 되는지를 말한다.

/** gq_* 함수가 raise exception으로 보내는 코드 → 문구 (supabase/migrations/0003_event_ownership_rpc.sql) */
const CODE_MESSAGES: Record<string, string> = {
  not_owner: "이 일정을 만든 사람만 수정하거나 삭제할 수 있어요.",
  conflict: "그 사이 다른 사람이 이 일정을 바꿨어요. 최신 내용을 확인한 뒤 다시 저장해주세요.",
  not_found: "일정을 찾을 수 없어요. 이미 삭제됐을 수 있어요.",
  full: "정원이 마감됐어요.",
  cancelled: "취소된 일정에는 참여할 수 없어요.",
  duplicate_nickname: "같은 닉네임으로 이미 참여한 사람이 있어요. 다른 닉네임을 써주세요.",
  already_joined: "이미 참여한 일정이에요.",
  not_joined: "이 기기로 참여한 기록이 없어요.",
  group_not_found: "그룹을 찾을 수 없어요.",
  invalid_input: "입력한 내용을 다시 확인해주세요.",
  invalid_token: "기기 정보를 확인하지 못했어요. 새로고침한 뒤 다시 시도해주세요.",
};

const NETWORK_MESSAGE = "서버에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해주세요.";
const NOT_DEPLOYED_MESSAGE = "서버 업데이트가 아직 끝나지 않았어요. 잠시 후 다시 시도해주세요.";
const DEFAULT_MESSAGE = "요청을 처리하지 못했어요. 잠시 후 다시 시도해주세요.";

export class ActionError extends Error {
  constructor(
    /** gq_* 함수의 코드(not_owner, conflict 등) 또는 network / unknown */
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ActionError";
  }
}

export function toActionError(err: unknown): ActionError {
  if (err instanceof ActionError) return err;

  const raw =
    typeof err === "object" && err !== null && "message" in err && typeof err.message === "string"
      ? err.message
      : String(err ?? "");
  const pgCode =
    typeof err === "object" && err !== null && "code" in err && typeof err.code === "string"
      ? err.code
      : "";

  if (CODE_MESSAGES[raw]) return new ActionError(raw, CODE_MESSAGES[raw]);

  const lower = raw.toLowerCase();
  if (
    lower.includes("failed to fetch") ||
    lower.includes("fetch failed") ||
    lower.includes("networkerror") ||
    lower.includes("load failed")
  ) {
    return new ActionError("network", NETWORK_MESSAGE);
  }
  // 함수가 아직 DB에 없을 때 (마이그레이션 적용 전)
  if (pgCode === "PGRST202" || pgCode === "42883") {
    return new ActionError("not_deployed", NOT_DEPLOYED_MESSAGE);
  }
  return new ActionError("unknown", DEFAULT_MESSAGE);
}
