import ExcelJS from "exceljs";
import { requireRole } from "@/lib/auth/require-admin";
import { byStatus, searchRows, summarize } from "@/lib/seh-kirim/core";
import { getSehRows, sehMonth } from "@/lib/seh-kirim/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Seh oldi-berdi Excel: one tab (Seh or UCS) and one month — the rows, then "Oy yakuni". */
export async function GET(request: Request) {
  await requireRole("SUPER_ADMIN");
  const params = new URL(request.url).searchParams;
  const source = params.get("src") === "ucs" ? "UCS" : "SEH", month = sehMonth(params.get("month") ?? undefined);
  const rows = byStatus(searchRows(await getSehRows(source, month), params.get("q") ?? undefined), params.get("status") ?? undefined).filter(row => !row.void);
  // Excel has no time zone: write the Tashkent wall-clock date.
  const local = (date: Date) => new Date(date.getTime() + 5 * 3_600_000);
  const workbook = new ExcelJS.Workbook();
  const list = workbook.addWorksheet(source === "SEH" ? "Ikromjon seh" : "UCS");
  list.columns = [{ header: "Sana", key: "date", width: 12 }, { header: "Nomi", key: "name", width: 40 }, { header: "Soni", key: "qty", width: 9 }, { header: source === "SEH" ? "Kim oldi" : "Kimga", key: "person", width: 22 }, { header: "Kirim", key: "kirim", width: 12 }, { header: "Narx", key: "price", width: 11 }, { header: "Summa", key: "sum", width: 13 }, { header: "Mijoz / izoh", key: "buyer", width: 24 }];
  for (const row of [...rows].reverse()) list.addRow({ date: local(row.docDate), name: row.name, qty: row.qty, person: row.person ?? "", kirim: row.kirimAt ? `✓ ${local(row.kirimAt).toISOString().slice(5, 10).split("-").reverse().join(".")}` : "", price: row.kirimPrice ?? "", sum: row.kirimSum ?? "", buyer: row.buyer ?? "" });
  list.getColumn("date").numFmt = "dd.mm.yyyy";
  for (const key of ["price", "sum"]) list.getColumn(key).numFmt = "#,##0.00";
  const sum = workbook.addWorksheet("Oy yakuni");
  sum.columns = [{ header: "Nomi", key: "name", width: 40 }, { header: "Chiqdi", key: "out", width: 10 }, { header: "Kirim", key: "kirim", width: 10 }, { header: "Farq", key: "diff", width: 10 }];
  for (const total of summarize(rows, source)) sum.addRow(total);
  for (const sheet of [list, sum]) { sheet.getRow(1).font = { bold: true }; sheet.views = [{ state: "frozen", ySplit: 1 }]; }
  const buffer = await workbook.xlsx.writeBuffer();
  return new Response(new Uint8Array(buffer as ArrayBuffer), { headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="seh-oldi-berdi-${source.toLowerCase()}-${month.key}.xlsx"`, "cache-control": "private, no-store" } });
}
