<script lang="ts">
  // A 14-segment LED readout for faceplates (the delay's time window): every cell shows its unlit segments faintly
  // and the lit ones glowing. Digits, a few lowercase letters for units (m, s, h, z), "-" and a decimal point
  // folded into the cell before it, and capitals for names. Text is right-aligned; anything it cannot draw is a blank cell. Decorative:
  // the value's accessible text is on the control it mirrors.
  let { text, cells = 7, testid = "seg-display" }: { text: string; cells?: number; testid?: string } = $props();

  // Segment geometry in a 12 x 20 cell.
  const SEG: Record<string, [number, number, number, number]> = {
    a: [2.9, 2, 9.1, 2], b: [10, 2.9, 10, 9.1], c: [10, 10.9, 10, 17.1], d: [2.9, 18, 9.1, 18], e: [2, 10.9, 2, 17.1], f: [2, 2.9, 2, 9.1],
    g1: [2.9, 10, 5.2, 10], g2: [6.8, 10, 9.1, 10], h: [3, 3.2, 5.3, 8.8], i: [6, 2.9, 6, 9.1], j: [9, 3.2, 6.7, 8.8],
    k: [5.3, 11.2, 3, 16.8], l: [6, 10.9, 6, 17.1], m: [6.7, 11.2, 9, 16.8],
  };
  const ALL = Object.keys(SEG);
  const GLYPH: Record<string, string[]> = {
    "0": ["a", "b", "c", "d", "e", "f", "j", "k"], "1": ["b", "c", "j"], "2": ["a", "b", "g1", "g2", "e", "d"], "3": ["a", "b", "g2", "c", "d"],
    "4": ["f", "g1", "g2", "b", "c"], "5": ["a", "f", "g1", "g2", "c", "d"], "6": ["a", "f", "e", "d", "c", "g1", "g2"], "7": ["a", "b", "c"],
    "8": ["a", "b", "c", "d", "e", "f", "g1", "g2"], "9": ["a", "b", "c", "d", "f", "g1", "g2"], "-": ["g1", "g2"], "+": ["g1", "g2", "i", "l"],
    m: ["e", "g1", "g2", "c", "l"], s: ["a", "f", "g1", "g2", "c", "d"], h: ["f", "e", "g1", "g2", "c"], z: ["g1", "m", "d"],
    // Capitals (for names on the display).
    A: ["a", "b", "c", "e", "f", "g1", "g2"], B: ["a", "b", "c", "d", "g2", "i", "l"], C: ["a", "d", "e", "f"], D: ["a", "b", "c", "d", "i", "l"],
    E: ["a", "d", "e", "f", "g1", "g2"], F: ["a", "e", "f", "g1"], G: ["a", "c", "d", "e", "f", "g2"], H: ["b", "c", "e", "f", "g1", "g2"],
    I: ["a", "d", "i", "l"], J: ["b", "c", "d", "e"], K: ["e", "f", "g1", "j", "m"], L: ["d", "e", "f"], M: ["b", "c", "e", "f", "h", "j"],
    N: ["b", "c", "e", "f", "h", "m"], O: ["a", "b", "c", "d", "e", "f"], P: ["a", "b", "e", "f", "g1", "g2"], Q: ["a", "b", "c", "d", "e", "f", "m"],
    R: ["a", "b", "e", "f", "g1", "g2", "m"], S: ["a", "c", "d", "f", "g1", "g2"], T: ["a", "i", "l"], U: ["b", "c", "d", "e", "f"],
    V: ["e", "f", "k", "j"], W: ["b", "c", "e", "f", "k", "m"], X: ["h", "j", "k", "m"], Y: ["h", "j", "l"], Z: ["a", "d", "j", "k"],
  };
  const parsed = $derived.by(() => {
    const out: { on: Set<string>; dp: boolean }[] = [];
    for (const ch of text.replace(/\s+/g, "")) {
      if (ch === "." && out.length) { out[out.length - 1].dp = true; continue; }
      out.push({ on: new Set(GLYPH[ch] ?? GLYPH[ch.toLowerCase()] ?? []), dp: false });
    }
    const trimmed = out.slice(-cells);
    return [...Array.from({ length: cells - trimmed.length }, () => ({ on: new Set<string>(), dp: false })), ...trimmed];
  });
</script>

<svg class="seg" viewBox="0 0 {cells * 12 + 2} 20" data-testid={testid} data-text={text} aria-hidden="true">
  <g transform="skewX(-7) translate(2.5 0)">
    {#each parsed as cell, ci}
      <g transform="translate({ci * 12} 0)">
        {#each ALL as s}{@const p = SEG[s]}<line x1={p[0]} y1={p[1]} x2={p[2]} y2={p[3]} class:on={cell.on.has(s)} />{/each}
        <circle cx="11.4" cy="18" r="0.9" class:on={cell.dp} />
      </g>
    {/each}
  </g>
</svg>

<style>
  .seg { display: block; width: 100%; height: 100%; overflow: visible; }
  line { stroke: var(--amp-jewel); stroke-width: 1.55; stroke-linecap: round; opacity: .13; }
  circle { fill: var(--amp-jewel); opacity: .13; }
  line.on { stroke: var(--amp-jewelHi); opacity: 1; filter: drop-shadow(0 0 1.2px var(--amp-jewelHi)); }
  circle.on { fill: var(--amp-jewelHi); opacity: 1; }
</style>
