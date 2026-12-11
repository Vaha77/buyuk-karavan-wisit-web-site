import "server-only";
import { Prisma, type AdminUser } from "@/generated/prisma/client";
import { getDb } from "@/lib/db";
import { getEmployees } from "@/lib/employees/queries";
import { myDueCustomers } from "@/lib/customers/seller-queries";
import { referralLinksAreNew } from "@/lib/referrals/rules";
import { sexBadgeCount } from "@/lib/sex/queries";
import { importBadge } from "@/lib/import/service";
import { sehMonth } from "@/lib/seh-kirim/queries";

/** Badge counts for the sidebar of whichever role is signed in (each role only queries what its menu shows). */
export async function getShellData(user: AdminUser) {
  if (user.role === "SELLER") {
    const due = user.salesPersonId ? (await myDueCustomers(user).catch(error => { console.error("[shell-data] seller due count failed", error); return []; })).length : 0;
    return { dueToday: due, ...await importBadge(user) };
  }
  if (user.role === "WORKSHOP" || user.role === "STOREKEEPER") return { sexBadge: await sexBadgeCount(user) };
  const canReview = user.role === "SUPER_ADMIN" || user.role === "ADMIN";
  // One round-trip for the admin badges (runs on every admin page).
  const month = sehMonth();
  const counts = getDb().$queryRaw<Array<{ leads: number; purchases: number; corrections: number; seh: number }>>(Prisma.sql`SELECT
    (SELECT count(*) FROM "Lead" WHERE status = 'NEW')::int AS leads,
    ${canReview ? Prisma.sql`(SELECT count(*) FROM "CustomerPurchase" WHERE status = 'PENDING')::int` : Prisma.sql`0`} AS purchases,
    ${user.role === "SUPER_ADMIN" ? Prisma.sql`((SELECT count(*) FROM "WorkshopCorrectionRequest" WHERE status = 'PENDING') + (SELECT count(*) FROM "WorkshopOrder" WHERE "receivedNote" IS NOT NULL AND "receivedCheckedAt" IS NULL) + (SELECT count(*) FROM "KassaDraft" WHERE status = 'PENDING'))::int` : Prisma.sql`0`} AS corrections,
    ${user.role === "SUPER_ADMIN" ? Prisma.sql`(SELECT count(*) FROM "SehItem" i JOIN "SehMessage" m ON m.id = i."messageId" WHERE (i.direction = 'OUT' OR (i.person ~* '(abduvo|абдуво|eshobod|эшобод)' AND (i.source = 'SEH' OR i.owner IS DISTINCT FROM 'IKROMJON'))) AND i.counted AND i."kirimAt" IS NULL AND NOT m.void AND i."docDate" >= ${month.from} AND i."docDate" < ${month.to})::int` : Prisma.sql`0`} AS seh`)
    .then(rows => rows[0]).catch(error => { console.error("[shell-data] admin badge counts failed", error); return { leads: 0, purchases: 0, corrections: 0, seh: 0 }; });
  const staff = user.role === "SUPER_ADMIN" ? getEmployees().catch(error => { console.error("[shell-data] employees failed", error); return []; }) : [];
  const [{ leads, purchases, corrections, seh }, sexBadge, employees, importData] = await Promise.all([counts, sexBadgeCount(user), staff, importBadge(user)]);
  return { ...importData, employees: employees.filter(item => !item.archived).map(({ id, name, debt }) => ({ id, name, debt })), newLeads: leads, pendingPurchases: purchases + corrections, linksBadge: referralLinksAreNew(), sexBadge, sehKirimBadge: seh };
}
