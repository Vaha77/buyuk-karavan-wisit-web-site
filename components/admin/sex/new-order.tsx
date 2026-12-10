"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createAgregatOrderAction, createZapchastOrderAction, resendTelegramAction, type SexActionResult } from "@/app/admin/(sex)/seh/actions";
import { personalKeyboard, personalMessage, type BotOrder } from "@/lib/sex/bot-text";
import { formatSignedUsd, formatUsd } from "@/lib/prays/rules";
import { ASSEMBLIES, condenserWarning, quoteZborka, type Assembly, type ZborkaCatalog } from "@/lib/sex/zborka";
import { standardCondenser } from "@/lib/sex/categories";
import { PartRows, PurposePicker } from "./orders-board";
import { BusyLabel, LinkButton, PendingArea, startNavigationProgress } from "@/components/admin/feedback";

type Option = { id: string; name: string };
export type PartChoice = { id: string; label: string; group?: string; basePriceUsd?: number | null };
type Seller = Option & { salesPersonId: string | null };
/** sellers: "Sotuvchi nomidan" (WORKSHOP) — pick the seller first; customers carry their owner; hidePrices: no price anywhere. */
type Props = { type: "agregat" | "zapchast"; userName: string; catalog: ZborkaCatalog; parts: PartChoice[]; customers: Array<Option & { ownerId?: string | null }>; sellers?: Seller[]; initialSeller?: string | null; hidePrices?: boolean };
type FormProps = Props & { forSeller: Seller | null };
const today = () => new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);

/** Outcome of "Buyurtma berish": saved on the site, then sent to the Seh mas’uli in Telegram (never to the group). */
type SentResult = { ok: boolean; tone: "ok" | "warn" | "error"; text: string; orderId?: string; number?: string; retry?: boolean };
const sentText = (number: string) => `✓ ${number} seh mas’uliga yuborildi`;
function sentResult(response: SexActionResult, label: "Zakaz" | "Zayavka"): SentResult {
  if (!response.ok) return { ok: false, tone: "error", text: response.error };
  const number = response.number ?? "", base = { ok: true, orderId: response.id, number };
  if (response.telegram === "no-recipients") return { ...base, tone: "warn", text: `⚠️ ${label} saytda saqlandi, lekin seh mas’uli Telegramga ulanmagan` };
  if (response.telegram === "failed") return { ...base, tone: "warn", text: "⚠️ Telegramga yuborilmadi", retry: true };
  return { ...base, tone: "ok", text: sentText(number) };
}
const newRequestId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);
/**
 * One submit at a time: a ref blocks a second click before React re-renders the disabled button, and the requestId
 * (new after every created order) lets the server return the same order instead of creating a second one.
 */
function useSubmitOnce() {
  const busy = useRef(false);
  const [requestId, setRequestId] = useState(newRequestId);
  return { busy, requestId, renew: () => setRequestId(newRequestId()) };
}
/** "⚠️ Bu zakaz 1 daqiqa oldin yuborilgan (#0002). Baribir yana yuborasizmi?" [Ha, yuborish] [Yo‘q]. */
function DuplicateQuestion({ text, busy, onYes, onNo }: { text: string; busy: boolean; onYes: () => void; onNo: () => void }) {
  return <div className="sx-note" role="alertdialog" aria-label="Takroriy zakaz" style={{ display: "grid", gap: 8, fontSize: 13 }}>
    <span>{text}</span>
    <span className="sx-actions"><button type="button" className="sx-btn is-sm is-primary" disabled={busy} onClick={onYes}><BusyLabel busy={busy}>Ha, yana yuborish</BusyLabel></button><button type="button" className="sx-btn is-sm" disabled={busy} onClick={onNo}>Yo‘q</button></span>
  </div>;
}

