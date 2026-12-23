<script lang="ts">
  // A block's picture: its faceplate, a speaker for the Cab IR, or a plain card for a block with no drawing.
  // Used by the editor's Faces view and Live's Stomp board.
  import type { Face } from "../lib/faceplates";
  import Faceplate from "./Faceplate.svelte";
  import { t } from "../lib/i18n.svelte";
  let { face, power, name, cat, on }: { face: Face | null; power: string; name: string; cat: string; on: boolean } = $props();
</script>

{#if face}<Faceplate {face} {power} {on} />
{:else if cat === "ir"}
  <div class="cab" data-testid="face-cab" role="img" aria-label={t("editor.faces.cab", { name: name })}>
    <span class="gem" class:lit={on}></span>
    <div class="baffle"><svg viewBox="0 0 200 200" width="200" height="200" aria-hidden="true"><circle cx="100" cy="100" r="92" fill="var(--amp-tolexLo)" stroke="var(--amp-chromeLo)" stroke-width="4" /><circle cx="100" cy="100" r="78" fill="var(--amp-plate)" stroke="var(--amp-plateHi)" stroke-width="6" /><circle cx="100" cy="100" r="58" fill="var(--amp-tolex)" stroke="var(--amp-plateHi)" stroke-width="2" /><circle cx="100" cy="100" r="36" fill="var(--amp-plateHi)" /><circle cx="100" cy="100" r="16" fill="var(--amp-tolexLo)" />{#each [0, 90, 180, 270] as a}<circle cx={100 + 85 * Math.cos(((a + 45) * Math.PI) / 180)} cy={100 + 85 * Math.sin(((a + 45) * Math.PI) / 180)} r="3.5" fill="var(--amp-chrome)" />{/each}</svg></div>
  </div>
{:else}<div class="plain" style="--cat: var(--cat-{cat})"><strong>{name}</strong><small>{t("editor.faces.noDrawing")}</small></div>{/if}

<style>
  .cab { position: relative; width: 240px; height: 240px; box-sizing: border-box; padding: 20px; border-radius: 10px; display: grid; place-items: center; background: radial-gradient(rgba(255,255,255,.04) 1px, transparent 1.4px) 0 0 / 5px 5px, linear-gradient(180deg, var(--amp-tolexHi), var(--amp-tolex) 60%, var(--amp-tolexLo)); box-shadow: 0 14px 28px rgba(0,0,0,.55), inset 0 0 0 1px #000; }
  .cab .gem { position: absolute; top: 10px; left: 12px; width: 15px; height: 15px; border-radius: 50%; background: var(--color-track); }
  .cab .gem.lit { background: radial-gradient(circle at 38% 30%, var(--amp-jewelHi), var(--amp-jewel) 55%, var(--amp-tolexLo)); box-shadow: 0 0 12px 3px rgba(229,40,30,.55); }
  .baffle { display: grid; place-items: center; }
  .plain { width: 220px; height: 200px; border-radius: 12px; border: 2px solid var(--cat); background: var(--color-surface); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; }
  .plain small { color: var(--color-text-secondary); }
</style>
