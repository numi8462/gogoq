import { describe, expect, it } from "vitest";
import { ActionError, toActionError } from "./actionError";

describe("toActionError", () => {
  it("DB 함수가 보낸 코드를 한글 안내로 바꾼다", () => {
    const err = toActionError({ message: "not_owner", code: "P0001" });
    expect(err).toBeInstanceOf(ActionError);
    expect(err.code).toBe("not_owner");
    expect(err.message).toBe("이 일정을 만든 사람만 수정하거나 삭제할 수 있어요.");
  });

  it("동시 수정 충돌은 conflict 코드로 구분한다", () => {
    expect(toActionError({ message: "conflict" }).code).toBe("conflict");
  });

  it("네트워크 실패는 연결 확인 안내로 바꾼다", () => {
    const err = toActionError({ message: "TypeError: Failed to fetch" });
    expect(err.code).toBe("network");
    expect(err.message).toContain("인터넷 연결을 확인");
    expect(toActionError(new TypeError("Load failed")).code).toBe("network");
  });

  it("함수가 아직 없으면(마이그레이션 전) 업데이트 중 안내를 보여준다", () => {
    expect(toActionError({ message: "Could not find the function", code: "PGRST202" }).code).toBe(
      "not_deployed",
    );
  });

  it("모르는 오류는 영어 원문 대신 일반 안내를 보여준다", () => {
    const err = toActionError({ message: "duplicate key value violates unique constraint" });
    expect(err.code).toBe("unknown");
    expect(err.message).toBe("요청을 처리하지 못했어요. 잠시 후 다시 시도해주세요.");
  });

  it("이미 변환된 오류는 그대로 둔다", () => {
    const err = new ActionError("full", "정원이 마감됐어요.");
    expect(toActionError(err)).toBe(err);
  });
});
