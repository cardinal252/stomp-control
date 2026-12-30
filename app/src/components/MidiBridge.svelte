<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { pedals, store } from "../lib/store.svelte";
  import { bluetoothMidiKind, bridgePorts, connectBluetoothMidi, disconnectBluetoothMidi, inTauri, knownBluetoothMidi, openBluetoothMidi, scanBluetoothMidi, type BluetoothMidi, type MidiController } from "../lib/api";
  import { displayChain } from "../lib/chain";
  import { bridgeTargets, groupTargets, midiTargetGroup } from "../lib/midimap";
  import { TRANSFER_MAX_BYTES } from "../lib/transfer";
  import { t } from "../lib/i18n.svelte";
  import { BRIDGE_KINDS, DEFAULT_UNIT, canToggle, isBridgeKind, type BridgeKind } from "../lib/prefs";
  import { ACTION_KINDS, MODEL_AMP, NUMBERED, SETLIST_ACTIONS, VIEW_ACTIONS, actionKinds, actionTarget, effectTarget, isActionTarget, parseAction, parseEffectAction, parseViewAction, type SetlistAction } from "../lib/midiactions";
  const desktop = inTauri();
  let ports = $state<string[]>([]);
  let portError = $state("");
  // A rule's parameters come from its own pedal (the one on screen when that pedal is not connected).
  const treeOf = (unit: string | undefined) => pedals.get(unit ?? DEFAULT_UNIT)?.tree ?? store.tree;
  const targetsFor = (unit: string | undefined) => { void store.rev; for (const p of pedals.list) void p.rev; const tree = treeOf(unit); return tree ? bridgeTargets(tree) : []; };
  const label = (targets: ReturnType<typeof targetsFor>, p: string) => targets.find((x) => x.path === p)?.label ?? p;
  // Effect templates (a development feature): one choice per template and block of its kind, so Delay and Delay 2 can
  // each have their own. With the switch off only a rule's own choice is listed, so the rule still reads right.
  const effectLabel = (unit: string | undefined, target: string) => {
    const a = parseEffectAction(target), tree = treeOf(unit), e = store.templates.find((x) => x.id === a?.id);
    if (!a || !e) return t("prefs.bridge.effect.missing");
    const words = { name: e.template.name, block: tree?.get(a.block) ? midiTargetGroup(tree, a.block) : e.template.label };
    // Still offered when the loaded preset lacks the block (a rule serves every preset), but it says so.
    const chain = tree && displayChain(tree);
    return t(chain && !chain.slots.includes(a.block) ? "prefs.bridge.effect.recallAway" : "prefs.bridge.effect.recall", words);
  };
  const effectsFor = (r: { unit?: string; target: string }) => {
    void store.rev;
    const tree = treeOf(r.unit);
    const all = store.devMode && tree
      ? store.templates.flatMap((e) => tree.children("root\\app").filter((n) => n.itemType === "block" && n.desc === e.template.kind).map((n) => effectTarget(e.id, n.path))).filter((x) => parseEffectAction(x))
      : [];
    return parseEffectAction(r.target) && !all.includes(r.target) ? [...all, r.target] : all;
  };
  const several = $derived(pedals.list.length > 1);
  async function refreshPorts() {
    try { ports = await bridgePorts(); portError = ""; } catch (e) { portError = e instanceof Error ? e.message : String(e); }
  }
  const listening = $derived(ports.filter((p) => !store.bridgeOff.includes(p)).length);
  // Bluetooth MIDI: Apple's screen inside the app on iPad, Audio MIDI Setup on macOS and the Bluetooth settings on Windows (then the ports are listed again
  // when this window is back in front), our own list of controllers on Android, nothing elsewhere.
  let bluetooth = $state<BluetoothMidi>("none");
  let inSystemTool = $state(false);
  let heard = $state<MidiController[] | null>(null); // what the last search found
  let known = $state<MidiController[]>([]); // connected before: these reconnect by themselves
  const controllers = $derived([...known, ...(heard ?? []).filter((c) => !known.some((k) => k.id === c.id)).map((c) => ({ ...c, known: false, connected: false }))]);
  let looking = $state(false);
  let linking = $state(""); // the controller being connected or disconnected
  const words = (e: unknown) => (e instanceof Error ? e.message : String(e));
  const linked = (list: MidiController[]) => list.filter((c) => c.connected).map((c) => c.id).sort().join();
  /** Read which remembered controllers are connected now, and the ports again when that changed. */
  async function readKnown() {
    const before = linked(known);
    try { known = await knownBluetoothMidi(); } catch { return; }
    if (linked(known) !== before && !linking) await refreshPorts();
  }
  // A remembered controller comes and goes by itself, so its row follows while this card is open.
  $effect(() => {
    if (bluetooth !== "list") return;
    untrack(() => void readKnown()); // it reads the list it sets
    const timer = setInterval(() => { if (!linking && !looking) void readKnown(); }, 3000);
    return () => clearInterval(timer);
  });
  const action = (c: MidiController) => t(c.connected ? "prefs.bridge.bt.disconnect" : c.known ? "prefs.bridge.bt.forget" : "prefs.bridge.bt.connect");
  async function look() {
    portError = "";
    looking = true;
    try { heard = await scanBluetoothMidi(); await readKnown(); } catch (e) { portError = words(e); } finally { looking = false; }
  }
  async function link(c: MidiController) {
    portError = "";
    linking = c.id;
    let failed = "";
    try {
      await (c.known ? disconnectBluetoothMidi(c.id) : connectBluetoothMidi(c.id));
    } catch (e) { failed = words(e); }
    await readKnown();
    await refreshPorts();
    if (failed) portError = t("prefs.bridge.bt.failed", { name: c.name, reason: failed });
    linking = "";
  }
  async function openBluetooth() {
    if (bluetooth === "list") return look();
    portError = "";
    try {
      await openBluetoothMidi(bluetooth === "picker" ? () => void refreshPorts() : undefined);
      inSystemTool = bluetooth === "system" || bluetooth === "settings";
    } catch (e) { portError = e instanceof Error ? e.message : String(e); }
  }
  const backInFront = () => { if (inSystemTool && !store.bridgeOn) void refreshPorts(); };
  onMount(() => {
    if (!desktop) return;
    void refreshPorts();
    void bluetoothMidiKind().then((k) => (bluetooth = k), () => {});
  });
  const set = (i: number, patch: Partial<(typeof store.bridgeRules)[number]>) => store.setBridgeRules(store.bridgeRules.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  // A new rule is for the pedal on screen.
  const add = () => store.setBridgeRules([...store.bridgeRules, { channel: null, cc: 1, target: "", min: 0, max: 100, ...(store.unit === DEFAULT_UNIT ? {} : { unit: store.unit }) }]);
  /** Another rule on the same press, right after this one: rules on one press run in list order, so an amp and its EQs change together. */
  function addToPress(i: number) {
    const rules = store.bridgeRules;
    if (store.bridgeLearn !== null && store.bridgeLearn > i) store.bridgeLearn++; // keeps pointing at the same rule
    store.setBridgeRules([...rules.slice(0, i + 1), { ...rules[i], target: "", min: 0, max: 100, toggle: undefined }, ...rules.slice(i + 1)]);
  }
  let fileInput = $state<HTMLInputElement>();
  let fileError = $state("");
  async function readRules(e: Event & { currentTarget: HTMLInputElement }) {
    const f = e.currentTarget.files?.[0];
    e.currentTarget.value = "";
    fileError = "";
    if (!f) return;
    try {
      if (f.size > TRANSFER_MAX_BYTES) throw new Error(t("prefs.bridge.fileTooLarge"));
      await store.importBridgeRules(await f.text());
    } catch (err) { fileError = err instanceof Error ? err.message : String(err); }
  }
  async function exportRules() {
    fileError = "";
    try { await store.exportBridgeRules(); } catch (err) { fileError = err instanceof Error ? err.message : String(err); }
  }
  // A rule points at a parameter or at a setlist action. Actions listen for a press (CC, note or program change);
  // parameters for a position (anything but a program change).
  type Rule = (typeof store.bridgeRules)[number];
  const kindsFor = (r: Rule): readonly BridgeKind[] => (isActionTarget(r.target) ? actionKinds(r.target) : BRIDGE_KINDS.filter((k) => k !== "program" || (!r.target && r.kind === "program")));
  function setTarget(i: number, r: Rule, value: string) {
    if (value === MODEL_AMP) { set(i, { target: value, toggle: undefined, kind: undefined, ...(r.kind && r.kind !== "cc" ? { cc: 1 } : {}) }); return; }
    if (parseViewAction(value) || parseEffectAction(value)) {
      // A screen action or an effect template listens for a press, like a setlist action (a program change only by its own number).
      const kind = r.kind ?? "cc";
      set(i, { target: value, toggle: undefined, kind: (ACTION_KINDS as readonly string[]).includes(kind) && parseAction(r.target)?.action !== "programSong" ? r.kind : undefined });
      return;
    }
    const action = value.startsWith("action:") ? (value.slice(7) as SetlistAction) : null;
    const kind = r.kind ?? "cc";
    if (action) {
      const target = actionTarget(action, parseAction(r.target)?.n);
      set(i, { target, toggle: undefined, kind: action === "programSong" ? "program" : (ACTION_KINDS as readonly string[]).includes(kind) ? r.kind : undefined });
    } else {
      set(i, { target: value, kind: kind === "program" ? undefined : r.kind });
    }
  }
  const remove = (i: number) => store.setBridgeRules(store.bridgeRules.filter((_, k) => k !== i));
</script>

<svelte:window onfocus={backInFront} />

<div data-testid="midi-bridge" class="wrap">
  <h3>{t("prefs.bridge.title")}</h3>
  {#if !desktop}
    <div class="card"><div class="row"><span class="grow">{t("prefs.bridge.desktopOnly")}</span></div></div>
  {:else}
    <div class="card">
      <div class="row">
        <span class="grow">{ports.length ? t("prefs.bridge.listenOn") : t("prefs.bridge.noInput")}</span>
        <button type="button" data-testid="bridge-rescan" disabled={store.bridgeOn} onclick={refreshPorts}>{t("prefs.bridge.rescan")}</button>
        {#if bluetooth !== "none"}
          <button type="button" data-testid="bridge-bluetooth" disabled={bluetooth === "list" ? looking || !!linking : store.bridgeOn} onclick={openBluetooth}>{t("prefs.bridge.bluetooth")}</button>
        {/if}
        {#if store.bridgeOn}
          <button type="button" data-testid="bridge-toggle" onclick={() => store.stopBridge()}>{t("prefs.bridge.stop")}</button>
        {:else}
          <button type="button" data-testid="bridge-toggle" disabled={!listening || !store.tree} onclick={() => store.startBridge()}>{t("prefs.bridge.start")}</button>
        {/if}
      </div>
      {#if looking}<div class="row" role="status" data-testid="bt-looking"><span class="grow">{t("prefs.bridge.bt.looking")}</span></div>
      {:else if heard && !controllers.length}<div class="row" data-testid="bt-none"><span class="grow">{t("prefs.bridge.bt.none")}</span></div>{/if}
      {#each controllers as c (c.id)}
        <div class="row" data-testid="bt-controller"><span class="grow">{c.name}{#if c.known && !c.connected}<small data-testid="bt-waiting">{t("prefs.bridge.bt.waiting")}</small>{/if}</span>
          <!-- while the bridge listens to it, closing our end would not disconnect it -->
          <button type="button" data-testid="bt-link" disabled={!!linking || (c.connected && store.bridgeOn)} aria-label="{action(c)}: {c.name}" onclick={() => link(c)}>{linking === c.id ? t("prefs.bridge.bt.wait") : action(c)}</button></div>
      {/each}
      {#each ports as p, i (i)}
        <div class="row" data-testid="bridge-port-row">
          <label class="ed grow"><input type="checkbox" class="chk" data-testid="bridge-port" aria-label={t("prefs.bridge.listenPort", { port: p })} disabled={store.bridgeOn} checked={!store.bridgeOff.includes(p)}
            onchange={(e) => store.setBridgePortOn(p, e.currentTarget.checked)} />{p}</label>
        </div>
      {/each}
      {#each store.bridgeRules as r, i (i)}
        {@const act = parseAction(r.target)}
        {@const view = parseViewAction(r.target)}
        {@const effect = parseEffectAction(r.target)}
        {@const effects = effectsFor(r)}
        {@const targets = targetsFor(r.unit)}
        <div class="row" data-testid="bridge-rule">
          {#if several || (r.unit && r.unit !== DEFAULT_UNIT)}
            <select class="pedal" aria-label={t("prefs.bridge.pedalAria")} data-testid="bridge-pedal" value={r.unit ?? DEFAULT_UNIT}
              onchange={(e) => { const u = e.currentTarget.value; set(i, { unit: u === DEFAULT_UNIT ? undefined : u }); }}>
              {#each pedals.list as p (p.unit)}<option value={p.unit}>{pedals.label(p)}</option>{/each}
              {#if r.unit && !pedals.get(r.unit)}<option value={r.unit}>{t("chrome.pedals.slot", { n: r.unit.charCodeAt(0) - 96 })}</option>{/if}
            </select>
          {/if}
          <label class="num ed">{t("prefs.bridge.ch")} <input type="number" min="1" max="16" aria-label={t("prefs.bridge.channelAria")} value={r.channel ?? ""} placeholder={t("prefs.bridge.any")}
            onchange={(e) => set(i, { channel: e.currentTarget.value === "" ? null : Number(e.currentTarget.value) })} /></label>
          <select class="kind" aria-label={t("prefs.bridge.kindAria")} data-testid="bridge-kind" value={r.kind ?? "cc"}
            disabled={parseAction(r.target)?.action === "programSong"}
            onchange={(e) => { const v = e.currentTarget.value; const kind: BridgeKind = isBridgeKind(v) ? v : "cc"; set(i, { kind: kind === "cc" ? undefined : kind, ...(canToggle(kind) ? {} : { toggle: undefined }), ...(kind === "cc14" && r.cc > 31 ? { cc: 1 } : {}) }); }}>
            {#each kindsFor(r) as k (k)}<option value={k}>{t(`prefs.bridge.kind.${k}`)}</option>{/each}
          </select>
          {#if (r.kind ?? "cc") !== "pitchbend" && (r.kind ?? "cc") !== "pressure" && parseAction(r.target)?.action !== "programSong"}
            <label class="num ed"><input type="number" min="0" max={r.kind === "cc14" ? 31 : 127} aria-label={(r.kind ?? "cc") === "cc" ? t("prefs.bridge.ccAria") : t("prefs.bridge.numberAria")} data-testid="bridge-cc" value={r.cc} onchange={(e) => set(i, { cc: Number(e.currentTarget.value) })} /></label>
          {/if}
          <button type="button" data-testid="bridge-learn" disabled={!store.bridgeOn || (r.kind ?? "cc") !== "cc"} onclick={() => (store.bridgeLearn = store.bridgeLearn === i ? null : i)}>{store.bridgeLearn === i ? t("prefs.bridge.listening") : t("prefs.bridge.learn")}</button>
          <select aria-label={t("prefs.bridge.parameter")} class="target" data-testid="bridge-target" value={act ? `action:${act.action}` : r.target} onchange={(e) => setTarget(i, r, e.currentTarget.value)}>
            <option value="">{t("prefs.bridge.chooseParam")}</option>
            <optgroup label={t("prefs.bridge.setlistActions")}>
              {#each SETLIST_ACTIONS as a (a)}<option value={`action:${a}`}>{t(`prefs.bridge.action.${a}`)}</option>{/each}
            </optgroup>
            <optgroup label={t("prefs.bridge.viewActions")}>
              {#each VIEW_ACTIONS as a (a)}<option value={`view:${a}`}>{t(`prefs.bridge.view.${a}`)}</option>{/each}
            </optgroup>
            <optgroup label={t("prefs.bridge.modelActions")}>
              <option value={MODEL_AMP}>{t("prefs.bridge.model.amp")}</option>
            </optgroup>
            {#if effects.length}
              <optgroup label={t("prefs.bridge.effectActions")}>
                {#each effects as x (x)}<option value={x}>{effectLabel(r.unit, x)}</option>{/each}
              </optgroup>
            {/if}
            {#if r.target && !act && !view && !effect && r.target !== MODEL_AMP && !targets.some((x) => x.path === r.target)}
              <optgroup label={t("prefs.bridge.parameters")}><option value={r.target}>{label(targets, r.target)}</option></optgroup>
            {/if}
            {#each groupTargets(targets) as g (g.group)}
              <optgroup label={g.group}>
                {#each g.items as p (p.path)}<option value={p.path}>{p.label}</option>{/each}
              </optgroup>
            {/each}
          </select>
          {#if act}
            {#if act.n !== null}
              <label class="num ed"><input type="number" min="1" max={NUMBERED[act.action]} aria-label={t("prefs.bridge.actionNumberAria")} data-testid="bridge-action-number" value={act.n}
                onchange={(e) => set(i, { target: actionTarget(act.action, Number(e.currentTarget.value)) })} /></label>
            {/if}
          {:else if !view && !effect && r.target !== MODEL_AMP}
            <label class="num ed"><input type="number" min="0" max="100" aria-label={t("prefs.bridge.minAria")} value={r.min} onchange={(e) => set(i, { min: Number(e.currentTarget.value) })} />–<input type="number" min="0" max="100" aria-label={t("prefs.bridge.maxAria")} value={r.max} onchange={(e) => set(i, { max: Number(e.currentTarget.value) })} />%</label>
            {#if canToggle(r.kind)}
              <label class="num ed" title={t("prefs.bridge.toggleTip")}><input type="checkbox" class="chk" data-testid="bridge-rule-toggle" checked={r.toggle === true}
                onchange={(e) => set(i, { toggle: e.currentTarget.checked || undefined })} />{t("prefs.bridge.toggle")}</label>
            {/if}
          {/if}
          {#if effect && store.devMode}
            <button type="button" data-testid="bridge-same-press" onclick={() => addToPress(i)}>{t("prefs.bridge.samePress")}</button>
          {/if}
          <button type="button" aria-label={t("prefs.bridge.removeRule")} onclick={() => remove(i)}>✕</button>
        </div>
      {/each}
      <div class="row"><button type="button" data-testid="bridge-add" onclick={add}>{t("prefs.bridge.addRule")}</button><button type="button" data-testid="bridge-export" disabled={!store.bridgeRules.length} onclick={exportRules}>{t("prefs.bridge.exportRules")}</button>
        <button type="button" data-testid="bridge-import" onclick={() => fileInput?.click()}>{t("prefs.bridge.importRules")}</button>
        <input bind:this={fileInput} type="file" accept=".json,application/json" hidden data-testid="bridge-file" onchange={readRules} /><span class="grow"></span>
        {#if store.bridgeSeen}<span class="num" data-testid="bridge-seen">{t("prefs.bridge.last", { channel: store.bridgeSeen.channel, cc: store.bridgeSeen.cc, value: store.bridgeSeen.value })}</span>{/if}</div>
    </div>
    {#if store.bridgeError || portError || fileError}<p class="note err" data-testid="bridge-error">{fileError || store.bridgeError || portError}</p>{/if}
    {#if bluetooth === "picker"}<p class="note" data-testid="bridge-bluetooth-note">{t("prefs.bridge.bluetoothPicker")}</p>{/if}
    {#if bluetooth === "list"}<p class="note" data-testid="bridge-bluetooth-note">{t("prefs.bridge.bluetoothList")}</p>{/if}
    {#if inSystemTool}<p class="note" data-testid="bridge-bluetooth-note">{t(bluetooth === "settings" ? "prefs.bridge.bluetoothSettings" : "prefs.bridge.bluetoothSystem")}</p>{/if}
    <p class="note" data-testid="bridge-note">{t("prefs.bridge.note")}</p>
    <p class="note" data-testid="bridge-toggle-note">{t("prefs.bridge.toggleNote")}</p>
    <p class="note" data-testid="bridge-action-note">{t("prefs.bridge.actionNote")}</p>
    <p class="note" data-testid="bridge-view-note">{t("prefs.bridge.viewNote")}</p>
    <p class="note" data-testid="bridge-model-note">{t("prefs.bridge.modelNote")}</p>
    {#if store.devMode}<p class="note" data-testid="bridge-effect-note">{t("prefs.bridge.effectNote")}</p>
      <p class="note" data-testid="bridge-same-press-note">{t("prefs.bridge.samePressNote")}</p>{/if}
  {/if}
</div>

<style>
  .wrap { display: contents; }
  h3 { margin: 0 0 6px 14px; font-size: 11px; font-weight: 600; color: var(--muted); }
  .card { background: var(--color-surface); border-radius: var(--radius-group); overflow: hidden; }
  .row { min-height: 44px; padding: 4px 14px; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; border-bottom: 1px solid var(--color-separator); }
  .row:last-child { border-bottom: 0; }
  .num { flex: none; color: var(--muted); font-size: 13px; }
  .ed { display: flex; align-items: center; gap: 6px; }
  .grow { flex: 1; }
  small { display: block; font-size: 11px; color: var(--muted); }
  .chk { width: auto; min-height: 0; }
  input { width: 56px; min-height: 30px; padding: 0 6px; border: 0; border-radius: var(--radius-control); background: var(--fill); color: inherit; font: inherit; }
  select.kind { flex: none; }
  select { flex: 1; min-width: 0; min-height: 36px; padding: 0 8px; border: 0; border-radius: var(--radius-control); background: var(--fill); color: inherit; font: inherit; }
  select.target { min-width: min(200px, 100%); } /* the row wraps before the parameter's name is squeezed away */
  button { min-height: 36px; padding: 0 14px; border: 0; border-radius: var(--radius-control); background: var(--fill); color: inherit; font: inherit; }
  button:disabled { opacity: 0.5; }
  .note { margin: 6px 14px 0; font-size: 11px; color: var(--color-text-tertiary); }
  .err { color: var(--color-danger, #d33); }
</style>
