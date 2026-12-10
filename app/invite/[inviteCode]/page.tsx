import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";

type Props = {
  params: Promise<{ inviteCode: string }>;
};

export default async function InvitePage({ params }: Props) {
  const { inviteCode } = await params;
  const supabase = await createClient();

  const { data: groupId } = await supabase.rpc("gq_find_group_by_invite", {
    p_code: inviteCode,
  });

  if (typeof groupId !== "string") {
    redirect("/");
  }

  redirect(`/group/${groupId}`);
}
