<script lang="ts">
  // Chooses the loaded preset's footswitch LED colour: a row of swatches and a free choice. The colour is part of the
  // preset, so it lasts only once the preset is saved.
  import { store } from "../lib/store.svelte";
  import { PRESET_COLOR, hardwareBlock } from "../lib/policy";
  import { t } from "../lib/i18n.svelte";
  /** Clear, well separated colours for an LED; black switches it off. */
  const SWATCHES = ["ff0000", "ff6600", "ffcc00", "00aa00", "00ffaa", "00b6ff", "0033ff", "8800ff", "ff00aa", "ffffff", "000000"];
  const now = $derived.by(() => { void store.rev; const v = String(store.tree?.get(PRESET_COLOR)?.value ?? "").toLowerCase(); return /^[0-9a-f]{6}$/.test(v) ? v : ""; });
  const block = $derived(hardwareBlock(store.source, "value", PRESET_COLOR) ?? (store.editing ? null : t("library.needEditing")));
  const label = (c: string) => (c === "000000" ? t("chrome.presets.colourOff") : `#${c.toUpperCase()}`);
</script>

<div class="pc" role="group" aria-label={t("chrome.presets.colour")} data-testid="preset-colour">
  <div class="row">
    {#each SWATCHES as c (c)}
      <button type="button" class="sw" disabled={!!block || store.busy} aria-pressed={now === c} aria-label={label(c)} title={label(c)} data-testid="colour-{c}" onclick={() => store.setPresetColour(c)}><i class:off={c === "000000"} style:background="#{c}" aria-hidden="true"></i></button>
    {/each}
    <input type="color" disabled={!!block || store.busy} value="#{now || "000000"}" aria-label={t("chrome.presets.colourCustom")} title={t("chrome.presets.colourCustom")} data-testid="colour-custom" onchange={(e) => store.setPresetColour(e.currentTarget.value)} />
  </div>
  <p data-testid="colour-note">{block ?? t("chrome.presets.colourHint")}</p>
</div>

<style>
  .pc { margin: 4px 0 8px; }
  .row { display: flex; flex-wrap: wrap; align-items: center; }
  .sw { width: 40px; height: 40px; display: grid; place-items: center; border-radius: var(--radius-control); }
  .sw i { width: 24px; height: 24px; border-radius: 50%; border: 1px solid var(--hairline); position: relative; }
  .sw i.off::after { content: ""; position: absolute; left: 10px; top: 2px; width: 2px; height: 18px; background: var(--color-danger); transform: rotate(45deg); }
  .sw[aria-pressed="true"] i { outline: 2px solid var(--color-accent); outline-offset: 2px; }
  .sw:disabled, input:disabled { opacity: 0.4; }
  input { width: 40px; height: 32px; padding: 0; border: 0; background: transparent; }
  p { margin: 4px 0 0; font-size: 12px; color: var(--muted); }
</style>
