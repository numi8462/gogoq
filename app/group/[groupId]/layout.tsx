import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";

type Props = {
  params: Promise<{ groupId: string }>;
  children: React.ReactNode;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { groupId } = await params;
  const supabase = await createClient();

  // 공유 미리보기용. 이 요청에는 기기 토큰이 없어서 수정 권한(can_edit) 없이 읽기만 한다.
  const { data } = await supabase.rpc("gq_get_events", {
    p_group_id: groupId,
    p_token: null,
  });
  const events = (Array.isArray(data) ? (data as { status: string }[]) : [])
    .filter((e) => e.status === "open")
    .slice(0, 3);

  const title = "게임 같이 할 사람 모집 중";
  const description = events?.length
    ? `${events.length}개 일정 모집 중 · gogoq에서 참여하세요`
    : "gogoq에서 게임 일정을 잡아보세요";
  const ogImageUrl = `/api/og?groupId=${groupId}&title=${encodeURIComponent(title)}`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      images: [{ url: ogImageUrl, width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImageUrl],
    },
  };
}

export default function GroupLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
