import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { useToastStore } from "@/lib/store/useToastStore";
import { GROUP_CHANGED_EVENT, registerGroupChannel } from "@/lib/groupSignal";
import { eventKeys } from "./useEvents";

/**
 * 같은 그룹을 보는 사람이 일정/참여를 바꾸면 신호(Broadcast)를 받아 최신 데이터를 다시 불러온다.
 * 신호를 보내는 쪽은 hooks/useEvents.ts, hooks/useParticipants.ts (lib/groupSignal.ts 참고).
 */
export const useRealtimeSync = (groupId: string) => {
  const queryClient = useQueryClient();
  const showToast = useToastStore((s) => s.showToast);
  // 연결이 끊긴 동안 재시도마다 토스트가 반복해서 뜨지 않도록 방지
  const hasNotifiedRef = useRef(false);
  // 한 번이라도 끊겼다가 다시 연결되면, 끊긴 동안 놓친 변경을 받아오기 위해 다시 불러온다
  const hadProblemRef = useRef(false);

  useEffect(() => {
    if (!groupId) return;
    hasNotifiedRef.current = false;
    hadProblemRef.current = false;

    const refresh = () => {
      queryClient.invalidateQueries({ queryKey: eventKeys.all(groupId) });
      queryClient.invalidateQueries({ queryKey: ["participants"] });
    };

    const supabase = createClient();
    const channel = supabase
      .channel(`group:${groupId}`)
      .on("broadcast", { event: GROUP_CHANGED_EVENT }, refresh)
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          if (hadProblemRef.current) refresh();
          hadProblemRef.current = false;
          hasNotifiedRef.current = false;
          return;
        }
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          hadProblemRef.current = true;
          if (!hasNotifiedRef.current) {
            hasNotifiedRef.current = true;
            showToast(
              "실시간 연결이 끊겼어요. 다시 연결되면 자동으로 최신 일정을 불러와요.",
              "error",
            );
          }
        }
      });
    const unregister = registerGroupChannel(groupId, channel);

    return () => {
      unregister();
      supabase.removeChannel(channel);
    };
  }, [groupId, queryClient, showToast]);
};
