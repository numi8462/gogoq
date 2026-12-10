import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { getDeviceToken } from "@/lib/deviceToken";
import { toActionError } from "@/lib/actionError";
import { notifyGroupChanged } from "@/lib/groupSignal";
import { Event, EventColor } from "@/types";

const supabase = createClient();

// 쿼리 키 상수로 관리
export const eventKeys = {
  all: (groupId: string) => ["events", groupId] as const,
};

// 일정은 테이블을 직접 읽고 쓰지 않고 gq_* 함수로만 다룬다 (supabase/migrations/0003_event_ownership_rpc.sql).
// 함수가 그룹 id 확인, 기기 토큰으로 수정 권한 확인, 동시 수정 감지를 맡는다.

// 이벤트 목록 fetch. 각 일정에 이 기기가 수정할 수 있는지(can_edit)가 함께 온다.
const fetchEvents = async (groupId: string): Promise<Event[]> => {
  const { data, error } = await supabase.rpc("gq_get_events", {
    p_group_id: groupId,
    p_token: getDeviceToken(),
  });

  if (error) throw toActionError(error);
  return (data ?? []) as Event[];
};

type EventInput = {
  group_id: string;
  title: string;
  start_time: string;
  end_time: string;
  max_participants: number;
  color?: EventColor;
};

// 이벤트 생성. 만든 기기(토큰)와 로그인 계정이 함께 기록된다.
const createEvent = async (payload: EventInput) => {
  const { data, error } = await supabase.rpc("gq_create_event", {
    p_group_id: payload.group_id,
    p_title: payload.title,
    p_start: payload.start_time,
    p_end: payload.end_time,
    p_max: payload.max_participants,
    p_color: payload.color ?? "blue",
    p_token: getDeviceToken(),
  });

  if (error) throw toActionError(error);
  return data as string;
};

// group_id는 받아도 무시한다 (일정의 그룹은 바꿀 수 없다)
type EventUpdate = Partial<EventInput> & {
  id: string;
  /** 수정 화면을 열 때 받은 updated_at. 그 사이 다른 사람이 바꿨으면 저장하지 않고 알려준다. */
  expectedUpdatedAt?: string;
};

// 이벤트 수정. 보내지 않은 필드는 그대로 둔다.
const updateEvent = async ({ id, expectedUpdatedAt, ...payload }: EventUpdate) => {
  const { error } = await supabase.rpc("gq_update_event", {
    p_event_id: id,
    p_token: getDeviceToken(),
    p_expected_updated_at: expectedUpdatedAt ?? null,
    p_title: payload.title ?? null,
    p_start: payload.start_time ?? null,
    p_end: payload.end_time ?? null,
    p_max: payload.max_participants ?? null,
    p_color: payload.color ?? null,
  });

  if (error) throw toActionError(error);
};

// 이벤트 삭제 (참여 기록도 함께 지워진다)
const deleteEvent = async (id: string) => {
  const { error } = await supabase.rpc("gq_delete_event", {
    p_event_id: id,
    p_token: getDeviceToken(),
  });
  if (error) throw toActionError(error);
};

// hooks
export const useEvents = (groupId: string) => {
  return useQuery({
    queryKey: eventKeys.all(groupId),
    queryFn: () => fetchEvents(groupId),
    enabled: !!groupId,
    staleTime: 0,
  });
};

/** 저장/삭제가 끝나면 내 화면을 다시 불러오고, 같은 그룹을 보는 사람들에게도 알린다. */
const useAfterChange = (groupId: string) => {
  const queryClient = useQueryClient();
  return {
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: eventKeys.all(groupId) });
      notifyGroupChanged(groupId);
    },
    // 충돌·권한·삭제됨 오류는 내 화면이 오래된 상태라는 뜻이므로 최신 목록을 다시 받아온다.
    onError: () => {
      queryClient.invalidateQueries({ queryKey: eventKeys.all(groupId) });
    },
  };
};

export const useCreateEvent = (groupId: string) => {
  const handlers = useAfterChange(groupId);
  return useMutation({ mutationFn: createEvent, ...handlers });
};

export const useUpdateEvent = (groupId: string) => {
  const handlers = useAfterChange(groupId);
  return useMutation({ mutationFn: updateEvent, ...handlers });
};

export const useDeleteEvent = (groupId: string) => {
  const handlers = useAfterChange(groupId);
  return useMutation({ mutationFn: deleteEvent, ...handlers });
};
