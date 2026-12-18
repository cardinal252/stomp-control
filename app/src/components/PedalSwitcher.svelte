<script lang="ts">
  // Which pedal is on screen, when more than one is open, and the buttons to add or close one.
  import { pedals, store } from "../lib/store.svelte";
  import { DEFAULT_UNIT } from "../lib/prefs";
  import { t } from "../lib/i18n.svelte";
  const name = (p: (typeof pedals.list)[number]) => (p.tree ? pedals.label(p) : t("chrome.pedals.offline", { name: pedals.label(p) }));
</script>

<div class="pedals" data-testid="pedal-switcher">
  {#if pedals.list.length > 1}
    <select aria-label={t("chrome.pedals.choose")} data-testid="pedal-select" value={pedals.active} onchange={(e) => pedals.activate(e.currentTarget.value)}>
      {#each pedals.list as p (p.unit)}<option value={p.unit}>{name(p)}</option>{/each}
    </select>
  {/if}
  <button type="button" class="icon" aria-label={t("chrome.pedals.add")} title={t("chrome.pedals.add")} data-testid="pedal-add" disabled={!pedals.canAdd} onclick={() => pedals.add()}>
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M12 8v8M8 12h8" /></svg>
  </button>
  {#if store.unit !== DEFAULT_UNIT}
    <button type="button" class="icon" aria-label={t("chrome.pedals.close")} title={t("chrome.pedals.close")} data-testid="pedal-close" onclick={() => pedals.remove(store.unit)}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" /></svg>
    </button>
  {/if}
</div>

<style>
  .pedals { display: flex; align-items: center; gap: 4px; flex: none; }
  select { max-width: 220px; height: 32px; border-radius: var(--radius-control); background: var(--fill); color: inherit; border: 1px solid var(--hairline); padding: 0 8px; font-size: 12px; }
  .icon { width: var(--size-touch); height: var(--size-touch); border-radius: var(--radius-control); display: grid; place-items: center; color: var(--muted); flex: none; }
  .icon:disabled { opacity: 0.35; }
  @media (max-width: 899px) { select { max-width: 110px; } .icon { width: 36px; } }
</style>
