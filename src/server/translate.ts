// Bound input by Unicode code points. Never pass URLs or code nodes to the translator.
export function segments(value: string) {
  const chars = Array.from(value),
    out: string[] = [];
  for (let i = 0; i < chars.length;) {
    let end = Math.min(i + 360, chars.length);
    if (end < chars.length) {
      for (let j = end; j > i + 180; j--)
        if (/[。！？.!?\s]/u.test(chars[j - 1])) {
          end = j;
          break;
        }
    }
    out.push(chars.slice(i, end).join(""));
    i = end;
  }
  return out;
}
export async function translatePost(
  post: Record<string, any>,
  run: (value: string) => Promise<string>,
) {
  const out = structuredClone(post);
  for (const key of ["title", "excerpt"]) if (out[key]?.trim()) out[key] = await run(out[key]);
  for (const b of out.content ?? [])
    if (b._type === "block" && b.style !== "code") {
      for (const s of b.children ?? [])
        if (s._type === "span" && s.text?.trim() && !s.marks?.includes("code"))
          s.text = await run(s.text);
    }
  return out;
}
