<script lang="ts">
  // Library > Presets: the presets stored on the pedal, with what can be done to each. The dialogs (name, delete, unsaved
  // edits) are the app's own and show above the sheet.
  import { store } from "../lib/store.svelte";
  import { PRESET_COLOR, hardwareBlock } from "../lib/policy";
  import { currentPreset, presetLabel, presetSlots } from "../lib/model";
  import { t } from "../lib/i18n.svelte";
  import PresetColour from "./PresetColour.svelte";
  const slots = $derived.by(() => { void store.rev; return store.tree ? presetSlots(store.tree) : []; });
  const stored = $derived(slots.filter((p) => p.name));
  const current = $derived.by(() => { void store.rev; return store.tree ? currentPreset(store.tree) : ""; });
  const colour = $derived.by(() => { void store.rev; const v = String(store.tree?.get(PRESET_COLOR)?.value ?? ""); return /^[0-9a-f]{6}$/i.test(v) ? `#${v}` : null; });
  let query = $state("");
  const q = $derived(query.trim().toLowerCase());
  const shown = $derived(stored.filter((p) => p.name.toLowerCase().includes(q)));
  const need = $derived(store.editing ? null : t("library.needEditing"));
  const renameBlock = $derived(hardwareBlock(store.source, "presetRename") ?? need);
  const moveBlock = $derived(hardwareBlock(store.source, "presetMove") ?? need);
  let colouring = $state(false);
  // Ticking presets to export or delete them together; "Select all" takes what the search shows. Kept by name, not by
  // slot: a preset moved meanwhile (in the preset list, or on the pedal) keeps its own tick.
  let picking = $state(false);
  let chosen = $state<string[]>([]);
  const picked = $derived(stored.filter((p) => chosen.includes(p.name)));
  const allPicked = $derived(shown.length > 0 && shown.every((p) => chosen.includes(p.name)));
  function endPick() { picking = false; chosen = []; }
  const toggle = (name: string) => { chosen = chosen.includes(name) ? chosen.filter((c) => c !== name) : [...chosen, name]; };
  function toggleAll() {
    const names = shown.map((p) => p.name);
    chosen = allPicked ? chosen.filter((c) => !names.includes(c)) : [...new Set([...chosen, ...names])];
  }
  async function exportPicked() { if (await store.exportPresets(picked.map((p) => p.name))) endPick(); }
  // Moving one: the list shows every slot, empty ones too, and each offers to take it (a finger cannot drag here).
  let moving = $state<string | null>(null);
  const from = $derived(moving ? slots.findIndex((p) => p.name === moving) : -1);
  const rows = $derived(from >= 0 ? slots.filter((p) => p.name.toLowerCase().includes(q)) : shown);
  function startMove(name: string) { query = ""; colouring = false; moving = name; }
  async function moveTo(to: number, swap: boolean) {
    const at = from;
    moving = null;
    await (swap ? store.swapPreset(at, to) : store.movePreset(at, to));
  }
</script>

<div class="bar">
  <input type="search" placeholder={t("chrome.presets.search")} aria-label={t("chrome.presets.searchLabel")} data-testid="pr-filter" bind:value={query} />
  <span class="muted" data-testid="pr-count">{t("library.ofTotal", { n: stored.length, total: slots.length })}</span>
  <button type="button" class="pill-btn" aria-pressed={picking} disabled={from >= 0} data-testid="pr-select" onclick={() => (picking ? endPick() : (picking = true))}>{picking ? t("chrome.common.done") : t("chrome.presets.select")}</button>
