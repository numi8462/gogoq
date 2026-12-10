import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useRealtimeSync } from "./useRealtimeSync";
import { useToastStore } from "@/lib/store/useToastStore";

// Supabase Realtime 채널의 .channel().on().on().subscribe(cb) 체이닝을
// 그대로 흉내 내는 가짜 채널. subscribe에 넘겨준 콜백을 밖으로 꺼내서
// 테스트에서 직접 상태 변화(CHANNEL_ERROR 등)를 흘려보낸다.
//
// vi.mock(...)의 factory는 import보다도 앞으로 끌어올려져(hoisted) 실행되므로,
// factory가 참조하는 값은 평범한 top-level const가 아니라 vi.hoisted로 같은
// 위치에 끌어올려 선언해야 한다 (아니면 "Cannot access before initialization").
const { removeChannel, callbackHolder, broadcastHolder } = vi.hoisted(() => ({
  removeChannel: vi.fn(),
  callbackHolder: { current: undefined as ((status: string) => void) | undefined },
  // .on("broadcast", ..., handler)로 등록한 "다른 사람이 바꿨어요" 신호 핸들러
  broadcastHolder: { current: undefined as (() => void) | undefined },
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    channel: vi.fn(() => {
      const channel = {
        on: vi.fn((_type: string, _filter: unknown, handler: () => void) => {
          broadcastHolder.current = handler;
          return channel;
        }),
        subscribe: vi.fn((cb: (status: string) => void) => {
          callbackHolder.current = cb;
          return channel;
        }),
      };
      return channel;
    }),
    removeChannel,
  }),
}));

function renderRealtimeSync(groupId: string) {
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { ...renderHook(() => useRealtimeSync(groupId), { wrapper }), invalidate };
}

const refetchedEvents = (invalidate: ReturnType<typeof vi.spyOn>, groupId: string) =>
  invalidate.mock.calls.some((call: unknown[]) => {
    const filters = call[0] as { queryKey?: unknown } | undefined;
    return JSON.stringify(filters?.queryKey) === JSON.stringify(["events", groupId]);
  });

describe("useRealtimeSync - 연결 실패 알림", () => {
  beforeEach(() => {
    callbackHolder.current = undefined;
    broadcastHolder.current = undefined;
    useToastStore.setState({ toasts: [] });
  });

  afterEach(() => {
    cleanup();
  });

  it("CHANNEL_ERROR 상태를 받으면 에러 토스트를 띄운다", () => {
    renderRealtimeSync("group-1");
    expect(callbackHolder.current).toBeDefined();

    act(() => {
      callbackHolder.current?.("CHANNEL_ERROR");
    });

    const toasts = useToastStore.getState().toasts;
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toMatchObject({
      variant: "error",
      message: "실시간 연결이 끊겼어요. 다시 연결되면 자동으로 최신 일정을 불러와요.",
    });
  });

  it("TIMED_OUT도 동일하게 에러 토스트를 띄운다", () => {
    renderRealtimeSync("group-1");

    act(() => {
      callbackHolder.current?.("TIMED_OUT");
    });

    expect(useToastStore.getState().toasts).toHaveLength(1);
  });

  it("SUBSCRIBED로 복구되기 전까지는 에러가 반복돼도 토스트를 한 번만 띄운다", () => {
    renderRealtimeSync("group-1");

    act(() => {
      callbackHolder.current?.("CHANNEL_ERROR");
      callbackHolder.current?.("TIMED_OUT");
      callbackHolder.current?.("CHANNEL_ERROR");
    });

    expect(useToastStore.getState().toasts).toHaveLength(1);
  });

  it("SUBSCRIBED로 복구된 뒤 다시 에러가 나면 또 알려준다", () => {
    renderRealtimeSync("group-1");

    act(() => {
      callbackHolder.current?.("CHANNEL_ERROR");
      callbackHolder.current?.("SUBSCRIBED");
      callbackHolder.current?.("CHANNEL_ERROR");
    });

    expect(useToastStore.getState().toasts).toHaveLength(2);
  });

  it("끊겼다가 다시 연결되면 끊긴 동안 놓친 변경을 받아오려고 일정을 다시 불러온다", () => {
    const { invalidate } = renderRealtimeSync("group-1");

    act(() => {
      callbackHolder.current?.("SUBSCRIBED");
    });
    expect(refetchedEvents(invalidate, "group-1")).toBe(false); // 처음 연결은 다시 불러올 필요 없음

    act(() => {
      callbackHolder.current?.("CHANNEL_ERROR");
      callbackHolder.current?.("SUBSCRIBED");
    });
    expect(refetchedEvents(invalidate, "group-1")).toBe(true);
  });

  it("다른 사람이 바꿨다는 신호를 받으면 일정을 다시 불러온다", () => {
    const { invalidate } = renderRealtimeSync("group-1");

    act(() => {
      broadcastHolder.current?.();
    });

    expect(refetchedEvents(invalidate, "group-1")).toBe(true);
  });

  it("정상 연결(SUBSCRIBED)만 받으면 토스트를 띄우지 않는다", () => {
    renderRealtimeSync("group-1");

    act(() => {
      callbackHolder.current?.("SUBSCRIBED");
    });

    expect(useToastStore.getState().toasts).toHaveLength(0);
  });
});
