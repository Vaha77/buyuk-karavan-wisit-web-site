import ExcelJS from "exceljs";
import { requireAdmin } from "@/lib/auth/require-admin";
import { getDb } from "@/lib/db";
import { excelSheet } from "@/lib/hisobot/core";
import { getMonthRows, loadHisobot } from "@/lib/hisobot/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FILL = { KIRIM: "FFD7F34A", CHIQIM: "FFF9C6D3" } as const;

/** "📥 Excel" (?ym=YYYY-MM): the month as the original sheet — A–E kirim, F–J chiqim, K izoh (kirim / chiqim); jami formulas (core.ts excelSheet). */
export async function GET(request: Request) {
  if ((await requireAdmin()).role !== "SUPER_ADMIN") return new Response(null, { status: 404 });
  const ym = new URL(request.url).searchParams.get("ym") ?? "";
  const { months, chain } = await loadHisobot();
  const at = months.findIndex(month => month.ym === ym);
  if (at < 0) return new Response("Oy topilmadi", { status: 404 });
  const [meta, rows] = await Promise.all([getDb().hisobotMonth.findUniqueOrThrow({ where: { id: months[at].id }, select: { title: true, sheetName: true } }), getMonthRows(months[at].id)]);
  const { rows: cells, sections, totalRow } = excelSheet({ title: meta.title, astatka: chain[at].astatka, kirim: rows.filter(row => row.side === "KIRIM"), chiqim: rows.filter(row => row.side === "CHIQIM") });
  const workbook = new ExcelJS.Workbook(), ws = workbook.addWorksheet(meta.sheetName.replace(/[*?:\\/[\]]/g, " ").slice(0, 31) || ym);
  for (const values of cells) ws.addRow(values);
  ws.getRow(1).font = { bold: true, size: 14 };
  ws.getRow(2).font = { bold: true };
  ws.getRow(totalRow).font = { bold: true };
  for (const [line, side] of sections) for (let column = side === "KIRIM" ? 1 : 6, end = column + 4; column <= end; column++) {
    const cell = ws.getRow(line).getCell(column);
    cell.font = { bold: true };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILL[side] } };
  }
  [10, 34, 8, 11, 13, 10, 34, 8, 11, 13, 22].forEach((width, index) => { ws.getColumn(index + 1).width = width; });
  for (const column of [4, 5, 9, 10, 11]) ws.getColumn(column).numFmt = "#,##0.##";
  ws.views = [{ state: "frozen", ySplit: 2 }];
  const buffer = await workbook.xlsx.writeBuffer();
  return new Response(new Uint8Array(buffer as ArrayBuffer), { headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="hisobot-${ym}.xlsx"`, "cache-control": "private, no-store" } });
}
