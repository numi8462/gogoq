export type Group = {
  id: string;
  created_at: string;
  invite_code: string;
  name: string | null;
  creator_id: string | null;
};

export type GroupMember = {
  id: string;
  group_id: string;
  user_id: string;
  joined_at: string;
};

export type EventColor =
  | "blue"
  | "red"
  | "green"
  | "purple"
  | "orange"
  | "gray";

export type Event = {
  id: string;
  group_id: string;
  title: string;
  start_time: string;
  end_time: string;
  max_participants: number;
  status: "open" | "closed" | "cancelled";
  color?: EventColor;
  /** 마지막으로 내용이 수정된 시각. 수정 저장 시 그 사이 다른 사람이 바꿨는지 확인하는 데 쓴다. */
  updated_at?: string;
  /** 지금 이 기기/계정이 이 일정을 수정·삭제할 수 있는지 (서버 gq_get_events가 계산) */
  can_edit?: boolean;
};

export type Participant = {
  id: string;
  event_id: string;
  nickname: string;
  joined_at: string;
  /** 이 기기로 참여한 기록인지 (서버 gq_get_participants가 계산) */
  is_mine?: boolean;
};
