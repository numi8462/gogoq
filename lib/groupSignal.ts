import type { RealtimeChannel } from "@supabase/supabase-js";

// 같은 그룹을 보고 있는 다른 사람들에게 "일정이 바뀌었어요"를 알리는 실시간 신호.
//
// 예전에는 DB 변경을 그대로 구독(postgres_changes)했는데, 이 방식은 구독자가 테이블을 직접 읽을 수 있어야 한다.
// 테이블 직접 접근을 막으면서(0004 마이그레이션) Supabase Realtime의 Broadcast로 바꿨다.
// 신호에는 데이터가 없고, 받은 쪽은 서버에서 최신 일정을 다시 불러온다. 그래서 누가 가짜 신호를 보내도
// 다시 불러오기만 일어난다. 채널 이름은 그룹 id라, 그룹 id(초대 링크)를 아는 사람끼리만 신호를 주고받는다.

export const GROUP_CHANGED_EVENT = "changed";

const channels = new Map<string, RealtimeChannel>();

/** useRealtimeSync가 구독한 채널을 등록한다. 돌려준 함수로 등록을 해제한다. */
export function registerGroupChannel(groupId: string, channel: RealtimeChannel) {
  channels.set(groupId, channel);
  return () => {
    if (channels.get(groupId) === channel) channels.delete(groupId);
  };
}

/** 이 기기에서 일정/참여를 바꾼 뒤 부른다. 구독 중이 아니면(그룹 페이지 밖) 아무것도 하지 않는다. */
export function notifyGroupChanged(groupId: string) {
  const channel = channels.get(groupId);
  if (!channel) return;
  void channel.send({ type: "broadcast", event: GROUP_CHANGED_EVENT, payload: {} });
}
