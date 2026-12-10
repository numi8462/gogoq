"use client";

import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import NextLink from "next/link";
import { Check, Link, Pencil } from "lucide-react";
import CalendarView from "@/components/calendar/CalendarView";
import EventSidebar from "@/components/calendar/EventSidebar";
import NicknameModal from "@/components/ui/NicknameModal";
import ChatWidget from "@/components/chat/ChatWidget";
import EditGroupNameModal from "@/components/group/EditGroupNameModal";
import Logo from "@/components/common/Logo";
import Button from "@/components/common/Button";
import { useEvents } from "@/hooks/useEvents";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import { useUser } from "@/hooks/useUser";
import { recordGroupVisit } from "@/hooks/useMyGroups";
import { createClient } from "@/lib/supabase/client";

export default function GroupPage() {
  const { groupId } = useParams<{ groupId: string }>();
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [inviteCode, setInviteCode] = useState("");
  const [groupName, setGroupName] = useState<string | null>(null);
  const [creatorId, setCreatorId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [isEditingName, setIsEditingName] = useState(false);
  // 그룹 id가 잘못됐거나 삭제된 그룹이면 빈 캘린더 대신 안내를 보여준다
  const [groupNotFound, setGroupNotFound] = useState(false);

  const {
    data: events = [],
    isLoading,
    isError,
    error: eventsError,
    isFetching,
    refetch,
  } = useEvents(groupId);
  useRealtimeSync(groupId);
  const { user } = useUser();

  useEffect(() => {
    const fetchGroup = async () => {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("gq_get_group", { p_group_id: groupId });
      // 연결 오류는 아래 일정 불러오기 오류 화면이 안내하므로, 여기서는 "없는 그룹"만 구분한다.
      if (error) return;
      const group = Array.isArray(data) ? data[0] : null;
      if (!group) {
        setGroupNotFound(true);
        return;
      }
      setInviteCode(group.invite_code);
      setGroupName(group.name);
      setCreatorId(group.creator_id);
    };
    fetchGroup();
  }, [groupId]);

  // 로그인 사용자가 그룹을 방문하면 "참여한 방"으로 자동 기록
  useEffect(() => {
    if (user) recordGroupVisit(groupId, user.id).catch(() => {});
  }, [groupId, user]);

  const handleCopy = () => {
    navigator.clipboard.writeText(
      `${window.location.origin}/invite/${inviteCode}`,
    );
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (groupNotFound) {
    return (
      <main className="flex flex-col items-center justify-center gap-4 h-screen bg-bg px-4 text-center">
        <h1 className="text-xl font-bold text-text-primary">그룹을 찾을 수 없어요</h1>
        <p className="text-sm text-text-secondary">
          초대 링크가 잘못됐거나 삭제된 그룹이에요. 링크를 보낸 친구에게 다시 받아주세요.
        </p>
        <NextLink
          href="/home"
          className="text-sm font-semibold text-accent underline-offset-4 hover:underline"
        >
          홈으로 가기
        </NextLink>
      </main>
    );
  }

  if (isLoading) {
    return (
      <div
        role="status"
        className="flex items-center justify-center h-screen bg-bg text-text-secondary text-sm motion-safe:animate-pulse"
      >
        캘린더를 불러오는 중이에요
      </div>
    );
  }

  // 처음 불러오기에 실패했으면 빈 캘린더("일정 없음"으로 오해)를 보여주지 않고 다시 시도를 안내한다.
  // 이미 받아둔 일정이 있으면 그대로 보여준다(다시 불러오기만 실패한 경우).
  if (isError && events.length === 0) {
    return (
      <main className="flex flex-col items-center justify-center gap-4 h-screen bg-bg px-4 text-center">
        <h1 className="text-xl font-bold text-text-primary">일정을 불러오지 못했어요</h1>
        <p role="alert" className="text-sm text-text-secondary">
          {eventsError?.message ?? "잠시 후 다시 시도해주세요."}
        </p>
        <Button onClick={() => refetch()} isLoading={isFetching}>
          다시 시도
        </Button>
      </main>
    );
  }

  return (
    <div className="min-h-screen min-w-80 bg-bg">
      <NicknameModal />

      {/* 헤더 */}
      <header className="px-4 sm:px-6 h-14 flex items-center justify-between gap-3 sticky top-0 z-40 backdrop-blur-md bg-bg/80 border-b border-(--border)">
        <div className="flex items-center gap-2 min-w-0">
          <Logo size="sm" />
          {groupName && (
            <>
              <span aria-hidden className="h-4 w-px bg-(--border)" />
              <h1 className="text-base font-semibold tracking-[-0.01em] text-text-primary truncate">
                {groupName}
              </h1>
            </>
          )}
          {user && creatorId === user.id && (
            <button
              onClick={() => setIsEditingName(true)}
              aria-label="그룹 이름 수정"
              className="text-text-secondary hover:text-text-primary p-1.5 rounded-lg hover:bg-surface-2 transition-colors shrink-0"
            >
              <Pencil size={14} />
            </button>
          )}
        </div>
        {inviteCode && (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleCopy}
            className="flex items-center gap-1.5 shrink-0"
          >
            {copied ? (
              <Check size={14} className="text-accent" />
            ) : (
              <Link size={14} />
            )}
            <span aria-live="polite">{copied ? "복사했어요" : "초대 링크"}</span>
          </Button>
        )}
      </header>

      <main className="max-w-7xl mx-auto p-4 sm:p-6 overflow-hidden grid grid-cols-1 md:grid-cols-[1fr_320px] gap-6">
        <div className="h-full">
          <CalendarView
            events={events}
            selectedDate={selectedDate}
            onDateSelect={setSelectedDate}
          />
        </div>
        <EventSidebar
          selectedDate={selectedDate}
          events={events}
          groupId={groupId}
        />
      </main>

      <ChatWidget groupId={groupId} events={events} />

      {isEditingName && (
        <EditGroupNameModal
          groupId={groupId}
          currentName={groupName ?? ""}
          onClose={() => setIsEditingName(false)}
          onSaved={setGroupName}
        />
      )}
    </div>
  );
}
