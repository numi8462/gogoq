"use client";

import { useEffect, useState } from "react";
import { useGroupStore } from "@/lib/store/useGroupStore";
import { useUser } from "@/hooks/useUser";
import { createClient } from "@/lib/supabase/client";
import Modal from "@/components/common/Modal";
import Input from "@/components/common/Input";
import Button from "@/components/common/Button";

const MAX_NICKNAME = 12;

type Metadata = Record<string, unknown> | undefined;

/** 계정에 저장해둔 닉네임 (다른 기기에서 입력한 것) */
function savedNickname(meta: Metadata): string {
  const value = meta?.nickname;
  return typeof value === "string" ? value.trim().slice(0, MAX_NICKNAME) : "";
}

/** 처음 입력할 때 미리 채워둘 이름. 카카오 등 로그인 제공자가 넘겨준 프로필 이름을 쓴다. */
function suggestedNickname(meta: Metadata): string {
  for (const key of ["nickname", "name", "full_name", "preferred_username", "user_name"]) {
    const value = meta?.[key];
    if (typeof value === "string" && value.trim()) return value.trim().slice(0, MAX_NICKNAME);
  }
  return "";
}

/** 로그인 사용자의 닉네임을 계정에도 저장해서, 다른 기기에서 다시 묻지 않게 한다. */
function saveToAccount(nickname: string) {
  createClient()
    .auth.updateUser({ data: { nickname } })
    .catch(() => {});
}

/**
 * 닉네임 입력. 닉네임은 이 브라우저(localStorage)에 저장된다.
 * 로그인 사용자는 계정(user_metadata)에도 저장해서, 같은 계정으로 다른 기기에서 들어오면 묻지 않는다.
 * 게스트는 기기마다 입력한다.
 */
export default function NicknameModal() {
  const { nickname, setNickname } = useGroupStore();
  const { user, isLoading } = useUser();
  const meta = user?.user_metadata as Metadata;
  const fromAccount = savedNickname(meta);
  // 사용자가 아직 고치지 않았으면 제안 이름을 보여준다
  const [input, setInput] = useState<string | null>(null);

  // 다른 기기에서 계정에 저장해둔 닉네임이 있으면 그대로 쓴다
  useEffect(() => {
    if (!nickname && fromAccount) setNickname(fromAccount);
  }, [nickname, fromAccount, setNickname]);

  // 이 기기에만 닉네임이 있고 계정에는 없으면 계정에도 저장한다 (이 기능 전에 입력한 닉네임 포함)
  useEffect(() => {
    if (user && nickname && !fromAccount) saveToAccount(nickname);
  }, [user, nickname, fromAccount]);

  // 로그인 여부를 확인하는 동안에는 띄우지 않는다 (계정 닉네임이 있으면 곧바로 닫힐 창이 깜빡이지 않게)
  if (nickname || isLoading || fromAccount) return null;

  const value = input ?? suggestedNickname(meta);

  const handleConfirm = () => {
    const trimmed = value.trim();
    if (!trimmed) return;
    setNickname(trimmed);
    if (user) saveToAccount(trimmed);
  };

  return (
    <Modal title="닉네임 입력">
      <p className="text-xs text-text-secondary -mt-2">
        {user
          ? "일정 참여 시 사용할 닉네임을 입력해주세요. 이 계정으로 다른 기기에서도 같은 닉네임을 써요."
          : "일정 참여 시 사용할 닉네임을 입력해주세요"}
      </p>
      <Input
        value={value}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && handleConfirm()}
        placeholder="예) 고고큐짱"
        maxLength={MAX_NICKNAME}
        autoFocus
      />
      <Button
        onClick={handleConfirm}
        disabled={!value.trim()}
        className="w-full"
      >
        시작하기
      </Button>
    </Modal>
  );
}
