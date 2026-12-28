<script lang="ts">
  import { onMount } from "svelte";
  import { store } from "../lib/store.svelte";
  import * as api from "../lib/api";
  import { hardwareBlock } from "../lib/policy";
  import { t } from "../lib/i18n.svelte";

  let password = $state("");
  let repeat = $state("");
  /** The pedal's lock state from the token line; null until read. "locked" means this app cannot change it. */
  let lockState = $state<api.LockState | null>(null);
  /** Whether the pedal holds a password. */
  let hasPwd = $state<boolean | null>(null);
  let confirming = $state(false);
  let busy = $state(false);
  let error = $state("");
  let result = $state("");
  /** This session has proved the password this connection (set by a successful unlock). */
  let authed = $state(false);
  let unlockPw = $state("");
  /** Setting or removing the password: not over Bluetooth. On a real pedal this card shows only with Development features on. */
  const blocked = $derived(hardwareBlock(store.source, "lockPassword"));
  /** Unlocking a locked pedal: allowed on hardware (a login, not a write). */
  const unlockBlocked = $derived(hardwareBlock(store.source, "unlock"));
  /** A password is set and this session has not authenticated, so nothing here can be changed yet. */
  const lockedOut = $derived(lockState === "locked" && !authed);
  /** Locked, and this app may prove the password on this connection. */
  const canUnlock = $derived(lockedOut && unlockBlocked === null);
  /** A password is set. "unlocked" does not mean there is none: this connection may have proved it. */
  const isSet = $derived(lockState === "locked" ? true : hasPwd);
  const ready = $derived(lockState !== null && (lockState !== "unknown" || hasPwd !== null));
  const off = $derived(busy || blocked !== null || !ready || lockedOut);
  const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

  onMount(() => {
    void Promise.all([api.pedalLockState(), api.hasLockPassword()])
      .then(([ls, hp]) => { lockState = ls; hasPwd = hp; })
      .catch((e) => (error = message(e)));
  });

  /** Prove the pedal's password so a locked pedal can be used. On success the card unlocks. */
  async function unlock() {
    error = "";
    result = "";
    busy = true;
    try {
      authed = await api.unlockPedal(unlockPw);
      if (authed) {
        [lockState, hasPwd] = await Promise.all([api.pedalLockState(), api.hasLockPassword()]);
        unlockPw = "";
        result = t("chrome.lock.unlockedOk");
      } else {
        error = t("chrome.lock.wrongPassword");
      }
    } catch (e) {
      error = message(e);
    } finally {
      busy = false;
    }
  }

  /** Send a new password, or remove it (null). What was typed is kept only if the pedal refuses it. */
  async function send(next: string | null) {
    error = "";
    result = "";
    if (!store.requireEditing("change the pedal password")) return;
    if (blocked) { store.notice = blocked; return; }
    if (next !== null && next !== repeat) { error = t("chrome.lock.mismatch"); return; }
    busy = true;
    try {
      hasPwd = await api.setLockPassword(next, store.devMode);
      authed = hasPwd; // the backend proved the new password, so this connection stays unlocked
      lockState = await api.pedalLockState();
      password = repeat = "";
      confirming = false;
      result = t(next === null ? "chrome.lock.removed" : "chrome.lock.saved");
    } catch (e) {
      error = message(e);
    } finally {
      busy = false;
    }
  }
</script>

