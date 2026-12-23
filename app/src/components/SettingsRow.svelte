<script lang="ts">
  import { store } from "../lib/store.svelte";
  import { formatFloat, type Node } from "../lib/model";
  import { isStatus, settingLabel, settingOption } from "../lib/settings";
  import Slider from "./Slider.svelte";
  import EnumControl from "./EnumControl.svelte";
  import ValueEdit from "./ValueEdit.svelte";
  let { node }: { node: Node } = $props();
  let entry: ValueEdit | undefined = $state();
  const text = $derived.by(() => {
    void store.rev;
    if (node.type === "float") {
      const name = node.path.split("\\").pop();
      if (name === "_freq") return `${formatFloat(node)} Hz`;
      if (node.meta.dec === 0 && !node.meta.unit) return String(Math.round(Number(node.value)));
      return formatFloat(node);
    }
    const v = String(node.value ?? "");
    if (!v) return "–";
    const shown = settingOption(node, v);
    return shown === v ? v.charAt(0) + v.slice(1).toLowerCase() : shown;
  });
  const name = $derived.by(() => { void store.rev; return settingLabel(node, (n) => store.tree?.get(node.path.replace(/\\[^\\]*$/, "\\" + n))?.value); });
</script>

<div class="row" data-testid="setting" data-path={node.path}>
  <span class="lbl">{name}</span>
  {#if isStatus(node)}
    <span class="val" data-testid="status-value">{text}</span>
  {:else if node.type === "float"}
    <div class="ctl"><Slider {node} onhold={() => entry?.begin()} /></div>
    <span class="val"><ValueEdit bind:this={entry} {node} label={name} testid="setting-value" {text} /></span>
  {:else}
    <EnumControl {node} label={name} />
  {/if}
</div>

<style>
  .row { min-height: 52px; padding: 4px 14px; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; border-bottom: 1px solid var(--color-separator); }
  /* A choice of two or three keeps its options' full width: when they and the label do not fit on one line (a phone,
     long option names such as Counterclockwise) the choice drops below the label instead of clipping its options. */
  .row :global(.seg) { flex: 1 0 auto; }
  .row:last-child { border-bottom: 0; }
  .lbl { flex: 1; }
  .ctl { width: 240px; max-width: 45%; }
  .val { width: 64px; text-align: right; color: var(--muted); font-variant-numeric: tabular-nums; }
  .lbl + .val { flex: none; width: auto; }
</style>
