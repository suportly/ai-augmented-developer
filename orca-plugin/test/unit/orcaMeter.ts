// Orca's own size meters for a Tree, copied from the installed bundle (Orca 1.4.x) so the tests judge
// the panel by the host's yardstick, not by the one under test:
//  - parser (shared/plugins/declarative/plugin-declarative-tree.js): per node, 32 + JSON.stringify(props).length
//    (UTF-16 code units), refused above `maxTreeBytes` = 512 KiB;
//  - render lane (renderer/assets/use-plugin-frame-entry-*.js, `Hn`): structural size with strings in UTF-8
//    bytes (8 per object/array, 4 per key/element, 8 per number, 1 per boolean), cap 640 KiB.
// Units of the key/label cap (1024): UTF-16 code units (`key.length`, zod `string().max`).
export const ORCA_MAX_TREE_BYTES = 512 * 1024;
export const ORCA_LANE_MAX_BYTES = 640 * 1024;

/** What the parser adds for a `Tree` node with these props (the rest of a panel is a few small nodes). */
export function parserBytes(items: unknown, expanded: readonly string[]): number {
  return 32 + JSON.stringify({ label: "Specs", items, expanded }).length;
}

export function utf8(value: string): number {
  return Buffer.byteLength(value, "utf8");
}

export function laneBytes(value: unknown): number {
  if (value === null || value === undefined || typeof value === "boolean") return 1;
  if (typeof value === "number") return 8;
  if (typeof value === "string") return utf8(value);
  if (Array.isArray(value)) return 8 + value.reduce((n: number, v) => n + 4 + laneBytes(v), 0);
  return (
    8 +
    Object.entries(value as Record<string, unknown>).reduce((n, [k, v]) => n + 4 + utf8(k) + laneBytes(v), 0)
  );
}

/** True when `text` has no lone surrogate (what survives UTF-8 and a JSON round trip unchanged). */
export function wellFormed(text: string): boolean {
  return !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(text);
}
