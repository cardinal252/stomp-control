<script lang="ts">
  // The chain, in one of two views. Grid (default) is the tile strip. Faces shows each
  // block as its faceplate in a sideways-scrolling strip. Design: design/ChainScroll.dc.html.
  import { store } from "../lib/store.svelte";
  import ChainStrip from "./ChainStrip.svelte";
  import ChainFaces from "./ChainFaces.svelte";
  import Segmented from "./Segmented.svelte";
  import { t } from "../lib/i18n.svelte";
</script>

{#snippet pick()}
  <div class="pick" data-testid="chain-view-pick">
    <Segmented options={["Grid", "Faces"]} value={store.chainView === "faces" ? "Faces" : "Grid"} label={t("editor.chainView.label")} text={(o) => (o === "Faces" ? t("editor.chainView.faces") : t("editor.chainView.grid"))} onpick={(o) => store.setChainView(o === "Faces" ? "faces" : "grid")} />
  </div>
{/snippet}
<!-- In the grid the choice sits on the "Signal chain" caption row and scrolls with the chain, so it never covers a
     block (and costs the chain no extra row). Faces has its own rail above the strip. -->
{#if store.facesView}
  <div class="rail">{@render pick()}</div>
  <ChainFaces />
{:else}
  <ChainStrip viewPick={pick} />
{/if}

<style>
  .pick { display: flex; width: 100%; }
  .rail { display: flex; width: 200px; margin: 8px 16px 0 auto; flex: none; }
</style>
