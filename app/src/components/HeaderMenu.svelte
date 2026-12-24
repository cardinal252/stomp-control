<script lang="ts">
  // The phone header's menu: what is used now and then (library, settings, pedals, disconnect), with words beside the
  // icons, so the header row keeps only what is needed while playing, at full touch size.
  import { tick } from "svelte";
  import { store } from "../lib/store.svelte";
  import { librarySheet } from "../lib/librarysheet.svelte";
  import { t } from "../lib/i18n.svelte";
  import PedalSwitcher from "./PedalSwitcher.svelte";
  let open = $state(false);
  let button: HTMLButtonElement | undefined = $state();
  let pop: HTMLDivElement | undefined = $state();
  const items = () => [...(pop?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
  async function toggle() {
    open = !open;
    if (!open) return;
    await tick();
    items()[0]?.focus({ preventScroll: true });
  }
  /** The setlist in use lights its row up and names itself there. */
  const setlist = $derived.by(() => { void store.rev; return store.activeSetlist; });
  const close = () => (open = false);
  function run(action: () => unknown) { close(); void action(); }
  // The menu owns its keys while it is open, so Esc does not also close the editor behind it.
  function key(e: KeyboardEvent) {
    if (!open) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); button?.focus(); return; }
    const by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!by) return;
    e.preventDefault();
    e.stopPropagation();
    const all = items();
    all[(all.indexOf(document.activeElement as HTMLButtonElement) + by + all.length) % all.length]?.focus();
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="wrap" onkeydown={key}>
  <button type="button" class="icon" class:on={open} bind:this={button} aria-label={t("header.menu")} aria-haspopup="menu" aria-expanded={open} data-testid="header-menu" onclick={toggle}>
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
  </button>
  {#if open}
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <div class="backdrop" data-testid="header-menu-backdrop" onclick={close}></div>
    <div class="pop" role="menu" aria-label={t("header.menu")} data-testid="header-menu-pop" bind:this={pop}>
      <button type="button" class="item" class:active={!!setlist} role="menuitem" data-testid="open-library" onclick={() => run(() => librarySheet.show("library"))}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h4v16H5zM11 4h4v16h-4z" /><path d="M17.5 5.2l3.6 1 -3.3 13.6-3.6-1z" /></svg>
        <span class="words">{t("header.library")}{#if setlist}<small data-testid="menu-setlist">{setlist.name}</small>{/if}</span>
      </button>
      <button type="button" class="item" role="menuitem" data-testid="open-settings" onclick={() => run(() => store.openSettings())}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.2 4.6 L10.6 1.9 L13.4 1.9 L13.8 4.6 L16.0 5.5 L18.2 3.9 L20.1 5.8 L18.5 8.0 L19.4 10.2 L22.1 10.6 L22.1 13.4 L19.4 13.8 L18.5 16.0 L20.1 18.2 L18.2 20.1 L16.0 18.5 L13.8 19.4 L13.4 22.1 L10.6 22.1 L10.2 19.4 L8.0 18.5 L5.8 20.1 L3.9 18.2 L5.5 16.0 L4.6 13.8 L1.9 13.4 L1.9 10.6 L4.6 10.2 L5.5 8.0 L3.9 5.8 L5.8 3.9 L8.0 5.5Z" /><circle cx="12" cy="12" r="3" /></svg>
        {t("header.settings")}
      </button>
      <div class="sep" role="separator"></div>
      <PedalSwitcher inline onclose={close} />
      <div class="sep" role="separator"></div>
      <button type="button" class="item" role="menuitem" data-testid="disconnect" onclick={() => run(() => store.requestDisconnect())}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v9" /><path d="M6.4 6.6a8 8 0 1 0 11.2 0" /></svg>
        {t("header.disconnect")}
      </button>
    </div>
  {/if}
</div>

<style>
  .wrap { position: relative; flex: none; }
  .icon { width: var(--size-touch); height: var(--size-touch); border-radius: var(--radius-control); display: grid; place-items: center; color: var(--color-text); }
  .icon.on { background: var(--fill); }
  .backdrop { position: fixed; inset: 0; z-index: 40; background: rgba(0, 0, 0, 0.35); }
  .pop { position: absolute; right: 0; top: calc(var(--size-touch) + 4px); z-index: 41; width: max-content; min-width: 250px; max-width: min(340px, calc(100vw - 16px)); max-height: calc(100vh - 130px); overflow-y: auto; display: flex; flex-direction: column; gap: 2px; padding: 6px; border-radius: 14px; background: var(--color-separator); border: 1px solid var(--color-track); box-shadow: var(--shadow-popover, 0 14px 40px rgba(0, 0, 0, 0.6)); }
  .item { flex: none; min-height: 48px; display: flex; align-items: center; gap: 12px; padding: 0 12px; border-radius: 9px; text-align: left; font-size: 16px; color: var(--color-text); }
  .item:hover { background: var(--fill); }
  .item svg { flex: none; color: var(--muted); }
  .item.active { background: color-mix(in srgb, var(--color-accent) 24%, transparent); }
  .item.active svg { color: var(--color-accent); }
  .words { min-width: 0; display: flex; flex-direction: column; }
  .words small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; color: var(--color-text-secondary); }
  .pop :global(.row.current) { background: color-mix(in srgb, var(--color-accent) 24%, transparent); }
  .sep { flex: none; height: 1px; background: var(--color-track); margin: 4px 0; }
  /* the pedal rows, at this menu's size */
  .pop :global(.item.add), .pop :global(.row .item) { flex: 1 0 auto; min-height: 48px; padding: 0 12px; font-size: 16px; }
</style>
