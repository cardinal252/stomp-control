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
  let colouring = $state(false);
</script>

<div class="bar">
  <input type="search" placeholder={t("chrome.presets.search")} aria-label={t("chrome.presets.searchLabel")} data-testid="pr-filter" bind:value={query} />
  <span class="muted" data-testid="pr-count">{t("library.ofTotal", { n: stored.length, total: slots.length })}</span>
</div>
<p class="muted">{t("library.pr.help")}</p>
{#if renameBlock}<p class="muted" data-testid="pr-blocked">{renameBlock}</p>{/if}
<ul data-testid="pr-items">
  {#each shown as p (p.index)}
    {@const on = p.name === current}
    <li class:on aria-current={on ? "true" : undefined} data-testid="pr-item">
      <span class="no">{presetLabel(p.index, store.footswitches)}</span>
      <span class="nm">{p.name}</span>
      <span class="acts">
        {#if on}
          {#if colour}<button type="button" class="pill-btn" aria-expanded={colouring} data-testid="pr-colour" onclick={() => (colouring = !colouring)}><i style:background={colour} aria-hidden="true"></i>{t("chrome.presets.colour")}</button>{/if}
        {:else}<button type="button" class="pill-btn" disabled={store.busy} data-testid="pr-load" onclick={() => store.selectPreset(p.name)}>{t("library.pr.load")}</button>{/if}
        <button type="button" class="pill-btn" disabled={!!renameBlock || store.busy} title={renameBlock ?? undefined} data-testid="pr-rename" onclick={() => store.beginRename(p.index)}>{t("chrome.presets.rename")}</button>
        <button type="button" class="pill-btn" disabled={!!need || store.busy} title={need ?? undefined} data-testid="pr-saveas" onclick={() => store.beginSaveAs(p.name)}>{t("chrome.presets.saveAs")}</button>
        <button type="button" class="pill-btn" disabled={!!need || store.busy} title={need ?? undefined} data-testid="pr-delete" onclick={() => store.beginDelete(p.index)}>{t("chrome.presets.delete")}</button>
      </span>
      {#if on && colouring}<div class="pick"><PresetColour /></div>{/if}
    </li>
  {:else}<li class="muted">{t("library.pr.none")}</li>{/each}
</ul>

<style>
  .bar { display: flex; align-items: center; gap: 12px; }
  .bar input { flex: 1; min-width: 0; height: 36px; padding: 0 12px; border: 0; border-radius: var(--radius-control); background: var(--fill); color: var(--color-text); font: inherit; }
  .muted { color: var(--muted); font-size: 12px; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; padding: 6px 8px; border-top: 1px solid var(--hairline); }
  li.on { background: var(--fill); border-radius: var(--radius-control); }
  .no { flex: none; min-width: 32px; font-size: 12px; color: var(--muted); }
  .nm { flex: 1 1 140px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .on .nm { font-weight: 600; }
  .acts { display: flex; flex-wrap: wrap; gap: 6px; }
  .acts i { display: inline-block; width: 12px; height: 12px; margin-right: 6px; border-radius: 50%; border: 1px solid var(--hairline); vertical-align: -1px; }
  .pick { flex: 1 1 100%; }
  /* Phones: the four buttons on one line */
  @media (max-width: 560px) { .acts { gap: 4px; } .acts .pill-btn { padding: 0 9px; font-size: 13px; } }
</style>
