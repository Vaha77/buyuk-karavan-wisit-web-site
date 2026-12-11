// Sozlamalar → "Kassa qoidalari": a kassa CHIQIM category → always No / always Yes + section (lib/hisobot/kassa.ts kassaViews "auto").
import { getDb } from "@/lib/db";
import { RuleRow } from "./oy-yopish-client";
import "./oy-yopish.css";

/** Every CHIQIM section name ever used: the section choices (a new name is created on transfer). */
export const sectionNames = async () => (await getDb().hisobotRow.findMany({ where: { side: "CHIQIM", isSection: true }, distinct: ["name"], select: { name: true }, orderBy: { name: "asc" } }))
  .map(row => row.name.trim()).filter(Boolean);

/** Sozlamalar: a kassa CHIQIM category's standing rule — doim Yo'q / doim Ha + section (entries without their own decision, "auto"). */
export async function KassaRules() {
  const db = getDb();
  const [categories, rules, sections] = await Promise.all([
    db.kassaCategory.findMany({ where: { type: "OUT", archived: false }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, icon: true } }),
    db.hisobotKassaRule.findMany({ select: { categoryId: true, include: true, section: true } }),
    sectionNames(),
  ]);
  const rule = new Map(rules.map(item => [item.categoryId, item]));
  if (!categories.length) return <p className="hb-panel hb-empty">Kassada chiqim kategoriyasi yo‘q.</p>;
  return <section className="hb-panel"><h2>Kassa qoidalari (Oy yopish → kassa filtri)</h2><div className="hb-wrap"><table className="hb-table oy-table">
    <thead><tr><th>Kassa kategoriyasi (chiqim)</th><th>Hisobotga</th><th>Bo‘lim</th></tr></thead>
    <tbody>{categories.map(category => <RuleRow key={category.id} id={category.id} name={`${category.icon ?? ""} ${category.name}`.trim()} include={rule.get(category.id)?.include ?? null} section={rule.get(category.id)?.section ?? null}/>)}</tbody>
    <tfoot><tr><td colSpan={3}><datalist id="oy-sections">{sections.map(item => <option key={item} value={item}/>)}</datalist>
      <small className="hb-note">Qoida o‘z qarori yo‘q yozuvlarga qo‘llanadi (filtrda “auto”).</small></td></tr></tfoot>
  </table></div></section>;
}
