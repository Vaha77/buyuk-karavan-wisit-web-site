import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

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

test("count-up: React's text nodes come back at the end, so a value changed meanwhile (34 → 5, a tab switch) is what shows", async () => {
  const ts = (await import("typescript")).default, source = (await read("../components/ui/reveal.tsx")).replace(/\r\n/g, "\n");
  const code = ts.transpileModule(source.slice(source.indexOf("function count("), source.indexOf("\n}\n", source.indexOf("function count(")) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  let now = 0; const frames = [];
  const count = new Function("formatCount", "performance", "requestAnimationFrame", `${code}; return count;`)(String, { now: () => now }, fn => frames.push(fn));
  const text = data => ({ nodeType: 3, data }), react = [text(""), text("34"), text("")]; // {prefix}{value}{suffix}
  const el = { dataset: { count: "34" }, childNodes: react, get textContent() { return this.childNodes.map(node => node.data).join(""); },
    set textContent(value) { this.childNodes = [text(value)]; }, replaceChildren(...nodes) { this.childNodes = nodes; } };
  count(el);
  now = 800; frames.shift()(now);
  assert.notEqual(el.childNodes[0], react[0]); // mid count-up: the animation's own text
  react[1].data = "5"; // React updates its (detached) node: the other tab's value
  now = 1600; frames.shift()(now);
  assert.equal(el.textContent, "5");
  assert.equal(el.childNodes[1], react[1]);
  assert.equal(frames.length, 0);
});
