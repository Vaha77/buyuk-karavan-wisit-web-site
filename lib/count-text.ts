// A count-up animation's text, shared by components/ui/reveal.tsx and lib/motion.ts countUp: `write` puts its own text in the
// element, `end` puts React's text nodes back, so a value React set meanwhile (a Seh ↔ UCS tab switch) shows instead of the old count.
// React's nodes are taken on the element's first count-up only (a second one would take the animation's text node).
const reactNodes = new WeakMap<Element, ChildNode[]>();
export function countText(element: Element) {
  if (!reactNodes.has(element)) reactNodes.set(element, [...element.childNodes]);
  const nodes = reactNodes.get(element)!;
  return { write: (text: string) => { element.textContent = text; }, end: () => element.replaceChildren(...nodes) };
}
