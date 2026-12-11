import "server-only";
// The seh bot (@krimchiqimyordamchibot, SEH_BOT_TOKEN): it only reads the two groups, it never writes to them;
// notices go to the Super Admin's private chat only (lib/seh-kirim/core.ts).
import { createHash } from "node:crypto";
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { syncSehMessages } from "@/lib/hisobot/sync";
import { SITE_URL } from "@/lib/site-url";
import { createSehBot, type AiRow } from "./core";

const token = () => process.env.SEH_BOT_TOKEN?.trim();
/** The webhook's secret_token, derived from the token (no second env value). */
export const sehSecret = () => { const value = token(); return value ? createHash("sha256").update(`seh:${value}`).digest("hex") : undefined; };

export async function sehTg(method: string, payload: Record<string, unknown>) {
  if (!token()) throw new Error("SEH_BOT_TOKEN is not configured");
  const response = await fetch(`https://api.telegram.org/bot${token()}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload), cache: "no-store", signal: AbortSignal.timeout(15_000) });
  const body = await response.json().catch(() => null) as { ok?: boolean; result?: unknown; description?: string; parameters?: { retry_after?: number } } | null;
  // The description is Telegram's text (never the token).
  if (!body?.ok) throw Object.assign(new Error(`Seh bot ${method} failed: ${body?.description ?? response.status}`), { retryAfter: body?.parameters?.retry_after });
  return body.result;
}

const schema = z.object({ rows: z.array(z.object({ date: z.string().nullable(), name: z.string(), qty: z.number().nullable(), unit: z.enum(["dona", "kg", "m"]).nullable(), direction: z.enum(["OUT", "IN"]).nullable(), person: z.string().nullable() })) });
const PROMPT = `Sen ombor yordamchisisan: seh (ustaxona) yoki UCS guruhidagi xabarni tovar qatorlariga ajratasan (o‘zbekcha lotin/kirill, ruscha aralash).
- Har bir tovar — bitta qator. name: tovar nomi aynan yozilgandek ("Br+15G uzi", "DD 160 A"), soni va izohsiz.
- qty: faqat xabarda yozilgan son. "= 5ta" → 5, "= 2*1581" → 2 (birinchi son — soni). Son yozilmagan bo‘lsa null. Hech qachon o‘ylab topma, hisoblama.
- unit: kg / m bo‘lsa shu, aks holda dona.
- date: xabardagi sana "DD.MM" ("29.11", "8 ноябрда" → "08.11"); yo‘q bo‘lsa null.
- direction: tovar seh/UCS'dan bizga chiqsa OUT ("Abduvohit aka oldi", "Tohir akaga", "Эшободга бердик"); bizdan ularga kelsa IN ("Abduvohit akadan oldim", "Эшободдан келди/олдик"). Aniq bo‘lmasa null.
- person: kim oldi / kimga ("Abduvohit aka", "Эшобод (Адхамака)"); yo‘q bo‘lsa null.
Faqat JSON qaytar.`;

async function analyze(text: string): Promise<AiRow[]> {
  if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not configured");
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 20_000, maxRetries: 0 });
  const response = await openai.responses.parse({ model: "gpt-4.1-mini", store: false, max_output_tokens: 1500, input: [{ role: "system", content: PROMPT }, { role: "user", content: JSON.stringify(text.slice(0, 3000)) }], text: { format: zodTextFormat(schema, "seh_rows") } });
  if (!response.output_parsed) throw new Error("Seh bot analysis returned nothing");
  return response.output_parsed.rows;
}

export const sehBot = () => createSehBot({ db: getDb(), secret: sehSecret(), analyze, tg: sehTg, siteUrl: SITE_URL, onChange: ids => syncSehMessages(getDb(), ids) });
