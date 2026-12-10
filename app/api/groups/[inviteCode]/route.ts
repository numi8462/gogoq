import { createClient } from "@/lib/supabase/server";
import { NextResponse } from "next/server";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ inviteCode: string }> },
) {
  const { inviteCode } = await params;
  const supabase = await createClient();

  const { data, error } = await supabase.rpc("gq_find_group_by_invite", {
    p_code: inviteCode,
  });

  if (error || typeof data !== "string") {
    return NextResponse.json(
      { error: "그룹을 찾을 수 없어요." },
      { status: 404 },
    );
  }

  return NextResponse.json({ data: { id: data } });
}
