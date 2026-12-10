import ExcelJS from "exceljs";
import { requireRole } from "@/lib/auth/require-admin";
import { getDb } from "@/lib/db";
import { loadSeason, MONTH, SEASONS } from "@/lib/seh-kirim/season";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Cell = string | number | null;

/** "📥 Excel" of 📅 Mavsum: years by motor, month by month, seasons — the same numbers as the page. */
export async function GET() {
  await requireRole("SUPER_ADMIN");
  const { years, yearRows, motors, months, seasons, seasonsZ, from, to } = await loadSeason(getDb());
  const workbook = new ExcelJS.Workbook(), cur = years.at(-1)!;
  const note = `Manba: 'BK Sehdan oldi berdi', ${from} – ${to}. Faqat motorlar: HP + G (plyusovoy) / Z (minusovoy), marka farqsiz. Hisobga olinmaganlar chiqarilgan, qaytarilganlar ayirilgan.`;
  const sheet = (name: string, title: string, header: string[], data: Cell[][]) => {
    const ws = workbook.addWorksheet(name);
    ws.getCell("A1").value = title;
    ws.getCell("A1").font = { name: "Arial", bold: true, size: 14 };
    ws.getCell("A2").value = note;
    ws.getCell("A2").font = { name: "Arial", italic: true, size: 9, color: { argb: "FF5E5E66" } };
    ws.getRow(4).values = header;
    ws.getRow(4).eachCell(cell => { cell.font = { name: "Arial", bold: true, color: { argb: "FFFFFFFF" } }; cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0A0A0B" } }; });
    for (const values of data) ws.addRow(values);
    header.forEach((_, at) => { ws.getColumn(at + 1).width = at ? 12 : 20; });
    ws.views = [{ state: "frozen", xSplit: 1, ySplit: 4 }];
  };
  const yearHead = yearRows.map(row => `${row.year}${row.months ? ` (${row.months} oy)` : ""}`);
  sheet("Yillar bo'yicha", "Motorlar — yillar bo'yicha", ["Motor", "Turi", ...yearHead, ...(years.length > 1 ? [`${cur - 1}→${cur}, %`] : [])],
    [...motors.map(motor => [motor.key, motor.type === "G" ? "Plyusovoy" : "Minusovoy", ...motor.totals, ...(years.length > 1 ? [motor.change] : [])]),
      ["JAMI", null, ...yearRows.map(row => row.total)], ["Plyusovoy (G)", null, ...yearRows.map(row => row.G)], ["Minusovoy (Z)", null, ...yearRows.map(row => row.Z)]]);
  sheet("Oyma-oy", "Oyma-oy — jami motor", ["Oy", ...years.map(String)], MONTH.map((month, at) => [month, ...months.map(year => year[at])]));
  sheet("Fasllar", "Fasllar (Qish = dekabr + yanvar + fevral shu yilning)", ["Fasl", ...years.map(year => `${year} jami`), ...years.map(year => `${year} Z`)],
    SEASONS.map((season, at) => [season[0], ...seasons[at], ...seasonsZ[at]]));
  const buffer = await workbook.xlsx.writeBuffer();
  return new Response(new Uint8Array(buffer as ArrayBuffer), { headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="seh-mavsum-${years[0]}_${cur}.xlsx"`, "cache-control": "private, no-store" } });
}
