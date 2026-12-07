import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth/authOptions";
import { WhatsAppQueue } from "@/components/dashboard/WhatsAppQueue";
import type { UserRole } from "@/types/user";
const LISTINGS_ROLES: UserRole[] = ["admin", "real_estate_officer", "project_manager"];
export default async function WhatsAppQueuePage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login?callbackUrl=%2Fdashboard%2Fwhatsapp-queue");
  if (!LISTINGS_ROLES.includes(session.user.role)) redirect("/dashboard");
  return <WhatsAppQueue />;
}
