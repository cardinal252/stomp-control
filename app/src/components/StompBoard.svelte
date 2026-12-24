<script lang="ts">
  // Live's Stomp view: every block in the chain as a small picture of its faceplate, all on one screen, lit when it is
  // on and dimmed when it is bypassed. A picture only (its knobs cannot be turned). A tap
  // switches the block, through the same single write that Live's chain pills use; holding it (or a right-click)
  // opens a menu to hide it in this preset. Choose shows every block and a tap
  // then picks whether it is on the board in this preset; nothing is switched meanwhile.
  import { store } from "../lib/store.svelte";
  import { chainSlots, currentPreset, isBlockOn } from "../lib/model";
  import { blockCategory, blockName, effectiveBlock } from "../lib/blocks";
  import { faceFor } from "../lib/faceplates";
  import BlockFace from "./BlockFace.svelte";
  import { LongPress } from "../lib/longpress";
  import { tick } from "svelte";
  import { t } from "../lib/i18n.svelte";

  const blocks = $derived.by(() => {
    void store.rev;
    const tree = store.tree;
    if (!tree) return [];
    return chainSlots(tree).flatMap((s) => {
      if (!s.path) return [];
      const shown = effectiveBlock(tree, s.path), name = blockName(tree, s.path);
      const face = faceFor(tree, shown, name);
      const dual = !!face?.dual && isBlockOn(tree, face.dual.power) === true;
      return [{ path: s.path, shown, name, face, dual, cat: blockCategory(s.path), on: isBlockOn(tree, shown) === true }];
    });
  });

  let choosing = $state(false);
  const preset = $derived.by(() => { void store.rev; return store.tree ? currentPreset(store.tree) : ""; });
  const hidden = $derived.by(() => { void store.rev; return store.stompHiddenIn(preset); });
  const isShown = (path: string) => !hidden.includes(path);
  const visible = $derived(choosing ? blocks : blocks.filter((b) => isShown(b.path)));

  // The menu belongs to the preset it was opened in: switching preset (a footswitch, MIDI) puts it away.
  let menu = $state<{ x: number; y: number; path: string; name: string; preset: string } | null>(null);
  const shownMenu = $derived(menu && menu.preset === preset ? menu : null);
  let pop: HTMLDivElement | undefined = $state();
  let openedAt = 0;
  /** A hold ends in a click on some systems: that one must not switch the block. */
  let held = false;
  let down: { x: number; y: number; path: string; name: string } | null = null;
  const press = new LongPress(() => { if (down) { held = true; openMenu(down); } });
  function openMenu(at: { x: number; y: number; path: string; name: string }) {
    openedAt = Date.now();
    menu = { ...at, x: Math.max(8, Math.min(at.x, window.innerWidth - 230)), y: Math.max(8, Math.min(at.y, window.innerHeight - 130)), preset };
    void tick().then(() => pop?.querySelector("button")?.focus({ preventScroll: true }));
  }
  const closeMenu = () => (menu = null);
  function pressStart(e: PointerEvent, b: { path: string; name: string }) {
    held = false;
    down = { x: e.clientX, y: e.clientY, path: b.path, name: b.name };
    press.start(e);
  }
  function context(e: MouseEvent, b: { path: string; name: string }) {
    if (press.menu(e)) return;
    e.preventDefault();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); // the keyboard's menu key has no position
    openMenu({ x: e.clientX || r.left + 20, y: e.clientY || r.top + 20, path: b.path, name: b.name });
  }
  function tap(path: string) {
    if (held) { held = false; return; }
    store.toggleLiveBlock(path);
  }
  // Captured first, so Esc closes the menu and not Live.
  function key(e: KeyboardEvent) {
    if (!shownMenu || e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    closeMenu();
  }

  /** Scale a picture to fit its box: the drawings differ in size, from a one-knob pedal to an amp stack. */
  function fit(box: HTMLElement) {
    const art = box.firstElementChild as HTMLElement;
    const measure = () => {
      if (!art.offsetWidth || !art.offsetHeight) return;
      art.style.setProperty("--k", String(Math.min(1, box.clientWidth / art.offsetWidth, box.clientHeight / art.offsetHeight)));
    };
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    ro?.observe(box);
    ro?.observe(art);
    measure();
    return { destroy: () => ro?.disconnect() };
  }
</script>

{#snippet card(b: (typeof blocks)[number])}
  <span class="art" use:fit><span class="pic" inert aria-hidden="true"><BlockFace face={b.face} power={b.shown} name={b.name} cat={b.cat} on={b.on} /></span></span>
  <span class="cap"><i class="led"></i><b>{b.name}</b></span>
  <span class="state">{#if choosing}{isShown(b.path) ? t("editor.live.stompShown") : t("editor.live.stompHidden")}{:else}{b.on ? t("editor.faces.on") : t("editor.faces.bypassed")}{#if b.dual}&nbsp;· Dual Amp{/if}{/if}</span>
{/snippet}

<div class="tools">
  {#if choosing}<span class="hint">{t("editor.live.chooseHint")}</span>{/if}
  <button type="button" class="pill-btn" aria-pressed={choosing} title={t("editor.live.chooseTip")} data-testid="stomp-choose" onclick={() => (choosing = !choosing)}>{choosing ? t("editor.live.done") : t("editor.live.choose")}</button>
</div>
<section class="board" aria-label={t("editor.live.chain")} data-testid="stomp-board">
  {#each visible as b (b.path)}
    {#if choosing}
      {@const shown = isShown(b.path)}
      <button type="button" class="stomp pick" class:on={shown} style="--cat: var(--cat-{b.cat})" aria-pressed={shown} aria-label={b.name} data-testid="stomp" data-path={b.path} onclick={() => store.setStompShown(b.path, !shown)}>{@render card(b)}</button>
    {:else}
      <button type="button" class="stomp" class:on={b.on} style="--cat: var(--cat-{b.cat})" aria-pressed={b.on} aria-label={b.name} title={t("editor.live.tapBlock")} data-testid="stomp" data-path={b.path} onpointerdown={(e) => pressStart(e, b)} oncontextmenu={(e) => context(e, b)} onclick={() => tap(b.path)}>{@render card(b)}</button>
    {/if}
  {:else}
    {#if blocks.length}<p class="none" data-testid="stomp-none">{t("editor.live.stompNone")}</p>{/if}
  {/each}
</section>

<svelte:window onkeydowncapture={key} onresize={closeMenu} />
{#if shownMenu}
  <div class="scrim" role="presentation" onclick={() => { if (Date.now() - openedAt > 400) closeMenu(); }} oncontextmenu={(e) => { e.preventDefault(); closeMenu(); }}></div>
  <div class="menu" role="menu" aria-label={t("editor.live.stompMenu", { name: shownMenu.name })} data-testid="stomp-menu" bind:this={pop} style="left: {shownMenu.x}px; top: {shownMenu.y}px">
    <button type="button" role="menuitem" data-testid="stomp-hide" onclick={() => { const m = shownMenu; closeMenu(); if (m) store.setStompShown(m.path, false); }}>{t("editor.live.stompHide")}</button>
    <button type="button" role="menuitem" data-testid="stomp-menu-choose" onclick={() => { closeMenu(); choosing = true; }}>{t("editor.live.choose")}</button>
  </div>
{/if}

<style>
  .tools { display: flex; align-items: center; justify-content: flex-end; gap: 12px; }
  .hint, .none { color: var(--muted); font-size: 14px; }
  .none { grid-column: 1 / -1; place-self: center; margin: 0; text-align: center; }
  .pick:not(.on) { border-style: dashed; }
  .board { flex: 1 0 auto; display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); grid-auto-rows: minmax(180px, 1fr); gap: 12px; }
  .stomp { min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 10px; box-sizing: border-box; border-radius: 14px; border: 2px solid var(--color-separator); background: transparent; color: var(--muted); font: inherit; text-align: center; }
  .stomp.on { border-color: var(--cat); background: color-mix(in srgb, var(--cat) 14%, var(--color-surface)); color: var(--color-text); }
  .art { position: relative; flex: 1; width: 100%; min-height: 0; overflow: hidden; }
  .pic { position: absolute; left: 50%; top: 50%; width: max-content; text-align: initial; pointer-events: none; transform: translate(-50%, -50%) scale(var(--k, 0.4)); }
  .stomp:not(.on) .pic { filter: grayscale(1); opacity: 0.35; }
  .cap { display: flex; align-items: center; gap: 7px; max-width: 100%; font-size: 15px; }
  .cap b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .led { flex: none; width: 10px; height: 10px; border-radius: 50%; background: var(--color-track); }
  .on .led { background: var(--color-success); box-shadow: 0 0 8px var(--color-success); }
  .state { font-size: 12px; color: var(--muted); }
  button.stomp { cursor: pointer; -webkit-touch-callout: none; user-select: none; -webkit-user-select: none; }
  .scrim { position: fixed; inset: 0; z-index: 40; }
  .menu { position: fixed; z-index: 41; min-width: 210px; padding: 6px; border-radius: 12px; background: var(--color-separator); border: 1px solid var(--color-track); box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45); display: flex; flex-direction: column; }
  .menu button { text-align: left; min-height: var(--size-touch); padding: 0 12px; border: 0; border-radius: 8px; background: transparent; color: var(--color-text); font: inherit; font-size: 15px; }
  .menu button:hover { background: var(--fill); }
  button.stomp:focus-visible { outline: 3px solid color-mix(in srgb, var(--color-accent) 50%, transparent); outline-offset: 2px; }
  @media (max-width: 599px) {
    .board { grid-template-columns: repeat(3, minmax(0, 1fr)); grid-auto-rows: minmax(130px, auto); gap: 8px; }
    .stomp { padding: 6px; }
    .cap { font-size: 12px; gap: 5px; }
    .led { width: 8px; height: 8px; }
    .state { font-size: 11px; }
  }
</style>
