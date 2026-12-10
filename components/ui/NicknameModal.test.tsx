import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import NicknameModal from "./NicknameModal";
import { useGroupStore } from "@/lib/store/useGroupStore";

const { userState, updateUser } = vi.hoisted(() => ({
  userState: {
    current: { user: null as null | { id: string; user_metadata: Record<string, unknown> }, isLoading: false },
  },
  updateUser: vi.fn(() => Promise.resolve({ data: {}, error: null })),
}));

vi.mock("@/hooks/useUser", () => ({ useUser: () => userState.current }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { updateUser } }) }));

describe("NicknameModal", () => {
  beforeEach(() => {
    useGroupStore.setState({ nickname: "" });
    updateUser.mockClear();
  });
  afterEach(() => cleanup());

  it("게스트는 지금처럼 닉네임을 묻고, 계정에는 저장하지 않는다", async () => {
    userState.current = { user: null, isLoading: false };
    render(<NicknameModal />);
    await userEvent.type(screen.getByPlaceholderText("예) 고고큐짱"), "게스트{Enter}");
    expect(useGroupStore.getState().nickname).toBe("게스트");
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("계정에 저장된 닉네임이 있으면 묻지 않고 그대로 쓴다 (다른 기기)", () => {
    userState.current = { user: { id: "u1", user_metadata: { nickname: "고고큐" } }, isLoading: false };
    render(<NicknameModal />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(useGroupStore.getState().nickname).toBe("고고큐");
  });

  it("로그인 사용자가 처음 입력하면 카카오 이름을 미리 채우고, 확인하면 계정에도 저장한다", async () => {
    userState.current = { user: { id: "u1", user_metadata: { name: "카카오이름" } }, isLoading: false };
    render(<NicknameModal />);
    const input = screen.getByPlaceholderText("예) 고고큐짱");
    expect(input).toHaveValue("카카오이름");
    await userEvent.click(screen.getByRole("button", { name: "시작하기" }));
    expect(useGroupStore.getState().nickname).toBe("카카오이름");
    expect(updateUser).toHaveBeenCalledWith({ data: { nickname: "카카오이름" } });
  });

  it("이 기기에만 있던 닉네임은 계정에도 저장해 둔다", () => {
    useGroupStore.setState({ nickname: "예전닉네임" });
    userState.current = { user: { id: "u1", user_metadata: {} }, isLoading: false };
    render(<NicknameModal />);
    expect(updateUser).toHaveBeenCalledWith({ data: { nickname: "예전닉네임" } });
  });

  it("로그인 확인 중에는 창을 띄우지 않는다", () => {
    userState.current = { user: null, isLoading: true };
    render(<NicknameModal />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
