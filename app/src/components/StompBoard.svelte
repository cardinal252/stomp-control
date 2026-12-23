<script lang="ts">
  // Live's Stomp view: every block in the chain as a small picture of its faceplate, all on one screen, lit when it is
  // on and dimmed when it is bypassed. A picture only (its knobs cannot be turned). With Tap blocks on, a tap
  // switches the block, through the same single write that Live's chain pills use.
  import { store } from "../lib/store.svelte";
  import { chainSlots, isBlockOn } from "../lib/model";
  import { blockCategory, blockName, effectiveBlock } from "../lib/blocks";
  import { faceFor } from "../lib/faceplates";
  import BlockFace from "./BlockFace.svelte";
  import { t } from "../lib/i18n.svelte";

  const blocks = $derived.by(() => {
    void store.rev;
    const tree = store.tree;
    if (!tree) return [];
    return chainSlots(tree).flatMap((s) => {
      if (!s.path) return [];
      const shown = effectiveBlock(tree, s.path), name = blockName(tree, s.path);
      const face = faceFor(tree, shown, name);
      const dual = !!face?.dual && isBlockOn(tree, face.dual.power) === true;
      return [{ path: s.path, shown, name, face, dual, cat: blockCategory(s.path), on: isBlockOn(tree, shown) === true }];
    });
  });

  /** Scale a picture to fit its box: the drawings differ in size, from a one-knob pedal to an amp stack. */
  function fit(box: HTMLElement) {
    const art = box.firstElementChild as HTMLElement;
    const measure = () => {
      if (!art.offsetWidth || !art.offsetHeight) return;
      art.style.setProperty("--k", String(Math.min(1, box.clientWidth / art.offsetWidth, box.clientHeight / art.offsetHeight)));
    };
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    ro?.observe(box);
    ro?.observe(art);
    measure();
    return { destroy: () => ro?.disconnect() };
  }
</script>

{#snippet card(b: (typeof blocks)[number])}
  <span class="art" use:fit><span class="pic" inert aria-hidden="true"><BlockFace face={b.face} power={b.shown} name={b.name} cat={b.cat} on={b.on} /></span></span>
  <span class="cap"><i class="led"></i><b>{b.name}</b></span>
  <span class="state">{b.on ? t("editor.faces.on") : t("editor.faces.bypassed")}{#if b.dual}&nbsp;· Dual Amp{/if}</span>
{/snippet}

<section class="board" aria-label={t("editor.live.chain")} data-testid="stomp-board">
  {#each blocks as b (b.path)}
    {#if store.liveBlockToggle}
      <button type="button" class="stomp" class:on={b.on} style="--cat: var(--cat-{b.cat})" aria-pressed={b.on} aria-label={b.name} title={t("editor.live.tapBlock")} data-testid="stomp" data-path={b.path} onclick={() => store.toggleLiveBlock(b.path)}>{@render card(b)}</button>
    {:else}
      <div class="stomp" class:on={b.on} style="--cat: var(--cat-{b.cat})" data-testid="stomp" data-path={b.path}>{@render card(b)}</div>
    {/if}
  {/each}
</section>

<style>
  .board { flex: 1 0 auto; display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); grid-auto-rows: minmax(190px, 1fr); gap: 12px; }
  .stomp { min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 10px; box-sizing: border-box; border-radius: 14px; border: 2px solid var(--color-separator); background: transparent; color: var(--muted); font: inherit; text-align: center; }
  .stomp.on { border-color: var(--cat); background: color-mix(in srgb, var(--cat) 14%, var(--color-surface)); color: var(--color-text); }
  .art { position: relative; flex: 1; width: 100%; min-height: 0; overflow: hidden; }
  .pic { position: absolute; left: 50%; top: 50%; width: max-content; text-align: initial; pointer-events: none; transform: translate(-50%, -50%) scale(var(--k, 0.4)); }
  .stomp:not(.on) .pic { filter: grayscale(1); opacity: 0.35; }
  .cap { display: flex; align-items: center; gap: 7px; max-width: 100%; font-size: 15px; }
  .cap b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .led { flex: none; width: 10px; height: 10px; border-radius: 50%; background: var(--color-track); }
  .on .led { background: var(--color-success); box-shadow: 0 0 8px var(--color-success); }
  .state { font-size: 12px; color: var(--muted); }
  button.stomp { cursor: pointer; }
  button.stomp:focus-visible { outline: 3px solid color-mix(in srgb, var(--color-accent) 50%, transparent); outline-offset: 2px; }
  @media (max-width: 599px) {
    .board { grid-template-columns: repeat(3, minmax(0, 1fr)); grid-auto-rows: minmax(130px, auto); gap: 8px; }
    .stomp { padding: 6px; }
    .cap { font-size: 12px; gap: 5px; }
    .led { width: 8px; height: 8px; }
    .state { font-size: 11px; }
  }
</style>
