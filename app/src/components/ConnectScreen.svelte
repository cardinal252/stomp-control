<script lang="ts">
  import PedalSwitcher from "./PedalSwitcher.svelte";
  import { onMount } from "svelte";
  import { pedals, store } from "../lib/store.svelte";
  import { t, fmtNumber } from "../lib/i18n.svelte";
  import { updates } from "../lib/updates.svelte";
  import Diagnostics from "./Diagnostics.svelte";
  import UnitReport from "./UnitReport.svelte";
  import { fastest, signalLevel } from "../lib/transports";
  import { nicknameFor } from "../lib/prefs";
  import { availableSources, bluetoothDefault, bluetoothPrepare, bluetoothProblem, inTauri, scan, wifiLastAddress, type Discovered } from "../lib/api";
  import { loadLastUnitHasWifi } from "../lib/prefs";
  const desktop = inTauri();
  let address = $state("");
  const busy = $derived(store.status === "connecting");
  const via = (k: string) => busy && store.connectingSource === k;
  const connectingText = (src: string | null) => t(src === "ble" ? "connect.overBle" : src === "wifi" ? "connect.overWifi" : src === "sim" ? "connect.toDemo" : "connect.overUsb");
  // After a few seconds say what to check, so a slow Bluetooth connection doesn't look like a hang.
  let slow = $state(false);
  // A clock for "no reply for a while", only ticking while connecting.
  let now = $state(Date.now());
  $effect(() => {
    if (!busy) return;
    now = Date.now();
    const t = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(t);
  });
  const quiet = $derived(busy && store.connectStage !== "" && now - store.connectHeard > 5000);
  const received = $derived(store.connectBytes >= 2048 ? t("connect.kbReceived", { kb: fmtNumber(Math.round(store.connectBytes / 1024)) }) : "");
  $effect(() => {
    slow = false;
    if (!busy) return;
    const t = setTimeout(() => (slow = true), 6000);
    return () => clearTimeout(t);
  });

  // Look for pedals when the app opens and on request; connecting pauses the search.
  let found = $state<Discovered[]>([]);
  let scanning = $state(false);
  let scanned = $state(false);
  let withBluetooth = $state(false);
  // Why Bluetooth was left out of the last look although it was asked for (Android: refused, switched off...).
  let btProblem = $state("");
  async function rescan(bluetooth = withBluetooth, force = false) {
    if (scanning || (busy && !force)) return;
    scanning = true;
    btProblem = bluetooth ? bluetoothProblem(await bluetoothPrepare().catch(() => "failed" as const)) : "";
    bluetooth &&= !btProblem;
    withBluetooth = bluetooth;
    try { found = await scan(bluetooth, loadLastUnitHasWifi()); } catch { found = []; }
    scanned = true;
    scanning = false;
  }
  let sources = $state<string[]>(["usb", "ble", "wifi", "sim"]);
  onMount(() => {
    void availableSources().then((s) => (sources = s));
    // The last Wi-Fi address that connected, unless the user has already started typing one.
    void wifiLastAddress().then((a) => { if (!address && a) address = a; });
    if (busy) return;
    scanning = true; // show "Looking…" at once, while the build says whether to include Bluetooth
    let gone = false;
    void bluetoothDefault().then((b) => { scanning = false; if (!gone) return rescan(b === true, true); });
    return () => { gone = true; };
  });

  /** How a found pedal is reached, in words: "USB cable", "Bluetooth", "Wi-Fi 192.168.1.20:5555". */
  const how = (d: Discovered) => d.source === "usb" ? t("connect.viaUsbCable") : d.source === "wifi" ? t("connect.viaWifi", { address: d.address ?? "" }).trim() : t("connect.viaBluetooth");
  const signal = (d: Discovered) => (typeof d.signal === "number" ? t("connect.signal", { level: t(`connect.signal.${signalLevel(d.signal)}`), dbm: d.signal }) : "");
  const key = (d: Discovered) => `${d.source}:${d.address ?? d.name}`;
  // A nickname given on this device, found by the unit's key (a hash of its id) when the scan learned it.
  const nick = (d: Discovered) => nicknameFor(d.key);
  const quickest = $derived(fastest(found));
  const connecting = (d: Discovered) => via(d.source);
</script>