/** Result line under the order card (yellow when Telegram did not get it); a failed delivery can be retried here. */
function SentNote({ result, onResent }: { result: SentResult; onResent: (next: SentResult) => void }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const retry = () => startTransition(async () => {
    setError("");
    const response = await resendTelegramAction(result.orderId);
    if (response.ok) onResent({ ...result, tone: "ok", text: sentText(result.number ?? ""), retry: false }); else setError(response.error);
  });
  return <p className={`sx-note ${result.tone === "ok" ? "is-ok" : result.tone === "warn" ? "" : "is-error"}`} role={result.tone === "error" ? "alert" : "status"}>
    {result.text}{result.retry && result.orderId && <> · <button type="button" className="sx-btn is-sm" style={{ height: 26 }} disabled={pending} onClick={retry}><BusyLabel busy={pending} busyText="Yuborilmoqda…">qayta yuborish</BusyLabel></button></>}{error && <> ({error})</>}
  </p>;
}

/** Price block of the order card: price-list price only (the workshop sells to the seller at prays price) and the change from the standard. */
function PriceBlock({ base, delta, negotiated = false }: { base: number; delta: number | null; negotiated?: boolean }) {
  return <>
    <div className="sx-total"><span>Prays narxi</span><strong>{negotiated ? "kelishiladi" : formatUsd(base)}</strong></div>
    {delta !== null && delta !== 0 && <span className="sx-muted" style={{ fontWeight: 700, color: "#ecc96b" }}>Standartdan {formatSignedUsd(Math.round(delta * 100) / 100)} (prays narxida)</span>}
  </>;
}

