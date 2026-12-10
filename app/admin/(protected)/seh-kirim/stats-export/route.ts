import ExcelJS from "exceljs";
import { requireRole } from "@/lib/auth/require-admin";
import { getDb } from "@/lib/db";
import { FAMILIES, FAMILY_LABEL, loadStats, monthLabel, sehMotorStats, statsPeriod, topBuyers, ucsStats, type Line } from "@/lib/seh-kirim/stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TYPE: Record<string, string> = { G: "Plyusovoy", Z: "Minusovoy" };
type Cell = string | number | null;

/** "📥 Statistika Excel": the same tab and period as the page; sheets as in "Claude outputs/Seh_motor_statistika…" / "UCS_statistika….xlsx". */
export async function GET(request: Request) {
  await requireRole("SUPER_ADMIN");
  const params = new URL(request.url).searchParams, get = (key: string) => params.get(key) ?? undefined;
  const source = get("src") === "ucs" ? "UCS" : "SEH";
  const { rows, months } = await loadStats(getDb(), source, statsPeriod({ period: get("period"), from: get("from"), to: get("to") }));
  const span = `${monthLabel(months[0])} – ${monthLabel(months.at(-1)!)}`;
  const note = source === "SEH"
    ? `Manba: Telegram 'BK Sehdan oldi berdi' guruhi, ${span}. Sexdan chiqqan. Marka farqsiz: HP + G (plyusovoy) / Z (minusovoy). Hisobga olinmaganlar chiqarilgan, qaytarilganlar ayirilgan.`
    : `Manba: Telegram 'Ucs Oldi berdi' guruhi, ${span}. 'Berildi' = UCS zavoddan bizga berilgan; 'Keldi' = bizdan UCS'ga kelgan. Model harfi (A/T) farqsiz birlashtirilgan, to'liq model 'Model bo'yicha (A-T)' varag'ida.`;
  const workbook = new ExcelJS.Workbook();
  const blank = (value: number) => value || null;

  /** Title (row 1), the note (row 2), the dark header (row 4), then the rows; frozen at the header and the name columns. */
  const sheet = (name: string, title: string, header: string[], data: Cell[][], fixed = 1) => {
    const ws = workbook.addWorksheet(name);
    ws.getCell("A1").value = title;
    ws.getCell("A1").font = { name: "Arial", bold: true, size: 14 };
    ws.getCell("A2").value = note;
    ws.getCell("A2").font = { name: "Arial", italic: true, size: 9, color: { argb: "FF5E5E66" } };
    ws.getRow(4).values = header;
    ws.getRow(4).eachCell(cell => { cell.font = { name: "Arial", bold: true, color: { argb: "FFFFFFFF" } }; cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0A0A0B" } }; });
    for (const values of data) ws.addRow(values);
    const last = ws.lastRow;
    if (last && data.length && String(data.at(-1)![0]).toUpperCase() === "JAMI") last.font = { bold: true };
    header.forEach((_, at) => { ws.getColumn(at + 1).width = at < fixed ? (at ? 12 : 26) : 11; });
    ws.views = [{ state: "frozen", xSplit: fixed, ySplit: 4 }];
  };
  const round = (value: number) => Math.round(value * 1000) / 1000;
  /** One row per line (name columns, months, Jami), then the JAMI row. */
  const monthly = (lines: Line[], label: (line: Line) => Cell[] = line => [line.label]) => {
    const names = label({ key: "", label: "", cells: [], total: 0 }).length;
    return [...lines.map(line => [...label(line), ...line.cells.map(blank), line.total]),
      ["JAMI", ...Array<Cell>(names - 1).fill(null), ...months.map((_, at) => round(lines.reduce((total, line) => total + line.cells[at], 0))), round(lines.reduce((total, line) => total + line.total, 0))]];
  };
  const head = (first: string[]) => [...first, ...months.map(monthLabel), "Jami"];
  const top3 = (month: { month: string; top: Array<{ label: string; qty: number }> }) => [monthLabel(month.month), ...[0, 1, 2].map(place => month.top[place] ? `${month.top[place].label} — ${month.top[place].qty} ta` : null)];

  if (source === "SEH") {
    const seh = sehMotorStats(rows, months), motor = (line: Line) => [line.label, TYPE[line.key.slice(-1)]];
    sheet("Har oy TOP-3", "Har oyda eng ko'p ketgan motorlar", ["Oy", "1-o'rin", "2-o'rin", "3-o'rin", "Plyusovoy jami", "Minusovoy jami", "Hammasi"], seh.monthly.map(month => [...top3(month), month.G, month.Z, month.total]));
    sheet("Motorlar — oylik", "Motorlar oyma-oy (agregat + kompressor)", head(["Motor", "Turi"]), monthly(seh.heat, motor), 2);
    sheet("Agregat", "Faqat agregatlar (havoli/vadinoy/chiller)", head(["Motor", "Turi"]), monthly(sehMotorStats(rows, months, "AGREGAT").heat, motor), 2);
    sheet("Kompressor", "Faqat kompressor o'zi (uzi)", head(["Motor", "Turi"]), monthly(sehMotorStats(rows, months, "KOMPRESSOR").heat, motor), 2);
    sheet("Bitzer va boshqa", "Bitzer va G/Z harfsiz motorlar", head(["Motor", "Turi"]), monthly([...seh.bitzer, ...seh.otherHp], line => [line.label, "—"]), 2);
  } else {
    const ucs = ucsStats(rows, months);
    sheet("Har oy TOP-3", "Har oyda UCS'dan eng ko'p olingan modellar", ["Oy", "1-o'rin", "2-o'rin", "3-o'rin", ...FAMILIES, "Jami"], ucs.monthTop.map((month, at) => [...top3(month), ...ucs.monthly.map(line => line.cells[at]), ucs.monthly.reduce((total, line) => total + line.cells[at], 0)]));
    sheet("Berildi — oylik", "UCS'dan berilgan: isparitel (DD/DJ) va kondensator (FN/FNV)", head(["Model"]), monthly(ucs.heat));
    sheet("Turlar bo'yicha", "Tur bo'yicha jami (oylik)", head(["Tur"]), monthly(ucs.monthly, line => [FAMILY_LABEL[line.key]]));
    sheet("Kimga berildi", "Kimga berildi (tur | kim)", head(["Tur | Kim"]), monthly(ucs.partyByFamily));
    sheet("Model bo'yicha (A-T)", "To'liq model (A/T harfi bilan)", head(["Model"]), monthly(ucs.withVariant));
    sheet("Berildi — boshqa", "Berilgan: motor, ventilyator va b.", head(["Model"]), monthly(ucs.other));
    sheet("Keldi (UCS'ga)", "Bizdan UCS'ga kelgan: motor, resiver, ventilyator", head(["Model"]), monthly(ucs.came));
  }
  sheet("Kimga sotildi", "Kimga sotildi (mijoz bo'yicha)", ["Mijoz", "Soni", "Summa"], topBuyers(rows, Infinity).map(item => [item.buyer, item.qty, item.sum]));
  const buffer = await workbook.xlsx.writeBuffer();
  return new Response(new Uint8Array(buffer as ArrayBuffer), { headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="${source === "SEH" ? "seh-motor" : "ucs"}-statistika-${months[0]}_${months.at(-1)}.xlsx"`, "cache-control": "private, no-store" } });
}
