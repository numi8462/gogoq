import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { getDeviceToken } from "@/lib/deviceToken";
import { toActionError } from "@/lib/actionError";
import { notifyGroupChanged } from "@/lib/groupSignal";
import { Participant } from "@/types";

const supabase = createClient();

export const participantKeys = {
  all: (eventId: string) => ["participants", eventId] as const,
};

// 참여도 gq_* 함수로만 다룬다. 참여 취소는 같은 기기(토큰)로 참여한 본인만 할 수 있다.
// 닉네임은 화면에 보여주는 이름일 뿐이라, 같은 닉네임을 써도 남의 참여를 취소할 수 없다.

const fetchParticipants = async (eventId: string, nickname: string): Promise<Participant[]> => {
  const { data, error } = await supabase.rpc("gq_get_participants", {
    p_event_id: eventId,
    p_token: getDeviceToken(),
    // 기기 토큰이 생기기 전의 예전 참여 기록은 닉네임으로 "내 참여"를 판단한다.
    p_nickname: nickname,
  });

  if (error) throw toActionError(error);
  return (data ?? []) as Participant[];
};

const joinEvent = async ({ eventId, nickname }: { eventId: string; nickname: string }) => {
  const { error } = await supabase.rpc("gq_join_event", {
    p_event_id: eventId,
    p_nickname: nickname,
    p_token: getDeviceToken(),
  });
  if (error) throw toActionError(error);
};

const leaveEvent = async ({ eventId, nickname }: { eventId: string; nickname: string }) => {
  const { error } = await supabase.rpc("gq_leave_event", {
    p_event_id: eventId,
    p_token: getDeviceToken(),
    p_nickname: nickname,
  });
  if (error) throw toActionError(error);
};

export const useParticipants = (eventId: string, nickname: string) => {
  return useQuery({
    queryKey: [...participantKeys.all(eventId), nickname],
    queryFn: () => fetchParticipants(eventId, nickname),
    enabled: !!eventId,
  });
};

/** 참여/취소가 끝나면 참여자와 일정(마감 여부)을 다시 불러오고, 같은 그룹을 보는 사람들에게 알린다. */
const useAfterChange = (groupId: string, eventId: string) => {
  const queryClient = useQueryClient();
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: participantKeys.all(eventId) });
    queryClient.invalidateQueries({ queryKey: ["events", groupId] });
  };
  return {
    onSuccess: () => {
      refresh();
      notifyGroupChanged(groupId);
    },
    onError: refresh,
  };
};

export const useJoinEvent = (groupId: string, eventId: string) => {
  const handlers = useAfterChange(groupId, eventId);
  return useMutation({ mutationFn: joinEvent, ...handlers });
};

export const useLeaveEvent = (groupId: string, eventId: string) => {
  const handlers = useAfterChange(groupId, eventId);
  return useMutation({ mutationFn: leaveEvent, ...handlers });
};