/** Date as kk.oo.yyyy text (the native date input shows the browser locale, e.g. Russian "дд.мм.гггг"); `onChange` gets YYYY-MM-DD or "". */
function DateField({ label, value, onChange }: { label: React.ReactNode; value: string; onChange: (iso: string) => void }) {
  const [text, setText] = useState(value ? value.split("-").reverse().join(".") : "");
  const parse = (raw: string) => {
    const match = raw.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    if (!match) return "";
    const iso = `${match[3]}-${match[2]}-${match[1]}`, date = new Date(`${iso}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === iso && iso >= today() ? iso : "";
  };
  const invalid = text.length === 10 && !parse(text);
  return <label className="sx-field">{label}
    <input value={text} inputMode="numeric" placeholder="kk.oo.yyyy" maxLength={10} aria-invalid={invalid} style={invalid ? { borderColor: "#fb7185" } : undefined}
      onChange={event => { const digits = event.target.value.replace(/\D+/g, "").slice(0, 8); const next = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join("."); setText(next); onChange(parse(next)); }}/>
    {invalid && <small style={{ color: "#fb7185" }}>Sanani kk.oo.yyyy ko‘rinishida kiriting (bugundan oldin emas)</small>}
  </label>;
}

/** "Kim uchun? *": search + avatar rows; the chosen seller stays on top with "Almashtirish". */
function SellerPicker({ sellers, value, onChange }: { sellers: Seller[]; value: Seller | null; onChange: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const avatar = (name: string) => <span aria-hidden style={{ width: 30, height: 30, borderRadius: "50%", display: "grid", placeItems: "center", flex: "none", background: "var(--lime)", color: "var(--ink)", fontWeight: 800 }}>{name.trim().charAt(0).toUpperCase()}</span>;
  const shown = sellers.filter(seller => seller.name.toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="sx-card" style={{ gap: 10 }}>
    <span className="sx-section-label">Kim uchun? *</span>
    {value ? <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>{avatar(value.name)}<b style={{ flex: 1, fontSize: 16 }}>{value.name}</b><button type="button" className="sx-btn is-md" onClick={() => onChange("")}>Almashtirish</button></div> : <>
      <input className="sx-input" value={query} onChange={event => setQuery(event.target.value)} placeholder="Sotuvchini qidirish" aria-label="Sotuvchini qidirish"/>
      <div className="sx-pick-list" role="list">{shown.length ? shown.map(seller => <button key={seller.id} type="button" role="listitem" style={{ flexDirection: "row", alignItems: "center", gap: 10 }} onClick={() => { onChange(seller.id); setQuery(""); }}>{avatar(seller.name)}<span>{seller.name}</span></button>) : <span className="sx-muted">Topilmadi</span>}</div>
    </>}
  </div>;
}

export function NewOrder(props: Props) {
  const router = useRouter();
  // Switching Zborka ↔ Zapchast keeps the current form visible (dimmed) until the other one is ready.
  const [switching, startSwitch] = useTransition();
  const [sellerId, setSellerId] = useState(props.initialSeller ?? "");
  const forSeller = props.sellers?.find(seller => seller.id === sellerId) ?? null;
  // The chosen seller's own customers only.
  const form: FormProps = { ...props, forSeller, customers: props.sellers ? props.customers.filter(item => !!forSeller?.salesPersonId && item.ownerId === forSeller.salesPersonId) : props.customers };
  const href = (type: string) => `/admin/seh/new?type=${type}${props.sellers ? `&for=seller${sellerId ? `&seller=${sellerId}` : ""}` : ""}`;
  return <div className="sx">
    <div className="sx-head">
      <div><span className="sx-crumb">Seh / {props.type === "agregat" ? "Zborka buyurtmasi" : "Zapchast zayavkasi"}</span><h1>{props.type === "agregat" ? "Zborka buyurtmasi" : "Sehdan olish"}</h1><p className="sx-lead">{props.type === "agregat" ? "Prays bo‘yicha tanlang — buyurtma seh Telegram guruhiga avtomatik ketadi" : "Zayavka → Seh beradi → Krim qilinadi. Har qadamni bitta odam tasdiqlaydi."}</p></div>
      <div className="sx-actions">
        <div className="sx-tabs" role="tablist" aria-label="Zakaz turi">{(["agregat", "zapchast"] as const).map(type => <button key={type} type="button" role="tab" className="sx-tab" aria-selected={props.type === type} disabled={switching} onClick={() => { if (type === props.type) return; startNavigationProgress(); startSwitch(() => router.push(href(type))); }}>{type === "agregat" ? "Zborka (agregat)" : "Zapchast"}</button>)}</div>
        <LinkButton className="sx-btn is-outline" href="/admin/seh">Zakazlar ro‘yxati →</LinkButton>
      </div>
    </div>
    {props.sellers && <SellerPicker sellers={props.sellers} value={forSeller} onChange={setSellerId}/>}
    {props.hidePrices && <p className="sx-pill is-yellow" role="note" style={{ margin: 0, borderRadius: 10, padding: "8px 12px", whiteSpace: "normal", fontSize: 13 }}>Narxlar sehga ko‘rinmaydi — prays narxi sotuvchiga chiqadi</p>}
    <PendingArea pending={switching}>{props.type === "agregat" ? <AgregatForm {...form}/> : <ZapchastForm {...form}/>}</PendingArea>
  </div>;
}

function AgregatForm({ userName, catalog, customers, sellers, forSeller, hidePrices }: FormProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [groupKey, setGroupKey] = useState(catalog.groups[0]?.key ?? "");
  const group = catalog.groups.find(item => item.key === groupKey) ?? catalog.groups[0];
  const [modelKey, setModelKey] = useState(group?.models[0]?.key ?? "");
  const model = group?.models.find(item => item.key === modelKey) ?? group?.models[0];
  const [assembly, setAssembly] = useState<Assembly>("vz");
  const [hp, setHp] = useState<string | null>(null), [condenserId, setCondenserId] = useState<string | null>(null), [fnCat, setFnCat] = useState<string | null>(null);
  // Chiller: no ready scheme — composition is required, the price is typed or left empty ("kelishiladi").
  const [composition, setComposition] = useState(""), [manualPrice, setManualPrice] = useState("");
  const [qty, setQty] = useState("1"), [dueDate, setDueDate] = useState(""), [purpose, setPurpose] = useState<"SHOP" | "CLIENT">("CLIENT"), [customer, setCustomer] = useState(""), [note, setNote] = useState("");
  const [result, setResult] = useState<SentResult | null>(null);
  const [duplicate, setDuplicate] = useState<string | null>(null);
  const { busy: submittingRef, requestId, renew } = useSubmitOnce();
  const available = (key: Assembly) => key === "ch" ? !!model : !!model?.[key];
  const manualNumber = manualPrice.trim() ? Number(manualPrice.replace(",", ".").replace(/\s/g, "")) : null;
  const effective = model && !available(assembly) ? ASSEMBLIES.find(item => available(item.key))?.key ?? assembly : assembly;
  const quote = useMemo(() => model && group ? quoteZborka(model, group, catalog, { assembly: effective, liters: null, hp, condenserId, composition, manualPrice: manualNumber }) : null, [model, group, catalog, effective, hp, condenserId, composition, manualNumber]);
  const resetParts = () => { setHp(null); setCondenserId(null); setFnCat(null); setResult(null); };
  if (!group || !model) return <div className="sx-card"><p className="sx-note">{catalog.notice ?? "Praysda prays narxi kiritilgan kompressor/agregat topilmadi. Avval Prays bo‘limida narxlarni kiriting."}</p></div>;
  const standardFn = standardCondenser(catalog.condensers, model.fn, catalog.standardCondenserCategoryId);
  const fnWarning = effective === "vz" ? condenserWarning(model, catalog) : null;
  const condenserPrice = Object.fromEntries(catalog.condensers.map(item => [item.id, item.base]));

  type Choice = { value: string; options: Array<{ value: string; label: string }>; set: (value: string) => void };
  const parts = [] as Array<{ key: string; label: string; value: string; standard: string; options: Array<{ value: string; label: string; price?: number }>; set: (value: string) => void; table: Record<string, number>; disabledNote?: string; format: (value: string) => string; category?: Choice & { label: string } }>;
  if (effective === "vd" && model.hp) parts.push({ key: "vk", label: "Vadinoy kondensator", value: hp ?? model.hp, standard: model.hp, options: Object.keys(group.hpTable).map(value => ({ value, label: `${value} HP` })), set: value => { setHp(value); setResult(null); }, table: group.hpTable, format: value => `${value} HP` });
  // Condensers of the "Kondensator" categories with their Prays prices; the standard one comes from the Prays setting.
  if (effective === "vz" && model.fn) {
    const standardValue = standardFn?.id ?? "";
    // [Kategoriya ▼] [FN markasi ▼]: a new category clears the model until one of its models is picked.
    const categories = [...new Map(catalog.condensers.map(item => [item.categoryId, item.source])).entries()];
    const category = fnCat ?? catalog.condensers.find(item => item.id === condenserId)?.categoryId ?? standardFn?.categoryId ?? categories[0]?.[0] ?? "";
    const value = condenserId ?? (!fnCat || standardFn?.categoryId === fnCat ? standardValue : "");
    const options = [...(value === "" ? [{ value: "", label: fnCat ? "FN markasini tanlang" : `${model.fn} · standart` }] : []), ...catalog.condensers.filter(item => item.categoryId === category).map(item => ({ value: item.id, label: item.label }))];
    parts.push({ key: "fn", label: "FN markasi", value, standard: standardValue, options, set: next => { setCondenserId(next || null); setResult(null); }, table: condenserPrice, disabledNote: fnWarning ?? undefined, format: id => catalog.condensers.find(item => item.id === id)?.label ?? model.fn ?? "",
      category: { label: "Vazdushniy kondensator (rama bilan)", value: category, options: categories.map(([id, label]) => ({ value: id, label })), set: next => { setFnCat(next); setCondenserId(null); setResult(null); } } });
  }

  const qtyNumber = Number(qty);
  const price = quote?.ok ? quote.base : null;
  const fnPending = effective === "vz" && parts.some(part => part.key === "fn" && part.value === "" && !!fnCat);
  const ready = quote?.ok && !fnPending && Number.isInteger(qtyNumber) && qtyNumber >= 1 && (purpose === "SHOP" || customer.trim()) && (effective !== "ch" || composition.trim().length >= 3) && (!sellers || forSeller);
  const known = customers.find(item => item.name === customer.trim());
  const submit = (confirmDuplicate = false) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    startTransition(async () => {
      try {
        setResult(null); setDuplicate(null);
        const response = await createAgregatOrderAction({ requestId, confirmDuplicate, groupKey: group.key, modelKey: model.key, assembly: effective, liters: null, hp: effective === "vd" ? hp : null, condenserId: effective === "vz" ? condenserId : null, composition: effective === "ch" ? composition.trim() : null, manualPrice: effective === "ch" ? manualNumber : null, qty: qtyNumber, dueDate: dueDate || null, purpose, customerId: purpose === "CLIENT" ? known?.id ?? null : null, customerName: purpose === "CLIENT" ? customer.trim() : null, note: note.trim() || null, sellerId: forSeller?.id ?? null });
        if (!response.ok && response.duplicate) { setDuplicate(response.error); return; }
        setResult(sentResult(response, "Zakaz"));
        if (!response.ok) return;
        renew();
        router.refresh();
      } finally { submittingRef.current = false; }
    });
  };

  return <div className="sx-split">
    <div className="sx-main">
      <div className="sx-card" style={{ gap: 16 }}>
        <span className="sx-section-label">1 · Prays va kompressor</span>
        <div className="sx-fields" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))" }}>
          <label className="sx-field">Prays<select className="is-big" value={group.key} onChange={event => { const next = catalog.groups.find(item => item.key === event.target.value); setGroupKey(event.target.value); setModelKey(next?.models[0]?.key ?? ""); resetParts(); }}>{catalog.groups.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
          <label className="sx-field">Kompressor<select className="is-big" value={model.key} onChange={event => { setModelKey(event.target.value); resetParts(); }}>{group.models.map(item => <option key={item.key} value={item.key}>{group.brand} {item.model}{item.hp ? ` · ${item.hp} HP` : ""}</option>)}</select></label>
        </div>
      </div>
      <div className="sx-card" style={{ gap: 16 }}>
        <span className="sx-section-label">2 · Nima yig‘iladi</span>
        <div className="sx-tiles">{ASSEMBLIES.map(item => <button key={item.key} type="button" className="sx-tile" aria-pressed={effective === item.key} disabled={!available(item.key)} style={!available(item.key) ? { opacity: .45, cursor: "not-allowed" } : undefined} onClick={() => { setAssembly(item.key); setResult(null); }}><b>{item.name}</b><span>{available(item.key) ? item.sub : "praysda yo‘q"}</span></button>)}</div>
        {effective === "ch" && <div style={{ display: "grid", gap: 12, borderTop: "1px solid rgba(255,255,255,.09)", paddingTop: 16 }}>
          <p className="sx-note">Chillerning tayyor sxemasi yo‘q: tarkibini yozing. Narxni kiriting yoki bo‘sh qoldiring — “kelishiladi”.</p>
          <label className="sx-field">Tarkibi <small>· majburiy</small><textarea value={composition} onChange={event => { setComposition(event.target.value); setResult(null); }} rows={4} maxLength={1000} required placeholder="Masalan: 2 × Bitzer 4FES-5Y, plastinkali isparitel 40 kVt, FNV200 kondensator, nasos, shit" style={{ minHeight: 96, padding: 12, borderRadius: 10, border: "1px solid rgba(255,255,255,.09)", font: "inherit", fontSize: 14 }}/></label>
          <label className="sx-field">Narx, $ <small>· ixtiyoriy (prays narxi)</small><input value={manualPrice} onChange={event => { setManualPrice(event.target.value.replace(/[^\d.,\s]/g, "")); setResult(null); }} inputMode="decimal" placeholder="kelishiladi"/></label>
        </div>}
        {parts.length > 0 && <div style={{ display: "flex", flexDirection: "column", gap: 12, borderTop: "1px solid rgba(255,255,255,.09)", paddingTop: 16 }}>
          {parts.map(part => {
            const changed = part.value !== part.standard, delta = changed && part.table[part.value] !== undefined && part.table[part.standard] !== undefined ? part.table[part.value] - part.table[part.standard] : 0;
            return <div key={part.key} style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", gap: 12 }}>
              {part.category && <label className="sx-field" style={{ flex: "1 1 200px" }}>{part.category.label}
                <select className="is-big" value={part.category.value} disabled={!!part.disabledNote} onChange={event => part.category?.set(event.target.value)}>{part.category.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
              </label>}
              <label className="sx-field" style={{ flex: "1 1 240px" }}>{part.label}
                <select className={`is-big ${changed ? "is-changed" : ""}`} value={part.value} disabled={!!part.disabledNote} onChange={event => part.set(event.target.value)}>{part.options.map(option => <option key={option.value || "standard"} value={option.value}>{option.label}{option.value && option.value === part.standard ? "  · standart" : ""}</option>)}</select>
              </label>
              {part.disabledNote ? <span className="sx-pill is-yellow" role="alert" style={{ minHeight: 46, borderRadius: 10, padding: "6px 12px", whiteSpace: "normal", fontSize: 12 }}>⚠️ {part.disabledNote}</span>
                : part.value === "" && fnPending ? <span className="sx-pill is-yellow" style={{ height: 46, borderRadius: 10, padding: "0 12px", fontSize: 13 }}>FN markasini tanlang</span>
                : changed ? <span className="sx-pill is-yellow" style={{ height: 46, borderRadius: 10, padding: "0 12px", fontSize: 13 }}>standart {part.format(part.standard)}{hidePrices ? "" : ` · ${formatSignedUsd(Math.round(delta))}`}</span>
                : <span className="sx-pill is-green" style={{ height: 46, borderRadius: 10, padding: "0 12px", fontSize: 13 }}>standart</span>}
            </div>;
          })}
        </div>}
      </div>
      <div className="sx-card">
        <span className="sx-section-label">3 · Buyurtma ma’lumoti</span>
        <div className="sx-fields">
          <label className="sx-field">Soni<input value={qty} onChange={event => setQty(event.target.value.replace(/\D+/g, ""))} inputMode="numeric"/></label>
          <DateField label="Tayyor bo‘lishi kerak" value={dueDate} onChange={setDueDate}/>
        </div>
        <PurposePicker purpose={purpose} setPurpose={setPurpose} customer={customer} setCustomer={setCustomer} customers={customers}/>
        <label className="sx-field">Izoh seh uchun<input value={note} onChange={event => setNote(event.target.value)} maxLength={500} placeholder="Masalan: ramani ko‘k rangga bo‘yash"/></label>
      </div>
    </div>

    <div className="sx-side">
      <div className="sx-card is-focus" style={{ gap: 12 }}>
        <span className="sx-section-label">Buyurtma</span>
        <span style={{ fontSize: 20, fontWeight: 800, lineHeight: 1.3 }}>{quote?.ok ? quote.title : `${group.brand} ${model.model}`}</span>
        {quote?.ok && quote.lines.map(line => <div key={line.k} className="sx-summary-line"><span>{line.k}</span><b>{line.v}</b></div>)}
        <div className="sx-summary-line"><span>Soni</span><b>{qtyNumber || "—"}</b></div>
        {!hidePrices && price !== null && quote?.ok && <PriceBlock base={Math.round(price * Math.max(qtyNumber, 1) * 100) / 100} delta={quote.changes.length ? (quote.base - quote.standard) * Math.max(qtyNumber, 1) : null} negotiated={quote.negotiated}/>}
        {!hidePrices && quote?.ok && quote.frameChanged && <p className="sx-pill is-yellow" role="note" style={{ margin: 0, borderRadius: 10, padding: "8px 12px", whiteSpace: "normal", fontSize: 13, lineHeight: 1.4 }}>⚠️ Hurmatli {userName.trim().split(/\s+/)[0] || userName}, kondensator turi o‘zgargani uchun rama narxi hisobga qo‘shilmadi. Iltimos, rama xarajatini o‘zingiz qo‘shib hisoblang.</p>}
        {quote && !quote.ok && <p className="sx-note is-error">{quote.error}</p>}
        {duplicate && <DuplicateQuestion text={duplicate} busy={pending} onYes={() => submit(true)} onNo={() => setDuplicate(null)}/>}
        {result && <SentNote result={result} onResent={setResult}/>}
        <button type="button" className={`sx-btn is-block ${result?.ok ? "is-green" : "is-primary"}`} disabled={pending || !ready || !!duplicate} aria-busy={pending} onClick={() => submit()}><BusyLabel busy={pending}>{result?.ok ? "✓ Sehga yuborildi" : "Buyurtma berish"}</BusyLabel></button>
        {result?.ok && <button type="button" className="sx-btn" onClick={() => { setResult(null); setNote(""); }}>Yana buyurtma berish</button>}
      </div>
      <TelegramPreview order={{ type: "AGREGAT", qty: qtyNumber || 1, purpose, customerName: customer || "…", dueDate: dueDate || null, note: note || null, sellerName: forSeller?.name ?? userName, details: quote?.ok ? quote.telegram : [], items: [{ title: quote?.ok ? quote.title : `${group.brand} ${model.model}`, qty: qtyNumber || 1 }] }}/>
    </div>
  </div>;
}

function ZapchastForm({ userName, parts, customers, sellers, forSeller, hidePrices }: FormProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [items, setItems] = useState([{ partId: "", qty: "1" }]), [purpose, setPurpose] = useState<"SHOP" | "CLIENT">("SHOP"), [customer, setCustomer] = useState(""), [dueDate, setDueDate] = useState(""), [note, setNote] = useState("");
  const [result, setResult] = useState<SentResult | null>(null);
  const [duplicate, setDuplicate] = useState<string | null>(null);
  const { busy: submittingRef, requestId, renew } = useSubmitOnce();
  const byId = new Map(parts.map(part => [part.id, part]));
  const ready = items.every(item => item.partId && Number(item.qty) >= 1) && (purpose === "SHOP" || customer.trim()) && (!sellers || forSeller);
  const total = Math.round(items.reduce((sum, item) => sum + (byId.get(item.partId)?.basePriceUsd ?? 0) * (Number(item.qty) || 0), 0) * 100) / 100;
  const known = customers.find(item => item.name === customer.trim());
  const submit = (confirmDuplicate = false) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    startTransition(async () => {
      try {
        setResult(null); setDuplicate(null);
        const response = await createZapchastOrderAction({ requestId, confirmDuplicate, items: items.map(item => ({ productId: item.partId, qty: Number(item.qty) })), purpose, customerId: purpose === "CLIENT" ? known?.id ?? null : null, customerName: purpose === "CLIENT" ? customer.trim() : null, dueDate: dueDate || null, note: note.trim() || null, sellerId: forSeller?.id ?? null });
        if (!response.ok && response.duplicate) { setDuplicate(response.error); return; }
        setResult(sentResult(response, "Zayavka"));
        if (!response.ok) return;
        renew();
        setItems([{ partId: "", qty: "1" }]); setNote("");
        router.refresh();
      } finally { submittingRef.current = false; }
    });
  };
  if (!parts.length) return <div className="sx-card"><p className="sx-note">Sehdan olinadigan tovar yo‘q: Prays → Kategoriyalar’da “Sehdan alohida chiqadi” belgili kategoriya yo‘q. Super Admin belgilaydi.</p></div>;
  return <div className="sx-split">
    <div className="sx-main">
      <div className="sx-card">
        <div className="sx-card-head"><h2>Yangi zayavka</h2><span className="sx-muted">Sotuvchi: {forSeller?.name ?? (sellers ? "—" : userName)}</span></div>
        <PartRows parts={parts.map(part => ({ id: part.id, label: part.label, group: part.group }))} items={items} setItems={next => { setItems(next); setResult(null); }} priceOf={hidePrices ? undefined : id => { const part = byId.get(id); return part?.basePriceUsd === null || part?.basePriceUsd === undefined ? null : `Prays: ${formatUsd(part.basePriceUsd)}`; }}/>
        <PurposePicker purpose={purpose} setPurpose={setPurpose} customer={customer} setCustomer={setCustomer} customers={customers}/>
        <div className="sx-fields">
          <DateField label={<>Kerak bo‘ladigan sana <small>(ixtiyoriy)</small></>} value={dueDate} onChange={setDueDate}/>
          <label className="sx-field">Izoh<input value={note} onChange={event => setNote(event.target.value)} maxLength={500}/></label>
        </div>
        {!hidePrices && total > 0 && <PriceBlock base={total} delta={null}/>}
        {duplicate && <DuplicateQuestion text={duplicate} busy={pending} onYes={() => submit(true)} onNo={() => setDuplicate(null)}/>}
        {result && <SentNote result={result} onResent={setResult}/>}
        <button type="button" className={`sx-btn is-block ${result?.ok ? "is-green" : "is-primary"}`} style={{ height: 50, fontSize: 15 }} disabled={pending || !ready || !!duplicate} aria-busy={pending} onClick={() => submit()}><BusyLabel busy={pending}>{result?.ok ? "✓ Sehga yuborildi" : "Zayavka yuborish"}</BusyLabel></button>
      </div>
    </div>
    <div className="sx-side">
      <TelegramPreview order={{ type: "ZAPCHAST", qty: 1, purpose, customerName: customer || "…", dueDate: dueDate || null, note: note || null, sellerName: forSeller?.name ?? userName, details: [], items: items.filter(item => item.partId).map(item => ({ title: byId.get(item.partId)?.label ?? "—", qty: Number(item.qty) || 0 })) }}/>
    </div>
  </div>;
}

type PreviewOrder = Pick<BotOrder, "type" | "qty" | "purpose" | "customerName" | "dueDate" | "note" | "sellerName" | "details" | "items">;
/** The personal message the Seh mas’uli receives in the bot (same text builder as the bot), with its first button. */
function TelegramPreview({ order }: { order: PreviewOrder }) {
  const message: BotOrder = { ...order, id: "preview", number: "MM-NN", noRequest: false, status: "NEW", startedAt: null, issuedAt: null, issuedByName: null };
  const [head, ...lines] = personalMessage(message, null).replace("#0000", "#…").split("\n");
  const buttons = personalKeyboard("preview", "NEW").inline_keyboard.flat();
  return <div className="sx-tg">
    <span className="sx-section-label" style={{ color: "#f4f5fb" }}>Telegram · seh mas’uli</span>
    <div className="sx-tg-msg"><b style={{ color: "#b3a4ff" }}>BK bot · shaxsiy xabar</b><b>{head}</b>{lines.map((line, index) => <span key={index}>{line}</span>)}
      <div className="sx-tg-buttons">{buttons.map(button => <span key={button.callback_data} style={{ background: "rgba(52,211,153,.12)", color: "#34d399" }}>{button.text}</span>)}</div>
    </div>
    <span className="sx-muted" style={{ color: "#f4f5fb" }}>Seh mas’uli botda qabul qiladi → navbat → terishni boshlaydi → “Chiqib ketdi”. Guruhga faqat yakuniy “✅ Sehdan chiqdi” boradi. Narx ko‘rinmaydi.</span>
  </div>;
}