{#snippet spin()}<span class="spin" aria-hidden="true"></span>{/snippet}

<div class="wrap">
  {#if pedals.list.length > 1}<div class="pedal-bar"><PedalSwitcher /></div>{/if}
  <div class="card">
    <h1>{t("connect.title")}</h1>
    {#if pedals.backTo}
      <!-- An obvious way back after "Add another pedal" (the pedal menu in the corner is easy to miss, on an iPad
           it sits beside the status bar). A slot that never had a pedal is dropped on the way. -->
      <button class="pill-btn back" data-testid="connect-back" disabled={busy} onclick={() => pedals.back()}>
        <svg width="10" height="14" viewBox="0 0 12 18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 2L2 9l7 7" /></svg>
        {t("chrome.pedals.back", { pedal: pedals.label(pedals.backTo) })}
      </button>
    {/if}
    {#if store.error}<p class="err" role="alert">{store.error}</p>{/if}

    {#if desktop && updates.available && !updates.dismissed}
      <div class="update" data-testid="update-banner" role="status">
        <span class="nm"><strong data-testid="update-banner-text">{updates.ready ? t("prefs.about.ready", { version: updates.available.version }) : t("prefs.about.newVersion", { version: updates.available.version })}</strong>
          {#if updates.status}<span class="err-text small" data-testid="update-banner-error">{updates.status}</span>{/if}</span>
        <span class="acts">
          {#if updates.ready}
            <button class="primary" data-testid="banner-install" disabled={updates.installing} onclick={() => updates.install()}>{updates.installing ? t("prefs.about.installing") : t("prefs.about.installRestart")}</button>
          {:else}
            <button class="primary" data-testid="banner-download" disabled={updates.downloading} aria-busy={updates.downloading} onclick={() => updates.download()}>{updates.downloading ? t("prefs.about.downloading") : t("prefs.about.download")}</button>
          {/if}
          <button data-testid="banner-later" disabled={updates.installing || updates.downloading} onclick={() => (updates.dismissed = true)}>{t("prefs.about.later")}</button>
        </span>
      </div>
    {/if}

    {#if desktop}
      <div class="head">
        <h2>{scanning ? t("connect.looking") : found.length ? t("connect.found") : t("connect.none")}</h2>
        <button class="pill-btn" data-testid="rescan" disabled={scanning || busy} onclick={() => rescan()}>{#if scanning}{@render spin()}{/if}{t("connect.rescan")}</button>
      </div>
      {#if found.length}
        <ul class="list" data-testid="found-list">
          {#each found as d (key(d))}
            <li>
              <span class="nm"><strong data-testid="found-name">{nick(d) || d.name}</strong><span class="dim small">{#if nick(d)}{d.name} · {/if}{how(d)}{#if signal(d)} · <span data-testid="found-signal">{signal(d)}</span>{/if}{#if found.length > 1 && d === quickest} · {t("connect.fastest")}{/if}</span></span>
              <button class:primary={found.length < 2 || d === quickest} data-testid="connect-found" data-source={d.source} disabled={busy} aria-busy={connecting(d)} onclick={() => store.connect(d.source, d.address ?? undefined)}>
                {#if connecting(d)}{@render spin()}{t("connect.connecting")}{:else}{t("connect.connect")}{/if}
              </button>
            </li>
          {/each}
        </ul>
      {:else if scanned && !scanning}
        <p class="dim" data-testid="found-empty">{withBluetooth ? t("connect.emptyBt") : t("connect.emptyNoBt")}</p>
      {/if}
      {#if btProblem}<p class="err" role="alert" data-testid="bt-problem">{btProblem}</p>{/if}
      {#if !withBluetooth}
        <button class="pill-btn wide" data-testid="scan-bluetooth" disabled={scanning || busy} onclick={() => rescan(true)}>{t("connect.alsoBluetooth")}</button>
      {/if}
    {:else}
      <p class="dim">{t("connect.browserOnly")}</p>
    {/if}

    <p class="dim small status" role="status" data-testid="connect-status">
      {#if busy && store.connectStage}
        <span data-testid="connect-stage">{t("connect.stage", { stage: store.connectStage })}{#if received} <span class="rx">{received}</span>{/if}</span>
        {#if store.connectLinking && store.connectBytes === 0}<span data-testid="connect-linking">{t("connect.linking")}</span>
        {:else if quiet && store.connectBytes > 0}<span data-testid="connect-quiet">{t("connect.quiet")}</span>
        {:else if slow && store.connectBytes === 0 && !store.connectFound}{t("connect.stillLooking")}{/if}
      {:else if busy}{connectingText(store.connectingSource)} {slow ? t("connect.stillLooking") : t("connect.fewSeconds")}{/if}
    </p>

    <details class="more" open={!desktop}>
      <summary>{t("connect.other")}</summary>
      <div class="row">
        {#if sources.includes("usb")}<button class="primary" data-testid="connect-usb" disabled={!desktop || busy} aria-busy={via("usb")} onclick={() => store.connect("usb")}>
          {#if via("usb") && !found.some((d) => d.source === "usb")}{@render spin()}{t("connect.connecting")}{:else}{t("connect.usb")}{/if}
        </button>{/if}
        {#if sources.includes("ble")}<button data-testid="connect-ble" disabled={!desktop || busy} aria-busy={via("ble")} onclick={() => store.connect("ble")}>
          {#if via("ble") && !found.some((d) => d.source === "ble")}{@render spin()}{t("connect.connecting")}{:else}{t("connect.ble")}{/if}
        </button>{/if}
        <button data-testid="connect-wifi" disabled={!desktop || busy} aria-busy={via("wifi")} onclick={() => store.connect("wifi", address)}>
          {#if via("wifi") && !found.some((d) => d.source === "wifi")}{@render spin()}{t("connect.connecting")}{:else}{t("connect.wifi")}{/if}
        </button>
        <button data-testid="connect-demo" disabled={busy} aria-busy={via("sim")} onclick={() => store.connect("sim")}>
          {#if via("sim")}{@render spin()}{t("connect.connecting")}{:else}{t("connect.demo")}{/if}
        </button>
      </div>
      <label class="addr">
        <span class="dim small">{t("connect.wifiAddress")}</span>
        <input data-testid="wifi-address" type="text" inputmode="url" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="192.168.1.20:5555" bind:value={address} disabled={!desktop || busy} />
      </label>
    </details>
    <details class="more">
      <summary>{t("connect.trouble")}</summary>
      <Diagnostics />
      {#if desktop}<UnitReport offline sources={sources} {address} />{/if}
    </details>
    <p class="dim small">{t("connect.quitVoidx")}</p>
  </div>
</div>

<style>
  .back { align-self: flex-start; display: inline-flex; align-items: center; gap: 6px; }
  .pedal-bar { position: absolute; top: max(12px, env(safe-area-inset-top)); right: 16px; }
  .wrap { height: 100%; display: grid; place-items: safe center center; overflow-y: auto; padding: max(24px, env(safe-area-inset-top)) max(24px, var(--safe-right)) max(24px, env(safe-area-inset-bottom)) max(24px, var(--safe-left)); position: relative; }
  .card { width: min(480px, 100%); background: var(--color-surface); border-radius: var(--radius-group); padding: 28px; }
  h1 { margin: 0 0 12px; font-size: 22px; }
  h2 { margin: 0; font-size: 15px; font-weight: 600; }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 8px 0; min-height: 36px; }
  .list { list-style: none; margin: 0 0 8px; padding: 0; display: grid; gap: 8px; }
  .list li { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 12px; border-radius: var(--radius-control); background: var(--fill); }
  .update { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 10px 12px; margin: 0 0 12px; border-radius: var(--radius-control); background: var(--fill); }
  .acts { display: flex; gap: 8px; }
  .err-text { color: var(--color-danger); }
  .nm { display: flex; flex-direction: column; min-width: 0; }
  .row { display: flex; gap: 10px; margin: 12px 0; flex-wrap: wrap; }
  .more { margin: 12px 0 4px; }
  .more summary { cursor: pointer; font-size: 13px; color: var(--muted); min-height: 32px; display: flex; align-items: center; }
  button { min-height: var(--size-touch); padding: 0 18px; border-radius: var(--radius-control); background: var(--fill); }
  button.pill-btn { min-height: 32px; padding: 0 14px; }
  button.wide { margin-top: 4px; }
  button.primary { background: var(--color-accent); color: var(--color-white); font-weight: 600; }
  .list button.primary { min-width: 120px; }
  button:disabled { opacity: 0.45; cursor: not-allowed; }
  .err { color: var(--color-danger); background: var(--fill); padding: 10px 12px; border-radius: var(--radius-control); }
  .addr { display: grid; gap: 4px; margin: 4px 0 8px; }
  input { min-height: var(--size-touch); padding: 0 12px; border-radius: var(--radius-control); background: var(--fill); color: inherit; border: 1px solid transparent; }
  input:focus-visible { outline: 2px solid var(--color-accent); }
  .small { font-size: 12px; margin: 6px 0 0; }
  .status { min-height: 1.4em; }
  .rx { font-variant-numeric: tabular-nums; }
  button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; }
  .spin { width: 14px; height: 14px; border-radius: 50%; border: 2px solid currentColor; border-right-color: transparent; animation: spin 0.8s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .spin { animation-duration: 2.4s; } }
</style>
