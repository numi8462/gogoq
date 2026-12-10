"use client";

import { useSyncExternalStore } from "react";
import { WifiOff } from "lucide-react";

function subscribe(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

/**
 * 인터넷 연결이 끊기면 위에 안내를 띄운다.
 * 끊긴 동안 누른 저장/참여는 실패하지 않고 대기했다가(TanStack Query 기본 동작) 연결되면 이어서 처리된다.
 * 그 사이 버튼이 "처리 중..."에 멈춰 보이는 이유를 알려주는 역할이다.
 */
export default function OfflineBanner() {
  const isOnline = useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );

  if (isOnline) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex justify-center px-4">
      <p
        role="status"
        className="pointer-events-auto flex items-center gap-2 rounded-full border border-(--border) bg-surface px-4 py-2 text-sm font-medium text-text-primary shadow-[0_8px_24px_-8px_rgb(18_8_31/0.5)] transition-[opacity,translate] duration-200 starting:-translate-y-2 starting:opacity-0"
      >
        <WifiOff size={16} aria-hidden className="shrink-0 text-accent-secondary" />
        인터넷 연결이 끊겼어요. 다시 연결되면 하던 작업을 이어서 처리해요.
      </p>
    </div>
  );
}
