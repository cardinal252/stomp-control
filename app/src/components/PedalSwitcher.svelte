<script lang="ts">
  // The pedals menu: which pedal is on screen, switching to another, removing one, adding one. With a single pedal
  // it is just the add button. `inline` draws the same rows inside another menu (the phone header's), which `onclose` closes.
  import { pedals, store, MAX_PEDALS } from "../lib/store.svelte";
  import { t } from "../lib/i18n.svelte";
  type Pedal = (typeof pedals.list)[number];
  let { inline = false, onclose }: { inline?: boolean; onclose?: () => void } = $props();
  let open = $state(false);
  const several = $derived(pedals.list.length > 1);
  const close = () => { open = false; onclose?.(); };
  function pick(p: Pedal) { close(); pedals.activate(p.unit); }
  function add() { close(); pedals.add(); }
  async function remove(p: Pedal) {
    if (pedals.list.length <= 2) close(); // the menu turns back into the add button
    await pedals.remove(p.unit);
  }
</script>

<svelte:window onkeydown={(e) => { if (open && e.key === "Escape") close(); }} />
{#snippet rows()}
  {#if several}
    {#each pedals.list as p (p.unit)}
      <div class="row" class:current={p === store} data-testid="pedal-row">
        <button type="button" class="item" role="menuitemradio" aria-checked={p === store} data-testid="pedal-pick" onclick={() => pick(p)}>
          <span class="dot" class:on={!!p.tree} aria-hidden="true"></span>
          <span class="label">{pedals.label(p)}</span>
          <span class="state">{p.tree ? t("chrome.pedals.connected") : t("chrome.pedals.notConnected")}</span>
        </button>
        <button type="button" class="x" aria-label={t("chrome.pedals.remove", { pedal: pedals.label(p) })} title={t("chrome.pedals.remove", { pedal: pedals.label(p) })} data-testid="pedal-remove" onclick={() => remove(p)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" /></svg>
        </button>
      </div>
    {/each}
    <div class="sep" role="separator"></div>
  {/if}
  <button type="button" class="item add" role="menuitem" data-testid="pedal-add" disabled={!pedals.canAdd} onclick={add}>
    <span aria-hidden="true">＋</span> {pedals.canAdd ? t("chrome.pedals.add") : t("chrome.pedals.max", { n: MAX_PEDALS })}
  </button>
{/snippet}
{#if inline}{@render rows()}{:else}
<div class="pedals" data-testid="pedal-switcher">
  {#if several}
    <button type="button" class="menu-btn" aria-haspopup="menu" aria-expanded={open} aria-label={t("chrome.pedals.menu", { pedal: pedals.label(store) })} data-testid="pedal-menu" onclick={() => (open = !open)}>
      <span class="dot" class:on={!!store.tree} aria-hidden="true"></span>
      <span class="name">{pedals.label(store)}</span>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
    </button>
    {#if open}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div class="backdrop" onclick={close}></div>
      <div class="pop" role="menu" aria-label={t("chrome.pedals.choose")} data-testid="pedal-pop">
        {@render rows()}
      </div>
    {/if}
  {:else}
    <button type="button" class="icon" aria-label={t("chrome.pedals.add")} title={t("chrome.pedals.add")} data-testid="pedal-add" onclick={() => pedals.add()}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M12 8v8M8 12h8" /></svg>
    </button>
  {/if}
</div>
{/if}

<style>
  .pedals { position: relative; display: flex; align-items: center; flex: none; }
  .menu-btn { display: flex; align-items: center; gap: 6px; height: 32px; max-width: 220px; padding: 0 10px; border-radius: var(--radius-control); background: var(--fill); color: var(--color-text); border: 1px solid var(--hairline); font-size: 12px; }
  .menu-btn .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dot { width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--muted); opacity: 0.5; }
  .dot.on { background: var(--color-success); opacity: 1; }
  .icon { width: var(--size-touch); height: var(--size-touch); border-radius: var(--radius-control); display: grid; place-items: center; color: var(--muted); flex: none; }
  .backdrop { position: fixed; inset: 0; z-index: 40; }
  .pop { position: absolute; right: 0; top: 38px; z-index: 41; min-width: 260px; max-width: 340px; display: flex; flex-direction: column; gap: 2px; padding: 6px; border-radius: 12px; background: var(--color-separator); border: 1px solid var(--color-track); box-shadow: var(--shadow-popover, 0 14px 40px rgba(0, 0, 0, 0.6)); }
  .row { display: flex; align-items: center; gap: 2px; border-radius: 8px; }
  .row.current { background: var(--fill); }
  .item { flex: 1; min-width: 0; min-height: 40px; display: flex; align-items: center; gap: 8px; padding: 0 10px; border-radius: 8px; text-align: left; background: transparent; color: var(--color-text); font-size: 14px; }
  .item:hover:not(:disabled) { background: var(--fill); }
  .item:disabled { opacity: 0.45; }
  .label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .state { font-size: 11px; color: var(--muted); flex: none; }
  .x { width: 36px; height: 36px; flex: none; display: grid; place-items: center; border-radius: 8px; color: var(--muted); }
  .x:hover { background: var(--fill); color: var(--color-danger); }
  .sep { height: 1px; background: var(--color-track); margin: 4px 0; }
  .add { color: var(--accent); }
  @media (max-width: 899px) { .menu-btn { max-width: 130px; } .icon { width: 36px; } }
</style>
