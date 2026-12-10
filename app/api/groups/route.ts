import { createClient } from "@/lib/supabase/server";
import { nanoid } from "nanoid";
import { NextResponse } from "next/server";

export async function POST(req: Request) {
  const supabase = await createClient();

  const body = await req.json().catch(() => ({}));
  const name: string | undefined = body?.name?.trim() || undefined;

  // 그룹은 gq_create_group 함수로 만든다. 로그인 상태면 함수가 그 계정을 creator로 기록한다.
  const { data, error } = await supabase.rpc("gq_create_group", {
    p_name: name ?? null,
    p_invite_code: nanoid(8),
  });

  const group = Array.isArray(data) ? data[0] : null;
  if (error || !group) {
    return NextResponse.json({ error: error?.message ?? "그룹을 만들지 못했어요." }, { status: 500 });
  }

  return NextResponse.json({ data: group });
}
