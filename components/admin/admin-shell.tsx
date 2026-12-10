"use client";

import { useEffect, useRef, useState } from "react";
import { labelTables } from "./table-cards";
import { BrandEmblem } from "./brand-emblem";
import { AdminSearch } from "./admin-search";
import Link from "next/link";
import { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { ThemeToggle } from "@/components/theme-toggle";
import { gsap, reducedMotion } from "@/lib/motion";
import { BadgeCheck, Bell, ChevronDown, Store, UserRound, FileText, Bot, Boxes, Calculator, CalendarDays, Globe, Camera, ChevronLeft, ClipboardList, FolderKanban, Handshake, History, Home, LayoutDashboard, Link2, LogOut, Menu, MessageSquare, Package, PackageCheck, Percent, PhoneCall, Plus, PlusCircle, Settings, ShoppingBag, Tags, Target, UserCheck, Users, Wallet, Wrench, X } from "lucide-react";
import { logoutAction } from "@/app/admin/login/actions";
import { homeFor } from "@/lib/auth/seller-access";
import { NavigationProgress } from "./feedback";
import { BottomNav } from "@/components/ui/aurora";
import { debtTone } from "@/lib/employees/rules";
import { money } from "@/lib/kassa/rules";

type NavItem = { label: string; /** Phone bottom bar name */ short?: string; href: string; icon: typeof LayoutDashboard; superOnly?: boolean; adminOnly?: boolean; badge?: "leads" | "new" | "purchases" | "due" | "sex" | "import"; soon?: boolean; approverOnly?: boolean };
// Grouped as in the BKLead design; items without a page yet are shown disabled with "Tez orada".
const navigation: Array<{ group: string; items: NavItem[] }> = [
  { group: "ASOSIY", items: [
    { label: "Dashboard", href: "/admin", icon: LayoutDashboard },
    { label: "Doimiy mijozlar", short: "Mijozlar", href: "/admin/customers", icon: Handshake },
    { label: "Tasdiqlash kerak", short: "Tasdiqlash", href: "/admin/customers/purchases", icon: BadgeCheck, adminOnly: true, badge: "purchases" },
    { label: "Nazorat", href: "/admin/customers/control", icon: ClipboardList, adminOnly: true },
    { label: "Mahsulotlar", href: "/admin/products", icon: Package },
    { label: "Prays", href: "/admin/prays", icon: Tags, superOnly: true },
    { label: "Loyihalar", href: "/admin/projects", icon: FolderKanban },
    { label: "Foto Studio", href: "/admin/photo-studio", icon: Camera },
    { label: "AI Ofis", href: "/admin/ai-office", icon: Bot },
  ] },
  { group: "CRM", items: [
    { label: "Mijoz so‘rovlari", href: "/admin/leads", icon: MessageSquare, badge: "leads" },
    { label: "Referal linklar", href: "/admin/links", icon: Link2, badge: "new" },
    { label: "Instagram", href: "/admin/instagram", icon: Camera, adminOnly: true },
    { label: "Buyurtmalar", href: "#", icon: ShoppingBag, soon: true },
    { label: "Seh zakazlari", href: "/admin/seh", icon: Wrench, badge: "sex" },
    { label: "Sotuvchilar", href: "/admin/sales-agents", icon: UserCheck },
    { label: "🌍 Import buyurtma", href: "/admin/import", icon: Globe },
    { label: "Import tasdiqlash", href: "/admin/import/tasdiq", icon: BadgeCheck, approverOnly: true, badge: "import" },
    { label: "Import yig‘ma", href: "/admin/import/yigma", icon: ClipboardList, superOnly: true },
    { label: "Sotuv rejasi", href: "/admin/sales-plan", icon: Target, adminOnly: true },
    { label: "Sotuvlar", href: "/admin/sales", icon: ShoppingBag },
    { label: "Hisob-kitob", href: "/admin/calculations", icon: Calculator },
    { label: "Mukofotlar", href: "/admin/rewards", icon: CalendarDays },
  ] },
  { group: "KONTENT VA TIZIM", items: [
    { label: "Kontent", href: "/admin/content/home", icon: Boxes },
    { label: "Foydalanuvchilar", href: "/admin/users", icon: Users, superOnly: true },
    { label: "Faoliyat tarixi", href: "/admin/activity", icon: History, superOnly: true },
    { label: "Backup", href: "/admin/backups", icon: Settings },
    { label: "Sozlamalar", href: "/admin/settings", icon: Settings },
  ] },
];

// "Do‘kon" (Super Admin): its own group at the top of the menu; in search they come after every other page, so the bottom bar keeps its items.
const shopPages: NavItem[] = [
  { label: "Do‘kon Dashboard", href: "/admin/dokon", icon: LayoutDashboard, superOnly: true },
  { label: "Kassa", href: "/admin/kassa", icon: Wallet, superOnly: true },
  { label: "Seh oldi-berdi", href: "/admin/seh-kirim", icon: PackageCheck, superOnly: true },
  { label: "Mening foizim", href: "/admin/kassa/foizim", icon: Percent, superOnly: true },
  { label: "Hisobot", href: "/admin/hisobot", icon: FileText, superOnly: true },
  { label: "Hodimlar", href: "/admin/kassa/hodimlar", icon: UserRound, superOnly: true },
];

// Top bar title and subtitle per section; the first matching prefix wins ("/admin" itself is exact).
const SECTIONS: Array<{ match: (path: string) => boolean; title: string | ((path: string) => string); subtitle: string }> = [
  { match: path => path === "/admin", title: "BKLead Dashboard", subtitle: "Lidlar, sotuvlar va hududlar bo‘yicha umumiy holat" },
  { match: path => path.startsWith("/admin/dokon"), title: "Do‘kon", subtitle: "Kassa va hodimlar xulosasi" },
  { match: path => path.startsWith("/admin/kassa/foizim"), title: "Mening foizim", subtitle: "Shaxsiy foiz / ulush daromadi (dollarda)" },
  { match: path => path.startsWith("/admin/kassa/hodimlar"), title: "Hodimlar", subtitle: "Hodimlarning qarzi (dollarda)" },
  { match: path => path.startsWith("/admin/customers/purchases"), title: "Tasdiqlash kerak", subtitle: "Sotuvchilar kiritgan xaridlarni tasdiqlash yoki rad etish" },
  { match: path => path.startsWith("/admin/customers/control"), title: "Nazorat", subtitle: "Sotuvchilar bo‘yicha muddati o‘tgan qo‘ng‘iroqlar" },
  { match: path => path.startsWith("/admin/my/dashboard"), title: "Mening dashboardim", subtitle: "Faqat sizning ma’lumotlaringiz" },
  { match: path => path === "/admin/my", title: "Mening mijozlarim", subtitle: "Sizga biriktirilgan doimiy mijozlar" },
  { match: path => path.startsWith("/admin/hisobot"), title: "Abdulvohid hisobot", subtitle: "Oylik kirim · chiqim · qoldiq (Excel’dagidek, $ da)" },
  { match: path => path.startsWith("/admin/seh-kirim"), title: "Seh oldi-berdi", subtitle: "Sehdan chiqqan tovarlar kirim qilinganini nazorat qilish" },
  { match: path => path.startsWith("/admin/seh/new"), title: "Seh / Yangi zakaz", subtitle: "Zborka buyurtmasi yoki zapchast zayavkasi" },
  { match: path => path.startsWith("/admin/seh"), title: "Seh zakazlari", subtitle: "Zayavka → Qabul → Chiqib ketdi → Krimga olindi" },
  { match: path => path.startsWith("/admin/my/today"), title: "Bugun qo‘ng‘iroq", subtitle: "Qo‘ng‘iroq qilish vaqti kelgan mijozlar" },
  { match: path => path.startsWith("/admin/my/purchase"), title: "Xarid kiritish", subtitle: "Xarid admin tasdiqlagach hisobga olinadi" },
  { match: path => path.startsWith("/admin/my/offers"), title: "Tijorat taklifi", subtitle: "Mijozga narx taklifi (PDF)" },
  { match: path => path.startsWith("/admin/my/"), title: "Mijoz", subtitle: "Qo‘ng‘iroqlar va xaridlar" },
  { match: path => path.startsWith("/admin/customers"), title: "Doimiy mijozlar", subtitle: "Viloyatlar bo‘yicha savdo va yillik reyting" },
  { match: path => path.startsWith("/admin/instagram"), title: "Instagram", subtitle: "Komment → Direct’ga avtomatik narx" },
  { match: path => path.startsWith("/admin/links"), title: "Referal linklar", subtitle: "Havolalar, kliklar va ulardan kelgan lidlar" },
  { match: path => path.startsWith("/admin/calculations"), title: path => path === "/admin/calculations" ? "Hisob-kitob" : path === "/admin/calculations/new" ? "Hisob-kitob / Yangi tijorat taklifi" : path === "/admin/calculations/configurator" ? "Hisob-kitob / Komplekt konfiguratori" : "Hisob-kitob / Tijorat taklifi", subtitle: "Tijorat takliflarini tayyorlash va boshqarish" },
  { match: path => path.startsWith("/admin/ai-office"), title: "AI Ofis", subtitle: "AI operatsiyalar uchun vizual makon" },
  { match: path => path.startsWith("/admin/settings"), title: "Sozlamalar", subtitle: "Markaziy sayt sozlamalari" },
  { match: path => path === "/admin/sales" || path.startsWith("/admin/sales/"), title: "Sotuvlar", subtitle: "Savdolarni tasdiqlash" },
  { match: path => path.startsWith("/admin/rewards"), title: "Mukofotlar", subtitle: "Marja mukofotlarini boshqarish" },
  { match: path => path.startsWith("/admin/backups"), title: "Backup", subtitle: "CRM ma’lumotlarini himoyalash" },
  { match: path => path === "/admin/sales-plan/people", title: "Sotuv rejasi / Sotuvchilar", subtitle: "Sotuvchilar, davrlar va rejalar" },
  { match: path => path.startsWith("/admin/sales-plan"), title: "Sotuv rejasi", subtitle: "Xodim va filiallar sotuv rejasining bajarilishi" },
  { match: path => path.startsWith("/admin/sales-agents"), title: "Sotuvchilar", subtitle: "BKLead sotuvchilarini boshqarish" },
  { match: path => path.startsWith("/admin/projects"), title: "Loyihalar", subtitle: "Saytdagi loyihalarni boshqarish" },
  { match: path => path.startsWith("/admin/photo-studio"), title: "AI Foto Studio", subtitle: "Mahsulot vizuallarini tayyorlash" },
  { match: path => path.startsWith("/admin/leads"), title: "Mijoz so‘rovlari", subtitle: "Madina orqali kelgan mijoz murojaatlari" },
  { match: path => path.startsWith("/admin/content/home"), title: "Home Page", subtitle: "Bosh sahifa kontentini boshqarish" },
  { match: path => path.startsWith("/admin/content"), title: "Kontent", subtitle: "Sayt kontentini boshqarish" },
  { match: path => path.startsWith("/admin/users"), title: "Foydalanuvchilar", subtitle: "Admin panel foydalanuvchilari va rollari" },
  { match: path => path.startsWith("/admin/activity"), title: "Faoliyat tarixi", subtitle: "Admin amallari jurnali" },
  { match: path => path.startsWith("/admin/products"), title: "Mahsulotlar", subtitle: "Saytdagi mahsulotlarni boshqarish" },
  { match: path => path.startsWith("/admin/import/tasdiq"), title: "Import · Tasdiqlash", subtitle: "Sotuvchilar import zayavkalarini tasdiqlash" },
  { match: path => path.startsWith("/admin/import/yigma"), title: "Import · Yig‘ma", subtitle: "Tasdiqlangan zayavkalar katalog bo‘yicha, Excel" },
  { match: path => path.startsWith("/admin/import"), title: "Import buyurtma", subtitle: "Zavod kataloglari va savatcha" },
  { match: path => path.startsWith("/admin/prays"), title: "Prays", subtitle: "Prays narxlari, sotuv ustamasi va seh zapchastlari" },
];
function sectionOf(path: string) {
  const section = SECTIONS.find(item => item.match(path));
  if (!section) return { title: "Admin", subtitle: "BUYUK KARAVAN boshqaruv paneli" };
  return { title: typeof section.title === "function" ? section.title(path) : section.title, subtitle: section.subtitle };
}

// A SELLER only has their own section (proxy.ts and requireAdmin enforce it on the server).
const sellerNavigation: Array<{ group: string; items: NavItem[] }> = [
  { group: "MENING BO‘LIMIM", items: [
    { label: "Dashboard", href: "/admin/my/dashboard", icon: LayoutDashboard },
    { label: "Mening mijozlarim", short: "Mijozlar", href: "/admin/my", icon: Users },
    { label: "Bugun qo‘ng‘iroq", short: "Qo‘ng‘iroq", href: "/admin/my/today", icon: PhoneCall, badge: "due" },
    { label: "Xarid kiritish", short: "Xarid", href: "/admin/my/purchase", icon: ShoppingBag },
    { label: "Tijorat taklifi", href: "/admin/my/offers", icon: FileText },
  ] },
  { group: "SEH", items: [
    { label: "Mening zakazlarim", href: "/admin/seh", icon: Wrench },
    { label: "Yangi zakaz", href: "/admin/seh/new", icon: PlusCircle },
  ] },
  { group: "IMPORT", items: [
    { label: "🌍 Import buyurtma", short: "Import", href: "/admin/import", icon: Globe },
    { label: "Mening zayavkalarim", href: "/admin/import/my", icon: ClipboardList },
    { label: "Tasdiqlash", href: "/admin/import/tasdiq", icon: BadgeCheck, approverOnly: true, badge: "import" },
  ] },
];

// WORKSHOP (Sex mas'uli) only works with workshop orders.
const workshopNavigation: Array<{ group: string; items: NavItem[] }> = [
  { group: "SEH", items: [
    { label: "Mening vazifalarim", href: "/admin/seh", icon: Wrench, badge: "sex" },
  ] },
];

// STOREKEEPER (Omborchi): the store stage of workshop orders only; the phone tab bar is Qabul · Sehdan so‘rash · Tarix · Menyu.
const storeNavigation: Array<{ group: string; items: NavItem[] }> = [
  { group: "OMBOR", items: [
    { label: "Qabul", href: "/admin/seh", icon: PackageCheck, badge: "sex" },
    { label: "Sehdan so‘rash", href: "/admin/seh/request", icon: PlusCircle },
    { label: "Tarix", href: "/admin/seh/history", icon: History },
  ] },
];

const roleLabels = { SUPER_ADMIN: "Super Admin", ADMIN: "Administrator", MANAGER: "Menejer", SELLER: "Sotuvchi", WORKSHOP: "Seh mas‘uli", STOREKEEPER: "Omborchi" };

/** <details> whose open / closed state is remembered; `force` keeps it open on its own pages. */
function NavFold({ id, force, className, summary, children }: { id: string; force: boolean; className: string; summary: React.ReactNode; children: React.ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => { if (ref.current) ref.current.open = force || localStorage.getItem(id) !== "0"; }, [id, force]);
  return <details ref={ref} className={className} onToggle={event => localStorage.setItem(id, event.currentTarget.open ? "1" : "0")}><summary>{summary}<ChevronDown className="admin-fold-caret" size={15}/></summary>{children}</details>;
}

function NavigationPending() {
  const { pending } = useLinkStatus();
  return <span className={`admin-nav-pending ${pending ? "is-pending" : ""}`} aria-hidden />;
}

export function AdminShell({ children, user, newLeads = 0, linksBadge = false, pendingPurchases = 0, dueToday = 0, sexBadge = 0, sehKirimBadge = 0, importApprover = false, importPending = 0, employees = [] }: { importApprover?: boolean; importPending?: number; employees?: Array<{ id: string; name: string; debt: number }>; children: React.ReactNode; user: { name: string; role: keyof typeof roleLabels }; newLeads?: number; linksBadge?: boolean; pendingPurchases?: number; dueToday?: number; sexBadge?: number; sehKirimBadge?: number }) {
  const [open, setOpen] = useState(false);
  const workspace = useRef<HTMLDivElement>(null);
  // Label table cells for the phone card layout, again whenever rows change (navigation, filters, refresh).
  useEffect(() => {
    const root = workspace.current;
    if (!root) return;
    let frame = 0;
    const run = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => labelTables(root)); };
    run();
    const observer = new MutationObserver(run);
    observer.observe(root, { childList: true, subtree: true });
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, []);
  const pathname = usePathname();
  const nav = useRef<HTMLElement>(null), indicator = useRef<HTMLSpanElement>(null), placed = useRef(false);
  // Mono Lime: the active-item indicator slides to the new item (page motion is wired per page, after loading.tsx).
  useEffect(() => {
    const list = nav.current, mark = indicator.current;
    if (!list || !mark) return;
    const place = () => {
      const item = [...list.querySelectorAll<HTMLElement>(".admin-nav-item.is-active")].find(element => element.offsetParent);
      if (!item) return gsap.set(mark, { opacity: 0 });
      const y = item.getBoundingClientRect().top - list.getBoundingClientRect().top, to = { y, height: item.offsetHeight, opacity: 1 };
      if (!placed.current || reducedMotion()) gsap.set(mark, to); else gsap.to(mark, { ...to, duration: .45, ease: "power3.inOut" });
      placed.current = true;
    };
    const frame = requestAnimationFrame(place);
    list.addEventListener("toggle", place, true);
    window.addEventListener("resize", place);
    return () => { cancelAnimationFrame(frame); list.removeEventListener("toggle", place, true); window.removeEventListener("resize", place); };
  }, [pathname]);
  const section = sectionOf(pathname);
  const homeContentRoute = pathname.startsWith("/admin/content/home");
  const groups = user.role === "SELLER" ? sellerNavigation : user.role === "WORKSHOP" ? workshopNavigation : user.role === "STOREKEEPER" ? storeNavigation : navigation;
  const home = homeFor(user.role);
  const isAdmin = user.role === "SUPER_ADMIN" || user.role === "ADMIN";
  const visible = (item: NavItem) => (!item.superOnly || user.role === "SUPER_ADMIN") && (!item.adminOnly || isAdmin) && (!item.approverOnly || importApprover);
  // The most specific matching item is active, so /admin/customers/purchases does not also light up "Doimiy mijozlar".
  const activeHref = groups.flatMap(group => group.items).filter(item => !item.soon && (item.href === pathname || (item.href !== "/admin" && pathname.startsWith(`${item.href}/`)))).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  const pages = [...groups.flatMap(group => group.items), ...shopPages].filter(item => visible(item) && !item.soon);
  const inShop = pathname.startsWith("/admin/dokon") || pathname.startsWith("/admin/kassa"), inStaff = pathname.startsWith("/admin/kassa/hodimlar"), inFoizim = pathname.startsWith("/admin/kassa/foizim"), inSehKirim = pathname.startsWith("/admin/seh-kirim"), inHisobot = pathname.startsWith("/admin/hisobot");
  const close = () => setOpen(false);
  // Phone "+" button: the role's most common new record (WORKSHOP has none).
  // On Kassa the "+" opens its entry sheet (components/admin/kassa/entry-form.tsx catches this href).
  const fab = pathname === "/admin/kassa" ? "/admin/kassa#new" : pathname === "/admin/kassa/foizim" ? "/admin/kassa/foizim?new=1" : user.role === "SELLER" ? "/admin/my/purchase" : user.role === "STOREKEEPER" ? "/admin/seh/request" : user.role === "WORKSHOP" ? null : "/admin/seh/new";
  const firstName = user.name.trim().split(/\s+/)[0] || user.name;
  return <div className="admin-shell">
    <NavigationProgress/>
    <button className={`admin-drawer-backdrop ${open ? "is-open" : ""}`} aria-label="Menyuni yopish" onClick={() => setOpen(false)} tabIndex={open ? 0 : -1}/>
    <aside className={`admin-sidebar glass-blur ${open ? "is-open" : ""}`}>
      <div className="admin-sidebar-brand"><Link href={home} className="admin-brand-link" onClick={() => setOpen(false)}><BrandEmblem/><strong>Buyuk Karavan</strong></Link><button className="admin-sidebar-close" onClick={() => setOpen(false)} aria-label="Menyuni yopish"><X size={18}/></button><span className="admin-sidebar-collapse"><ChevronLeft size={15}/></span></div>
      <ThemeToggle className="admin-theme"/>
      <span className="admin-sidebar-label">{user.role === "SELLER" ? "SOTUVCHI" : user.role === "WORKSHOP" ? "SEH" : user.role === "STOREKEEPER" ? "OMBOR" : "ADMIN"}</span>
      <nav ref={nav} className="admin-nav" aria-label="Admin navigatsiya"><span ref={indicator} className="admin-nav-ind" aria-hidden/>{user.role === "SUPER_ADMIN" && <NavFold id="nav-dokon" force={inShop || inSehKirim || inHisobot} className="admin-fold" summary={<><Store size={17}/>Do‘kon</>}>
        <Link className={`admin-nav-item ${pathname === "/admin/dokon" ? "is-active" : ""}`} href="/admin/dokon" onClick={close}><LayoutDashboard size={17}/>Dashboard<NavigationPending/></Link>
        <Link className={`admin-nav-item ${inShop && !inStaff && !inFoizim && pathname !== "/admin/dokon" ? "is-active" : ""}`} href="/admin/kassa" onClick={close}><Wallet size={17}/>Kassa<NavigationPending/></Link>
        <Link className={`admin-nav-item ${inSehKirim ? "is-active" : ""}`} href="/admin/seh-kirim" onClick={close}><PackageCheck size={17}/>Seh oldi-berdi{sehKirimBadge > 0 && <span className="admin-nav-badge is-count">{sehKirimBadge}</span>}<NavigationPending/></Link>
        <Link className={`admin-nav-item ${inFoizim ? "is-active" : ""}`} href="/admin/kassa/foizim" onClick={close}><Percent size={17}/>Mening foizim<NavigationPending/></Link>
        <Link className={`admin-nav-item ${inHisobot ? "is-active" : ""}`} href="/admin/hisobot" onClick={close}><FileText size={17}/>Hisobot<NavigationPending/></Link>
        <NavFold id="nav-hodimlar" force={inStaff} className={`admin-fold admin-fold-sub${inStaff ? " is-active" : ""}`} summary={<><UserRound size={17}/>Hodimlar</>}>
          <Link className={`admin-nav-child ${pathname === "/admin/kassa/hodimlar" ? "is-active" : ""}`} href="/admin/kassa/hodimlar" onClick={close}>Barchasi<NavigationPending/></Link>
          {employees.map(item => <Link key={item.id} className={`admin-nav-child ${pathname === `/admin/kassa/hodimlar/${item.id}` ? "is-active" : ""}`} href={`/admin/kassa/hodimlar/${item.id}`} onClick={close}><span>{item.name}</span><b className={debtTone(item.debt)}>{item.debt ? money(item.debt, "USD") : "0"}</b></Link>)}
          <Link className="admin-nav-child admin-nav-add" href="/admin/kassa/hodimlar?new=1" onClick={close}>+ Yangi hodim</Link>
        </NavFold>
      </NavFold>}{groups.map(section => <div className="admin-nav-group" key={section.group}><span className="admin-nav-group-label">{section.group}</span>{section.items.filter(visible).map(item => {
        const Icon = item.icon;
        const active = item.href === activeHref;
        const count = item.badge === "leads" ? newLeads : item.badge === "purchases" ? pendingPurchases : item.badge === "due" ? dueToday : item.badge === "sex" ? sexBadge : item.badge === "import" ? importPending : 0;
        const badge = count > 0 ? <span className="admin-nav-badge is-count">{count}</span> : item.badge === "new" && linksBadge ? <span className="admin-nav-badge">YANGI</span> : null;
        return <div key={item.label}>{item.soon ? <span className="admin-nav-item is-disabled" aria-disabled="true"><Icon size={17}/>{item.label}<span className="admin-nav-badge is-soon">Tez orada</span></span> : <Link className={`admin-nav-item ${active ? "is-active" : ""}`} href={item.href} onClick={() => setOpen(false)}><Icon size={17}/>{item.label}{badge}<NavigationPending/></Link>}{item.label === "Kontent" && <Link className={`admin-nav-child ${homeContentRoute ? "is-active" : ""}`} href="/admin/content/home" onClick={() => setOpen(false)}><Home size={14}/>Home Page<NavigationPending/></Link>}</div>;
      })}</div>)}</nav>
    </aside>
    <div className="admin-main">
      <header className="admin-topbar glass-blur">
        <div className="admin-topbar-title"><span>Salom, {firstName} 👋</span><strong>{section.title}</strong><small>{section.subtitle}</small></div>
        <div className="admin-topbar-actions"><AdminSearch pages={pages.map(item => ({ label: item.label, href: item.href }))}/><Bell className="admin-bell" size={18}/><span className="admin-user"><span className="admin-avatar">{user.name.trim().charAt(0).toUpperCase()}</span><span className="admin-user-details"><strong>{user.name}</strong><small>{roleLabels[user.role]}</small></span></span><form action={logoutAction}><button className="admin-logout" type="submit" aria-label="Chiqish"><LogOut size={16}/><span>Chiqish</span></button></form><button className="admin-mobile-menu" aria-label="Menyuni ochish" aria-expanded={open} onClick={() => setOpen(true)}><Menu size={21}/></button></div>
      </header>
      <div className="admin-workspace" ref={workspace}>{children}</div>
    </div>
    {/* Phone: the first sections as a bottom bar around the "+" button (above the home indicator), the rest under "Menyu". */}
    <BottomNav label="Asosiy bo‘limlar" fab={fab ? { href: fab, label: "Yangi", icon: <Plus size={26} strokeWidth={2.4}/> } : undefined} items={[
      ...pages.filter(item => item.href !== fab).slice(0, 3).map(item => { const Icon = item.icon; return { href: item.href, label: item.short ?? item.label, icon: <Icon size={20}/>, on: item.href === activeHref, badge: item.badge === "purchases" ? pendingPurchases : undefined }; }),
      { label: "Menyu", icon: <Menu size={20}/>, onClick: () => setOpen(true) },
    ]}/>
  </div>;
}
