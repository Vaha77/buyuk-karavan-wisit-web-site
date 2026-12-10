import type { Metadata } from "next";
import { Suspense } from "react";
import type { AdminUser } from "@/generated/prisma/client";
import { requireSeller } from "@/lib/auth/require-admin";
import { customerLeaderboard, myDashboardAgent, myDashboardCore, myStats } from "@/lib/customers/seller-queries";
import { getSellerQueue } from "@/lib/sex/queries";
import { SehQueue } from "@/components/admin/sex/seh-queue";
import { getSellerRanking } from "@/lib/sales-plan/queries";
import { tashkentYearMonth } from "@/lib/dashboard/period";
import { MONTHS_LONG } from "@/lib/dashboard/format";
import { NotLinked } from "@/components/admin/bklead/not-linked";
import { CustomersBlock, DynamicsBlock, LeadsBlock, MarjaBlock, PlanBlock, RankCard, TodayBlock } from "@/components/admin/bklead/seller-dashboard";
import { CustomerLeaderboard } from "@/components/admin/bklead/customer-leaderboard";
import { BlockSkeleton } from "@/components/admin/skeletons";
import { sellerChat } from "@/lib/customers/seller-telegram";
import { TelegramLink } from "@/components/admin/sex/telegram-link";
import "@/components/admin/sex/sex.css";
import { PageMotion } from "@/components/page-motion";

export const metadata: Metadata = { title: "Mening dashboardim | BUYUK KARAVAN" };

type User = Pick<AdminUser, "id" | "role" | "salesPersonId">;
type Now = { year: number; month: number };

// Each block awaits only its own data and streams in on its own (Reja and Bugun first); every loader is scoped to the seller.
async function Plan({ user, now }: { user: User; now: Now }) { return <PlanBlock plan={(await myDashboardCore(user, now)).plan} month={now.month}/>; }
async function Rank({ user }: { user: User }) { const { periodName, me } = await getSellerRanking(user.salesPersonId); return <RankCard me={me} periodName={periodName}/>; }
async function Today({ user, now }: { user: User; now: Now }) {
  const [stats, agent] = await Promise.all([myStats(user, now.year), myDashboardAgent(user, now)]);
  return <TodayBlock due={stats.due} pending={stats.pendingCount} newLeads={agent.newLeads}/>;
}
async function Customers({ user, now }: { user: User; now: Now }) { return <CustomersBlock data={await myDashboardCore(user, now)}/>; }
async function Dynamics({ user, now }: { user: User; now: Now }) { return <DynamicsBlock data={await myDashboardCore(user, now)} now={now}/>; }
async function AgentBlocks({ user, now }: { user: User; now: Now }) {
  const { leads, marja } = await myDashboardAgent(user, now);
  return <>{leads && <LeadsBlock leads={leads}/>}{marja && <MarjaBlock marja={marja}/>}</>;
}
/** Shown only while no Telegram chat is linked: the messages (orders, purchases, reminders) need it. */
async function TelegramPrompt({ user }: { user: User }) {
  if (await sellerChat({ userId: user.id })) return null;
  return <section className="bk-card" aria-labelledby="md-tg" style={{ display: "grid", gap: 8 }}><div><h2 id="md-tg">Telegram’ni ulang</h2><span className="bk-muted">Zakaz tayyor bo‘lganda, xarid tasdiqlanganda va qo‘ng‘iroq vaqtida bot sizga xabar yuboradi.</span></div><TelegramLink linked={false}/></section>;
}
async function Queue({ user }: { user: User }) { return <SehQueue {...await getSellerQueue(user.id)} limit={5}/>; }
async function Leaders({ user, now }: { user: User; now: Now }) { return <CustomerLeaderboard rows={await customerLeaderboard(user, now)} year={now.year}/>; }

export default async function MyDashboardPage() {
  const { user } = await requireSeller();
  if (!user.salesPersonId) return <NotLinked/>;
  const now = tashkentYearMonth();
  const firstName = user.name.trim().split(/\s+/)[0] || user.name;
  return <div className="bk">
    <div className="bk-head"><div><h1>Mening dashboardim</h1><p className="bk-muted">Salom, {firstName} · {MONTHS_LONG[now.month - 1]} {now.year}</p></div></div>
    <Suspense fallback={null}><TelegramPrompt user={user}/></Suspense>
    <Suspense fallback={<BlockSkeleton height={130}/>}><Plan user={user} now={now}/></Suspense>
    <Suspense fallback={<BlockSkeleton height={60}/>}><Rank user={user}/></Suspense>
    <Suspense fallback={<BlockSkeleton height={110}/>}><Today user={user} now={now}/></Suspense>
    <Suspense fallback={<BlockSkeleton height={220}/>}><Customers user={user} now={now}/></Suspense>
    <Suspense fallback={<BlockSkeleton height={380}/>}><Dynamics user={user} now={now}/></Suspense>
    <Suspense fallback={null}><AgentBlocks user={user} now={now}/></Suspense>
    <Suspense fallback={<BlockSkeleton height={260}/>}><Queue user={user}/></Suspense>
    <Suspense fallback={<BlockSkeleton height={300}/>}><Leaders user={user} now={now}/></Suspense>
    <PageMotion/>
  </div>;
}
