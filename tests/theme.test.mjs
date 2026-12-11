import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { register } from "node:module";

register("./ts-resolve.mjs", import.meta.url);

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("Mono Lime: dark tokens on :root, light overrides on [data-theme=light]", async () => {
  const globals = await read("../app/globals.css");
  for (const token of ["--bg:#0A0A0B", "--s1:#121214", "--s2:#18181B", "--s3:#202024", "--bd:#26262B", "--bd2:#33333A", "--tx:#EDEDEF", "--mut:#8B8B93", "--dim:#5E5E66", "--lime:#D7F34A", "--ink:#0A0A0B", "--limeTx:#D7F34A", "--warn:#F5B544", "--red:#FF6B6B", "--r-card:18px", "--r-btn:12px", "--r-sm:10px"]) assert.ok(globals.includes(token), token);
  const light = globals.match(/\[data-theme=light\]\{([^}]*)\}/)?.[1] ?? "";
  for (const token of ["--bg:#F4F4F1", "--s1:#FFFFFF", "--tx:#141416", "--limeTx:#5B7A00"]) assert.ok(light.includes(token), token);
  assert.doesNotMatch(globals, /#7c5cff|#22d3ee|rgba\(124,92,255|backdrop-filter|\.aurora/i, "no violet/cyan, glass blur or aurora blobs");
});

test("Mono Lime: Inter via next/font, theme from the bk-theme cookie before paint", async () => {
  const layout = await read("../app/layout.tsx");
  assert.match(layout, /Inter\(\{ variable: "--font-inter"/);
  assert.doesNotMatch(layout, /Plus_Jakarta_Sans|AuroraBackground/);
  assert.match(layout, /bk-theme=light/);
  assert.match(layout, /<head><script dangerouslySetInnerHTML/);
  const toggle = await read("../components/theme-toggle.tsx");
  assert.match(toggle, /bk-theme=\$\{light \? "light" : "dark"\}; path=\/; max-age=31536000/);
  assert.match(toggle, /🌙 Tungi/); assert.match(toggle, /☀️ Kunduzgi/);
  assert.match(await read("../components/admin/admin-shell.tsx"), /<ThemeToggle className="admin-theme"\/>/);
  assert.ok(JSON.parse(await read("../package.json")).dependencies.gsap);
});

test("Mono Lime: GSAP helpers are off for reduced-motion users", async () => {
  const motion = await read("../lib/motion.ts");
  assert.match(motion, /prefers-reduced-motion: reduce/);
  for (const name of ["pageEnter", "countUp", "rowsIn", "hoverLift"]) assert.match(motion, new RegExp(`export (const|function) ${name}`), name);
  assert.equal(motion.match(/if \(reducedMotion\(\)\) return/g)?.length >= 3, true);
});

test("Mono Lime: flat cards, CSS motion off for reduced-motion users", async () => {
  const globals = await read("../app/globals.css");
  assert.match(globals, /\.glass\{background:var\(--card\);border:1px solid var\(--line\);border-radius:var\(--r-card\)\}/, "list cards have no backdrop-filter");
  assert.match(globals, /@media\(prefers-reduced-motion:reduce\)\{\.btn-g:after,\.fab:before\{animation:none\}\.rv\{opacity:1;transform:none\}/);
  const reveal = await read("../components/ui/reveal.tsx");
  assert.equal(reveal.match(/new IntersectionObserver/g)?.length, 1, "one observer for the whole site");
  assert.match(reveal, /prefers-reduced-motion: reduce/);
});

// A fake element as React leaves a StatCounter: <b data-count>{prefix}{value}{suffix}</b> — three text nodes.
const text = data => ({ nodeType: 3, data });
const counter = count => {
  const react = [text(""), text(String(count)), text("")];
  return { react, el: { dataset: { count: String(count) }, childNodes: react, get textContent() { return this.childNodes.map(node => node.data).join(""); },
    set textContent(value) { this.childNodes = [text(value)]; }, replaceChildren(...nodes) { this.childNodes = nodes; } } };
};

test("count-up text: React's nodes come back at the end, taken once even when a second count-up starts mid-way", async () => {
  const { countText } = await import("../lib/count-text.ts"), { react, el } = counter(34);
  const first = countText(el);
  first.write("17");
  const second = countText(el); // a second count-up while the first runs: still React's nodes, not "17"
  react[1].data = "5"; // React updates its detached node (a tab switch)
  second.write("20"); first.end();
  assert.equal(el.textContent, "5");
  second.end();
  assert.deepEqual([el.textContent, el.childNodes[1]], ["5", react[1]]);
  const reveal = await read("../components/ui/reveal.tsx"), motion = await read("../lib/motion.ts");
  assert.match(reveal, /const text = countText\(el\);[\s\S]*text\.write\([\s\S]*else text\.end\(\);/);
  assert.doesNotMatch(reveal + motion, /\.textContent = /);
});

test("countUp (GSAP, seh-kirim KPIs): 34 → 5 during the count-up and after it, also counted up twice → 5 in the DOM", async () => {
  globalThis.window ??= { matchMedia: () => ({ matches: false }) };
  const { countUp } = await import("../lib/motion.ts"), wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const { react, el } = counter(34), root = { querySelectorAll: () => [el] };
  countUp(root);
  await wait(300);
  assert.notEqual(el.childNodes[0], react[0]); // counting
  countUp(root); // e.g. the page motion running again
  react[1].data = "5"; el.dataset.count = "5";
  await wait(1500);
  assert.deepEqual([el.textContent, el.childNodes[1]], ["5", react[1]]);
  react[1].data = "7"; // after the count-up React writes straight into the DOM
  assert.equal(el.textContent, "7");
});
