import { beforeEach, describe, expect, it } from "vitest";
import { getDeviceToken, resetDeviceTokenCache } from "./deviceToken";

describe("getDeviceToken", () => {
  beforeEach(() => {
    localStorage.clear();
    resetDeviceTokenCache();
  });

  it("처음에는 무작위 토큰을 만들어 저장한다", () => {
    const token = getDeviceToken();
    expect(token.length).toBeGreaterThanOrEqual(16);
    expect(localStorage.getItem("gogoq-device-token")).toBe(token);
  });

  it("다시 불러도, 새로 열어도 같은 토큰을 쓴다", () => {
    const first = getDeviceToken();
    expect(getDeviceToken()).toBe(first);
    resetDeviceTokenCache(); // 페이지를 새로 연 것과 같은 상태
    expect(getDeviceToken()).toBe(first);
  });

  it("저장된 값이 형식에 맞지 않으면 새로 만든다", () => {
    localStorage.setItem("gogoq-device-token", "short");
    expect(getDeviceToken()).not.toBe("short");
  });
});