</div>
{#if picking}
  <div class="bar picks" data-testid="pr-picks">
    <label class="all"><input type="checkbox" checked={allPicked} disabled={!shown.length} data-testid="pr-all" onchange={toggleAll} />{t("library.mm.selectAll")}</label>
    <span class="muted" data-testid="pr-picked">{t("chrome.presets.selected", { count: picked.length })}</span>
    <button type="button" class="pill-btn" disabled={!picked.length || store.busy} data-testid="pr-export-picked" onclick={exportPicked}>{t("chrome.presets.export")}</button>
    <button type="button" class="pill-btn" disabled={!picked.length || !!need || store.busy} title={need ?? undefined} data-testid="pr-delete-picked" onclick={() => store.beginDeleteMany(picked.map((p) => p.index))}>{t("chrome.presets.delete")}</button>
  </div>
{/if}
{#if from >= 0}
  <div class="bar moving" role="status" data-testid="pr-moving"><span>{t("library.pr.moving", { name: moving! })}</span>
    <button type="button" class="pill-btn" data-testid="pr-move-cancel" onclick={() => (moving = null)}>{t("library.cancel")}</button></div>
{/if}
<p class="muted">{t("library.pr.help")}</p>
{#if renameBlock}<p class="muted" data-testid="pr-blocked">{renameBlock}</p>{/if}
<ul data-testid="pr-items">
  {#each rows as p (p.index)}
    {@const on = !!p.name && p.name === current}
    <li class:on aria-current={on ? "true" : undefined} data-testid="pr-item">
      <span class="no">{presetLabel(p.index, store.footswitches)}</span>
      {#if picking}
        <label class="nm"><input type="checkbox" checked={chosen.includes(p.name)} aria-label={t("chrome.presets.selectNamed", { name: p.name })} data-testid="pr-check" onchange={() => toggle(p.name)} />{p.name}</label>
      {:else if from >= 0}
        <span class="nm" class:muted={!p.name}>{p.name || t("chrome.presets.empty")}</span>
        {#if p.index !== from}<span class="acts">
          <!-- into an empty slot nothing else has to shift -->
          <button type="button" class="pill-btn" disabled={store.busy} data-testid="pr-move-here" onclick={() => moveTo(p.index, !p.name)}>{t("library.pr.moveHere")}</button>
          {#if p.name}<button type="button" class="pill-btn" disabled={store.busy} data-testid="pr-swap" onclick={() => moveTo(p.index, true)}>{t("library.pr.swap")}</button>{/if}
        </span>{/if}
      {:else}
      <span class="nm">{p.name}</span>
      <button type="button" class="pill-btn mv" disabled={!!moveBlock || store.busy} title={moveBlock ?? t("library.pr.move")} aria-label={t("library.pr.moveNamed", { name: p.name })} data-testid="pr-move" onclick={() => startMove(p.name)}>⇅</button>
      <span class="acts">
        {#if on}
          {#if colour}<button type="button" class="pill-btn" aria-expanded={colouring} data-testid="pr-colour" onclick={() => (colouring = !colouring)}><i style:background={colour} aria-hidden="true"></i>{t("chrome.presets.colour")}</button>{/if}
        {:else}<button type="button" class="pill-btn" disabled={store.busy} data-testid="pr-load" onclick={() => store.selectPreset(p.name)}>{t("library.pr.load")}</button>{/if}
        <button type="button" class="pill-btn" disabled={!!renameBlock || store.busy} title={renameBlock ?? undefined} data-testid="pr-rename" onclick={() => store.beginRename(p.index)}>{t("chrome.presets.rename")}</button>
        <button type="button" class="pill-btn" disabled={!!need || store.busy} title={need ?? undefined} data-testid="pr-saveas" onclick={() => store.beginSaveAs(p.name)}>{t("chrome.presets.saveAs")}</button>
        <button type="button" class="pill-btn" disabled={!!need || store.busy} title={need ?? undefined} data-testid="pr-delete" onclick={() => store.beginDelete(p.index)}>{t("chrome.presets.delete")}</button>
      </span>
      {#if on && colouring}<div class="pick"><PresetColour /></div>{/if}
      {/if}
    </li>
  {:else}<li class="muted">{t("library.pr.none")}</li>{/each}
</ul>

<style>
  .bar { display: flex; align-items: center; gap: 12px; }
  .bar input[type="search"] { flex: 1; min-width: 0; height: 36px; padding: 0 12px; border: 0; border-radius: var(--radius-control); background: var(--fill); color: var(--color-text); font: inherit; }
  .muted { color: var(--muted); font-size: 12px; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; padding: 6px 8px; border-top: 1px solid var(--hairline); }
  li.on { background: var(--fill); border-radius: var(--radius-control); }
  .no { flex: none; min-width: 32px; font-size: 12px; color: var(--muted); }
  .nm { flex: 1 1 140px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  label { display: flex; align-items: center; gap: 10px; min-height: 36px; cursor: pointer; }
  .picks, .moving { margin-top: 8px; flex-wrap: wrap; }
  .picks .muted { flex: 1; }
  .moving { padding: 8px 12px; border-radius: var(--radius-control); background: var(--fill); font-size: 13px; }
  .moving span { flex: 1 1 200px; }
  .on .nm { font-weight: 600; }
  .acts { display: flex; flex-wrap: wrap; gap: 6px; }
  .acts i { display: inline-block; width: 12px; height: 12px; margin-right: 6px; border-radius: 50%; border: 1px solid var(--hairline); vertical-align: -1px; }
  .mv { flex: none; padding: 0 10px; }
  .pick { flex: 1 1 100%; }
  /* Phones: the four buttons on one line */
  @media (max-width: 560px) { .picks { gap: 6px 8px; } .picks .pill-btn { padding: 0 9px; font-size: 13px; } .acts { gap: 4px; } .acts .pill-btn { padding: 0 9px; font-size: 13px; } }
</style>
