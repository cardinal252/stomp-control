<script lang="ts">
  import { pedals, store } from "../lib/store.svelte";
  import { sourceLabel } from "../lib/api";
  import { viewport } from "../lib/viewport.svelte";
  import { currentPreset, presetLabel, presetList } from "../lib/model";
  import MasterCluster from "./MasterCluster.svelte";
  import LevelMeters from "./LevelMeters.svelte";
  import HeaderMenu from "./HeaderMenu.svelte";
  import PedalSwitcher from "./PedalSwitcher.svelte";
  import { librarySheet } from "../lib/librarysheet.svelte";
  import { t } from "../lib/i18n.svelte";
  const preset = $derived.by(() => {
    void store.rev;
    if (!store.tree) return { name: "", label: "" };
    const name = currentPreset(store.tree);
    const i = presetList(store.tree).find((p) => p.name === name)?.index;
    return { name, label: i === undefined ? "" : presetLabel(i, store.footswitches) };
  });
  /** Live uses this same header: its button is lit, and what the editing lock refuses there is greyed out. */
  const live = $derived(store.view === "live");
  const drawer = $derived(viewport.narrow || live);
  const open = $derived(drawer ? store.drawerOpen : store.sidebarOpen);
</script>

<header>
  <div class="left">
    <button type="button" class="icon" class:lit={drawer && open} aria-label={t("header.sidebarToggle")} aria-pressed={open} data-testid="sidebar-toggle"
      onclick={() => store.toggleSidebar(drawer)}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M9.5 5v14" /></svg>
    </button>
    <button type="button" class="icon" aria-label={t("header.undo")} title={store.canUndo ? t("header.undoTip", { label: store.undoLabel }) : t("header.undoNone")} disabled={!store.canUndo || live} data-testid="undo" onclick={() => store.undo()}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></svg>
    </button>
    <button type="button" class="icon" aria-label={t("header.redo")} title={store.canRedo ? t("header.redoTip", { label: store.redoLabel }) : t("header.redoNone")} disabled={!store.canRedo || live} data-testid="redo" onclick={() => store.redo()}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 14l5-5-5-5" /><path d="M20 9H10a6 6 0 0 0 0 12h3" /></svg>
    </button>
    <button type="button" class="icon ab" class:on={store.compare !== null} aria-label={t("header.compare")} aria-pressed={store.compare !== null} title={store.compare === "saved" ? t("header.compareSaved") : store.compare === "edited" ? t("header.compareEdited") : t("header.compareIdle")} disabled={live || (!store.dirty && store.compare === null)} data-testid="compare" onclick={() => store.toggleCompare()}>
      <span aria-hidden="true">{store.compare === "saved" ? "A" : store.compare === "edited" ? "B" : "A/B"}</span>
    </button>
  </div>
  <div class="mid">
    <button type="button" class="icon" aria-label={t("header.prevPreset")} onclick={() => store.step(-1)}>
      <svg width="12" height="18" viewBox="0 0 12 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 2L2 9l7 7" /></svg>
    </button>
    <div class="title" data-testid="current-preset">
      <div class="name" class:live>{preset.name}</div>
      <div class="sub">{preset.label ? t("header.presetNamed", { label: preset.label }) : t("header.preset")}{#if viewport.handset && pedals.list.length > 1}<span aria-hidden="true">·</span><span data-testid="header-pedal">{pedals.label(store)}</span>{/if}{#if store.dirty}<span aria-hidden="true">·</span><span class="edited" data-testid="edited"><i></i>{t("header.edited")}</span>{/if}</div>
    </div>
    <button type="button" class="icon" aria-label={t("header.nextPreset")} onclick={() => store.step(1)}>
      <svg width="12" height="18" viewBox="0 0 12 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 2l7 7-7 7" /></svg>
    </button>
  </div>
  <div class="right">
    {#if viewport.roomy}<LevelMeters /><MasterCluster />{/if}
    {#if !viewport.handset}<PedalSwitcher />{/if}
    <span class="conn"><i></i>{viewport.roomy ? "PRO" : store.name}<span class="badge">{sourceLabel(store.source)}</span></span>
    {#if !viewport.handset}
    <button type="button" class="icon" aria-label={t("header.library")} title={t("header.libraryTip")} data-testid="open-library" onclick={() => librarySheet.show("library")}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h4v16H5zM11 4h4v16h-4z" /><path d="M17.5 5.2l3.6 1 -3.3 13.6-3.6-1z" /></svg>
    </button>
    {/if}
    <button type="button" class="icon" class:lit={live} aria-label={t("header.live")} aria-pressed={live} title={t("header.live")} data-testid="live" onclick={() => (live ? store.exitLive() : store.enterLive())}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="2.4" fill="currentColor" /><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2" /></svg>
    </button>
    {#if !viewport.handset}
    <button type="button" class="icon" aria-label={t("header.settings")} data-testid="open-settings" onclick={() => store.openSettings()}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.2 4.6 L10.6 1.9 L13.4 1.9 L13.8 4.6 L16.0 5.5 L18.2 3.9 L20.1 5.8 L18.5 8.0 L19.4 10.2 L22.1 10.6 L22.1 13.4 L19.4 13.8 L18.5 16.0 L20.1 18.2 L18.2 20.1 L16.0 18.5 L13.8 19.4 L13.4 22.1 L10.6 22.1 L10.2 19.4 L8.0 18.5 L5.8 20.1 L3.9 18.2 L5.5 16.0 L4.6 13.8 L1.9 13.4 L1.9 10.6 L4.6 10.2 L5.5 8.0 L3.9 5.8 L5.8 3.9 L8.0 5.5Z" /><circle cx="12" cy="12" r="3" /></svg>
    </button>
    {/if}
    <button type="button" class="icon save" class:dirty={store.dirty} disabled={!store.dirty || live} aria-label={t("header.save")} data-testid="save"
      title={store.canSave ? (store.dirty ? t("header.saveTip") : t("header.saveTipClean")) : t("header.saveTipSim")}
      onclick={() => store.savePreset()}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3h11l4 4v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" /><path d="M8 3v5h7V3" /><path d="M8 21v-7h8v7" /></svg>
    </button>
    {#if viewport.handset}<HeaderMenu />{:else}
    <button type="button" class="icon" aria-label={t("header.disconnect")} title={t("header.disconnect")} data-testid="disconnect" onclick={() => store.requestDisconnect()}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v9" /><path d="M6.4 6.6a8 8 0 1 0 11.2 0" /></svg>
    </button>
    {/if}
  </div>
</header>

<style>
  header { grid-area: head; flex: none; height: calc(var(--size-toolbar) + env(safe-area-inset-top)); display: flex; align-items: center; padding: env(safe-area-inset-top) max(16px, var(--safe-right)) 0 max(16px, var(--safe-left)); background: var(--color-toolbar); border-bottom: 1px solid var(--hairline); }
  .left { flex: 1; display: flex; align-items: center; gap: 8px; }
  .right { flex: 1; display: flex; align-items: center; justify-content: flex-end; gap: 12px; }
  .mid { flex: none; display: flex; align-items: center; justify-content: center; gap: 4px; min-width: 0; }
  .icon.save.dirty { color: var(--color-accent); background: var(--fill); }
  .icon { width: var(--size-touch); height: var(--size-touch); border-radius: var(--radius-control); display: grid; place-items: center; color: var(--muted); flex: none; }
  .icon:disabled { opacity: 0.35; }
  /* the presets drawer or Live is open: the same tint as an active row in the phone menu */
  .icon.lit { color: var(--color-accent); background: color-mix(in srgb, var(--color-accent) 24%, transparent); }
  .ab { width: auto; min-width: var(--size-touch); padding: 0 8px; font-size: 12px; font-weight: 700; }
  .ab.on { background: var(--color-accent); color: var(--color-white); }
  .title { text-align: center; min-width: 0; max-width: 280px; }
  .name { font-size: 15px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sub { font-size: 11px; color: var(--muted); display: flex; align-items: center; justify-content: center; gap: 6px; }
  .edited { display: flex; align-items: center; gap: 4px; color: var(--color-warning); }
  .edited i { width: 6px; height: 6px; border-radius: 50%; background: var(--color-warning); }
  .conn { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); white-space: nowrap; }
  .conn i { width: 7px; height: 7px; border-radius: 50%; background: var(--color-success); }
  .badge { font-size: 11px; padding: 2px 8px; border-radius: 99px; background: var(--fill); color: var(--muted); }
  /* Undo, redo, A/B and Library add four buttons: drop the status text sooner so Save and Disconnect always fit. */
  @media (max-width: 1499px) {
    .right { gap: 8px; }
    .conn { display: none; }
    .left { gap: 0; }
    .left .icon, .right .icon { width: 36px; }
    .left .ab { width: auto; min-width: 36px; padding: 0 4px; }
    .title { max-width: 220px; }
  }
  .right :global(.pill-btn) { flex: none; white-space: nowrap; }
  @media (max-width: 899px) {
    header { padding: env(safe-area-inset-top) 8px 0; }
    /* the two sides stay equal, so the preset is in the middle of the screen; it gives way only when the buttons need the room */
    .mid { flex: 0 1 auto; }
    .right :global(.pill-btn:not(.primary)) { display: none; }
    .title { max-width: clamp(110px, 100vw - 626px, 220px); } /* what two equal sides leave */
  }
  /* Phones: what is used now and then is in the menu, so the seven buttons left are full touch size. */
  @media (max-width: 599px), (max-height: 500px) {
    .left .icon, .right .icon { width: var(--size-touch); }
    .left .ab { min-width: var(--size-touch); }
    .right { gap: 0; }
    /* in Live it is the only place the preset is named on a phone: larger, in the same row */
    .name.live { font-size: 20px; line-height: 1.2; }
  }
  /* iPhone portrait: the preset name gets a full row of its own below */
  @media (max-width: 599px) {
    header { height: auto; flex-wrap: wrap; padding: 4px 8px 2px; padding-top: max(4px, env(safe-area-inset-top)); }
    .left { flex: none; }
    .right { flex: 1 1 auto; min-width: 0; }
    .mid { order: 3; flex: 1 0 100%; }
    .title { max-width: none; flex: 1; }
  }
  /* on its side: one row, clear of the Dynamic Island */
  @media (max-height: 500px) {
    header { padding: env(safe-area-inset-top) max(8px, var(--safe-right)) 0 max(8px, var(--safe-left)); }
    .title { max-width: 340px; }
  }
</style>