<div data-testid="lock-card">
  <h3>{t("chrome.lock.title")}</h3>
  <form class="card" onsubmit={(e) => { e.preventDefault(); if (canUnlock) { if (unlockPw && !busy) void unlock(); } else if (!off && password && repeat) void send(password); }}>
    <div class="row"><span class="lbl">{t("chrome.lock.status")}</span><span class="val" data-testid="lock-status">{lockedOut ? t("chrome.lock.locked") : isSet === null ? "–" : t(isSet ? "chrome.lock.set" : "chrome.lock.notSet")}</span></div>
    {#if canUnlock}
      <label class="row"><span class="lbl">{t("chrome.lock.status")}</span>
        <input data-testid="lock-unlock-password" type="password" bind:value={unlockPw} disabled={busy} maxlength="63" autocomplete="current-password" autocapitalize="off" spellcheck="false" />
      </label>
      <div class="row btns">
        <button type="button" class="btn primary" data-testid="lock-unlock" disabled={busy || !unlockPw} onclick={() => void unlock()}>{t("chrome.lock.unlock")}</button>
      </div>
    {/if}
    <label class="row"><span class="lbl">{t("chrome.lock.new")}</span>
      <input data-testid="lock-password" type="password" bind:value={password} disabled={off} maxlength="63" autocomplete="new-password" autocapitalize="off" spellcheck="false" />
    </label>
    <label class="row"><span class="lbl">{t("chrome.lock.repeat")}</span>
      <input data-testid="lock-repeat" type="password" bind:value={repeat} disabled={off} maxlength="63" autocomplete="new-password" autocapitalize="off" spellcheck="false" />
    </label>
    <div class="row btns">
      {#if confirming}
        <span class="lbl ask">{t("chrome.lock.removeAsk")}</span>
        <button type="button" class="btn" data-testid="lock-remove-cancel" disabled={busy} onclick={() => (confirming = false)}>{t("chrome.lock.cancel")}</button>
        <button type="button" class="btn danger" data-testid="lock-remove-confirm" disabled={off} onclick={() => void send(null)}>{t("chrome.lock.remove")}</button>
      {:else}
        {#if isSet}<button type="button" class="btn danger" data-testid="lock-remove" disabled={off} onclick={() => { result = error = ""; confirming = true; }}>{t("chrome.lock.remove")}</button>{/if}
        <button type="submit" class="btn primary" data-testid="lock-save" disabled={off || !password || !repeat}>{t(isSet ? "chrome.lock.change" : "chrome.lock.save")}</button>
      {/if}
    </div>
  </form>
  {#if result}<p class="note ok" role="status" data-testid="lock-result">{result}</p>{/if}
  {#if error}<p class="note err" role="alert" data-testid="lock-error">{error}</p>{/if}
  <p class="note" data-testid="lock-note">{canUnlock ? t("chrome.lock.unlockPrompt") : lockedOut ? t("chrome.lock.lockedNote") : (blocked ?? t("chrome.lock.note"))}</p>
</div>

<style>
  h3 { margin: 0 0 6px 14px; font-size: 11px; font-weight: 600; color: var(--muted); }
  .card { background: var(--color-surface); border-radius: var(--radius-group); overflow: hidden; }
  .row { min-height: 52px; padding: 0 14px; display: flex; align-items: center; gap: 12px; border-bottom: 1px solid var(--color-separator); }
  .row:last-child { border-bottom: 0; }
  .lbl { flex: 1; } .val { color: var(--muted); }
  .row input { width: 55%; height: var(--size-touch); padding: 0 12px; border-radius: var(--radius-control); border: 1px solid var(--color-track); background: var(--fill); color: var(--color-text); font: inherit; }
  .btns { flex-wrap: wrap; justify-content: flex-end; gap: 8px 12px; padding: 4px 14px; }
  .ask { flex: 1 1 220px; }
  .btn { min-height: var(--size-touch); padding: 0 16px; border-radius: var(--radius-control); background: var(--fill); color: var(--color-text); font-weight: 600; }
  .primary { background: var(--color-accent); color: var(--color-white); }
  .danger { color: var(--color-danger); }
  .btn:disabled, .row input:disabled { opacity: 0.45; cursor: not-allowed; }
  .note { margin: 6px 14px 0; font-size: 11px; color: var(--color-text-tertiary); }
  .ok { color: var(--color-text); font-size: 12px; }
  .err { color: var(--color-danger); font-size: 12px; }
</style>
