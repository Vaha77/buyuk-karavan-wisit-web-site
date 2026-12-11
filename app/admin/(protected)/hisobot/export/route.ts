import ExcelJS from "exceljs";
import { requireAdmin } from "@/lib/auth/require-admin";
import { getDb } from "@/lib/db";
import { excelSheet } from "@/lib/hisobot/core";
import { bossRow, dateText } from "@/lib/hisobot/live";
import { getMonthRows, getOyYopish, loadHisobot } from "@/lib/hisobot/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FILL = { KIRIM: "FFD7F34A", CHIQIM: "FFF9C6D3" } as const;

const xlsx = async (workbook: ExcelJS.Workbook, name: string) => new Response(new Uint8Array(await workbook.xlsx.writeBuffer() as ArrayBuffer), { headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="${name}.xlsx"`, "cache-control": "private, no-store" } });

/** "📥 Excel" (?ym=YYYY-MM): the month as the original sheet — A–E kirim, F–J chiqim, K izoh (kirim / chiqim); jami formulas (core.ts excelSheet).
 *  &view=boss: only sana / nomi / dona / narx / jami (lib/hisobot/live.ts bossRow), no izoh. &list=pending: "Oy yopish" Ro'yxat. */
export async function GET(request: Request) {
  if ((await requireAdmin()).role !== "SUPER_ADMIN") return new Response(null, { status: 404 });
  const params = new URL(request.url).searchParams, ym = params.get("ym") ?? "", boss = params.get("view") === "boss";
  if (params.get("list") === "pending" && /^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) {
    const { pending } = await getOyYopish(ym), workbook = new ExcelJS.Workbook(), ws = workbook.addWorksheet(`Ochiq ${ym}`);
    ws.addRow(["Guruh sanasi", "Manba", "Nomi", "Soni", "Chiqargan", "Olgan (guruhda)", "Holat", "Izoh", "Oldingi oydan"]).font = { bold: true };
    for (const item of pending) ws.addRow([dateText(item.groupDate), item.source, item.name, item.qty, item.author, item.receiver, item.status, item.note, item.carried ? "ha" : null]);
    [12, 8, 34, 8, 18, 22, 14, 30, 12].forEach((width, index) => { ws.getColumn(index + 1).width = width; });
    return xlsx(workbook, `oy-yopish-${ym}`);
  }
  const { months, chain } = await loadHisobot();
  const at = months.findIndex(month => month.ym === ym);
  if (at < 0) return new Response("Oy topilmadi", { status: 404 });
  const [meta, rows] = await Promise.all([getDb().hisobotMonth.findUniqueOrThrow({ where: { id: months[at].id }, select: { title: true, sheetName: true } }), getMonthRows(months[at].id)]);
  const side = (name: string) => boss ? rows.filter(row => row.side === name && !row.isAstatka).map(row => ({ ...bossRow(row), note: null })) : rows.filter(row => row.side === name);
  const { rows: cells, sections, totalRow } = excelSheet({ title: meta.title, astatka: chain[at].astatka, kirim: side("KIRIM"), chiqim: side("CHIQIM") });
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
  return xlsx(workbook, `hisobot-${ym}${boss ? "-boss" : ""}`);
}
