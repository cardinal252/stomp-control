import * as api from "./api";
import * as t3k from "./tone3000";
import type { LibraryItem } from "./tone3000";
import type { Looked, Transport } from "./transports";
import type { TunerSample } from "./tuner";
import { GLOBAL_EQ } from "./globalEq";
import type { ValueChange } from "./model";
import { Tree, footswitchCount, hasFixedChain, currentPreset, presetList as presetListOf, presetSlots, hiddenByModelType, isBlockOn, isEditable, isModelPicker, validateWrite } from "./model";
import { displayChain, lockedNotice, inParallel, leftParallel, parallelLane, ROUTER, chainToValue, inserted, insertedAt, moved, parseChain, removed, seriesGroup, swapped, withLink } from "./chain";
import { availability, effectiveBlock, freeInstance, type PickerEntry } from "./blocks";
import { applyAppearance, checkedAccent, loadAccent, loadControlStyle, loadDevMode, saveDevMode, loadChainView, saveChainView, type ChainView, FACES_ZOOM, FACES_ZOOM_START, type BridgeRule, loadSidebar, loadLiveStomp, loadStompHidden, saveLiveStomp, saveStompHidden, type StompHidden, loadTheme, saveAccent, saveLastUnitHasWifi, saveControlStyle, saveSidebar, saveTheme, type ControlStyle, type Theme, type TunerStyle, nicknameFor, saveNickname, DEFAULT_UNIT } from "./prefs";
import { PRESET_COLOR, hardwareBlock, WIFI_SETTINGS } from "./policy";
import { t, tn, type MessageKey } from "./i18n.svelte";
import { bandResetChanges, type BandReset } from "./eqBand";
import { UndoCompare } from "./undo.svelte";
import { pathLabel, type Snapshot } from "./snapshot";
import { loadSetlistsFor, setlistsKey } from "./library";
import type { LibraryEntry, RigPreset, Setlist, SetlistItem } from "./library";
import type { IncomingPdf } from "./transfer";
import { SnapshotLibrary } from "./library.svelte";
import { LevelMatch } from "./levelmatch.svelte";
import { Templates } from "./templates.svelte";
import type { BlockTemplate, TemplateEntry } from "./blockTemplate";
import { Setlists } from "./setlists.svelte";
import { MidiBridge } from "./bridge.svelte";
import { PEDAL_CAPABILITIES, pedalEdit, pedalModel } from "./device/pedal";
import type { ChainEdit } from "./device/edit";
import type { Capabilities, DeviceModel } from "./device/types";
import { KNOB_CONTROLLERS } from "./live";
import { USED_HOLDERS } from "./presetUse";
import { TunerLive, type View } from "./tunerlive.svelte";
import { MODEL_AMP, MODEL_SLOTS, parseEffectAction, parseViewAction, pickedModel } from "./midiactions";
import { midiTargetGroup } from "./midimap";
export { hardwareWritable } from "./policy";
const POLL_MS = 1500;
/** How often to look for other transports while connected (each look listens on the network for a few seconds). */
export const TRANSPORT_LOOK_MS = 45_000;
/** How long a notice stays on screen. */
export const NOTICE_MS = 3000;
/** At most this many notices show at once; the oldest goes first. */
export const MAX_NOTICES = 4;
export { LIVE_POLL_MS } from "./tunerlive.svelte";
/** Minimum gap between writes to one node while dragging (~25/s). */
export const WRITE_INTERVAL_MS = 40;

interface Pending {
  /** Latest wanted value (optimistic, already shown). */
  latest: unknown;
  /** Last value the device confirmed; restored on error. */
  confirmed: unknown;
  /** The value before the first edit of this burst (what undo goes back to). */
  origin: unknown;
  inflight: boolean;
  /** A Live block tap: sent with the command the backend accepts while editing is locked. */
  live?: boolean;
  /** From the MIDI bridge (an effect template): the preset is not marked edited and nothing is recorded for undo. */
  quiet?: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

/** Device-wide settings and the global Master volume/tempo/EQ are not part of the preset being edited. */
export const affectsPreset = (path: string) =>
  !path.startsWith("root\\settings\\") && path !== "root\\app\\output\\vol" && path !== "root\\app\\output\\tempo_bpm"
  && !path.startsWith(GLOBAL_EQ + "\\");

/**
 * The tuner's power and reference pitch are performance controls, like switching presets: they work
 * while the editing lock is on. Nothing else gets this exemption.
 */
export const LOCK_EXEMPT = new Set(["root\\settings\\tuner\\on_off", "root\\settings\\tuner\\tuner\\ref"]);

export type DiscardVerb = "switch" | "disconnect" | "reorder" | "create" | "quit";
export interface DiscardPrompt {
  preset: string;
  verb: DiscardVerb;
  /** The preset being switched to, for the "switch" message. */
  target?: string;
  /** Asked from Live mode: a plain "edits will be lost" warning with Discard / Cancel (never Save). */
  live?: boolean;
  /** Whether the Save option is offered (see `canSave`). */
  canSave: boolean;
}

/** The English phrase a caller gives `requireEditing` ("save presets") mapped to its translated phrase. */
const EDIT_PHRASE: Record<string, MessageKey> = {
  "run device actions": "editor.need.deviceActions", "change models": "editor.need.models", "rearrange effects": "editor.need.rearrange",
  "remove effects": "editor.need.remove", "change the routing": "editor.need.routing", "replace effects": "editor.need.replace",
  "add effects": "editor.need.add", "turn effects on or off": "editor.need.onOff", "tap the tempo": "editor.need.tap",
  "save presets": "editor.need.savePresets", "create presets": "editor.need.createPresets", "delete presets": "editor.need.deletePresets",
  "rename presets": "editor.need.renamePresets", "change the preset colour": "editor.need.presetColour",
  "assign knobs": "editor.need.knobs", "assign controllers": "editor.need.controllers", "reorder presets": "editor.need.reorderPresets",
  "send MIDI": "editor.need.midi", "reset the band's gain": "editor.need.bandGain", "reset the band": "editor.need.band",
  undo: "editor.need.undo", redo: "editor.need.redo", save: "editor.need.save", compare: "editor.need.compare",
  "switch this block": "editor.need.switchBlock", "recall effect templates": "editor.need.recallTemplates",
  "flatten the Global EQ": "editor.need.flattenGeq", "flatten the EQ": "editor.need.flattenEq",
  "change the Wi-Fi network": "editor.need.wifi", "change the pedal password": "editor.need.pedalPassword", "apply a preset": "editor.need.applyPreset",
};
/** What a user is turning editing on for, in the current language: a known phrase, or "change X" / "reset X" for a control. */
function editingPhrase(what: string): string {
  const key = EDIT_PHRASE[what];
  if (key) return t(key);
  const m = /^(change|reset) (.+)$/.exec(what);
  return m ? t(m[1] === "change" ? "editor.need.change" : "editor.need.reset", { name: m[2] }) : what;
}


/** The api module with every call it starts going to `unit` (see `inUnit` in api.ts). Looked up at call time, so a
 *  test that replaces an api function still sees its calls. */
function unitApi(unit: string): typeof api {
  return new Proxy(api, {
    get(target, prop) {
      const v = (target as Record<string | symbol, unknown>)[prop];
      return typeof v === "function" ? (...args: unknown[]) => api.inUnit(unit, () => (v as (...a: unknown[]) => unknown)(...args)) : v;
    },
  });
}

/** Everything about one pedal (unit `a`, `b`, ...): its connection, tree, presets, edits and undo history. The pedal on
 *  screen is `store`; the others keep their connection and take MIDI bridge changes in the background (`pedals`). */
export class AppStore {
  /** The backend slot this pedal uses. */
  readonly unit: string;
  readonly #api: typeof api;
  constructor(unit: string = DEFAULT_UNIT) {
    this.unit = unit;
    this.#api = unit === DEFAULT_UNIT ? api : unitApi(unit);
  }
  /** Read the appearance and other app-wide preferences again (another pedal's screen may have changed them). */
  reloadPrefs() {
    this.theme = loadTheme();
    this.accent = loadAccent();
    this.controlStyle = loadControlStyle();
    this.devMode = loadDevMode();
    this.chainView = loadChainView();
    applyAppearance(this.theme, this.accent);
  }
  status = $state<"idle" | "connecting" | "connected">("idle");
  error = $state("");
  source = $state<api.Source | null>(null);
  name = $state("");
  version = $state("");
  /** The connected unit's key (a hash of its id), and the nickname this device keeps for it. */
  unitKey = $state<string | null>(null);
  /** This slot has had a pedal connected at least once (an empty slot from "Add another pedal" has not). */
  wasConnected = false;
  nickname = $state("");
  tree = $state.raw<Tree | null>(null);
  /** Bumped whenever values change so derived views re-read the (mutable) tree. */
  rev = $state(0);
  /**
   * What the connected device can do (chain shape, limits, assets, presets). New UI reads limits from here
   * instead of constants; only the pedal adapter exists so far (docs/engine-plan.md).
   */
  get capabilities(): Capabilities | null { return this.tree ? PEDAL_CAPABILITIES : null; }
  /** The neutral device model, built from the current tree on each call (not cached: the tree mutates in place). */
  deviceModel(): DeviceModel | null {
    const src = this.source;
    return this.tree && src ? pedalModel(this.tree, src, this.name, this.version) : null;
  }
  selected = $state<string | null>(null);
  /** The padlock: unlocked (true) at the start of every connection, never persisted; lock it for live use. */
  editing = $state(false);
  /** Sliders or dials; remembered across sessions. */
  controlStyle = $state<ControlStyle>(loadControlStyle());
  /** Appearance: remembered on this computer, applied to the page straight away. */
  theme = $state<Theme>(loadTheme());
  accent = $state<string>(loadAccent());
  /** Development features (e.g. editing MIDI assignments); off by default and remembered. */
  devMode = $state<boolean>(loadDevMode());
  setDevMode(on: boolean) { this.devMode = on; saveDevMode(on); }
  /** How the chain is shown: tile grid (default) or scrolling faceplates; remembered. */
  chainView = $state<ChainView>(loadChainView());
  setChainView(v: ChainView) { this.chainView = v; saveChainView(v); }
  get facesView(): boolean { return this.chainView === "faces"; }
  /** Faces view zoom, an index into `FACES_ZOOM` (the plates start at 75 %). */
  facesZoom = $state<number>(FACES_ZOOM_START);
  zoomFaces(by: number) { this.facesZoom = Math.max(0, Math.min(FACES_ZOOM.length - 1, this.facesZoom + by)); }
  /** A request to move the Faces strip `by` blocks (from MIDI); `seq` tells a new request from the last one. */
  facesStep = $state({ seq: 0, by: 0 });
  stepFaces(by: number) { this.facesStep = { seq: this.facesStep.seq + 1, by }; }

  /** MIDI bridge (desktop app); see bridge.svelte.ts. The members below forward to it. */
  /** One bridge for every pedal: each rule names its pedal, and a change or a setlist step goes to that pedal's store. */
  static readonly #sharedBridge = new MidiBridge({
    connected: () => pedals.list.some((p) => !!p.tree),
    applyChanges: (c, unit) => { const p = pedals.get(unit); if (p) p.#applyChanges(c); },
    setNotice: (t) => { store.notice = t; },
    // A screen action is for the pedal on screen, whichever pedal the rule names; the others for the rule's pedal.
    runAction: (a, v, unit) => (parseViewAction(a) ? store.runViewAction(a) : a === MODEL_AMP ? pedals.get(unit)?.runModelAction(v) ?? Promise.resolve() : parseEffectAction(a) ? pedals.get(unit)?.runEffectAction(a) ?? Promise.resolve() : pedals.get(unit)?.runSetlistAction(a, v) ?? Promise.resolve()),
  });
  readonly #bridge = AppStore.#sharedBridge;
  get bridgeOff() { return this.#bridge.off; }
  set bridgeOff(v) { this.#bridge.off = v; }
  get bridgeRules() { return this.#bridge.rules; }
  set bridgeRules(v) { this.#bridge.rules = v; }
  get bridgeOn() { return this.#bridge.on; }
  set bridgeOn(v) { this.#bridge.on = v; }
  get bridgeError() { return this.#bridge.error; }
  set bridgeError(v) { this.#bridge.error = v; }
  /** The MIDI inputs the running bridge has open, by name. */
  get bridgeOpen() { return this.#bridge.open; }
  get bridgeSeen() { return this.#bridge.seen; }
  set bridgeSeen(v) { this.#bridge.seen = v; }
  /** The rule being learned: the next CC seen on the port fills in its channel and CC. */
  get bridgeLearn() { return this.#bridge.learn; }
  set bridgeLearn(v) { this.#bridge.learn = v; }
  setBridgeRules(rules: BridgeRule[]) { return this.#bridge.setRules(rules); }
  setBridgePortOn(port: string, on: boolean) { this.#bridge.setPortOn(port, on); }
  exportBridgeRules() { return this.#bridge.exportRules(); }
  importBridgeRules(text: string) { return this.#bridge.importRules(text); }
  startBridge() { return this.#bridge.start(); }
  stopBridge() { return this.#bridge.stop(); }
  /**
   * Whether to show features that are not confirmed on a real pedal yet (model select, Settings actions, the MIDI test,
   * knob assignment). They work in the simulator and the demo, so they show there; on a pedal they stay hidden until
   * "Development features" is on, and `hardwareBlock` still refuses what the pedal has not been shown to take.
   */
  get unconfirmedUi(): boolean { return this.devMode || this.source === "sim"; }
  /** Sidebar visibility on wide/medium screens; remembered per device. */
  sidebarOpen = $state(true);
  /** Sidebar drawer on narrow screens; never remembered. */
  drawerOpen = $state(false);
  /**
   * Hints (not errors), e.g. "turn on editing", "Undid: ...". They stack, newest last, and each hides itself after
   * `NOTICE_MS`; saying the same thing again restarts that one's clock instead of adding a copy. Errors (`writeError`)
   * stay until dismissed.
   */
  notices = $state<{ id: number; text: string }[]>([]);
  #noticeId = 0;
  #noticeTimers = new Map<number, ReturnType<typeof setTimeout>>();
  /** The newest notice's text ("" when none). Assigning adds a notice; assigning "" clears them all. */
  get notice() { return this.notices[this.notices.length - 1]?.text ?? ""; }
  set notice(v: string) {
    if (!v) { this.dismissNotice(); return; }
    const same = this.notices.find((n) => n.text === v);
    const id = same?.id ?? ++this.#noticeId;
    clearTimeout(this.#noticeTimers.get(id));
    const rest = this.notices.filter((n) => n.id !== id);
    this.notices = [...rest, { id, text: v }].slice(-MAX_NOTICES);
    this.#noticeTimers.set(id, setTimeout(() => this.dismissNotice(id), NOTICE_MS));
  }

  /** True while a preset switch or chain write is in flight; only one runs at a time. */
  busy = $state(false);
  /** Last failed write, shown dismissibly. */
  writeError = $state("");
  /**
   * Unsaved edits on the current preset. The pedal has no dirty flag, so this is tracked here:
   * set by any successful parameter, chain or model write; cleared by a preset load, a save or (dis)connecting.
   */
  dirty = $state(false);
  /** The "Save changes?" question while one is open. */
  prompt = $state<DiscardPrompt | null>(null);
  /** The name box for creating a preset in an empty slot while one is open. */
  /** `copyOf` set: Save as (a copy of that preset, with any unsaved edits if it is the active one); otherwise a blank new preset. */
  nameDialog = $state<{ slot: number; value: string; copyOf?: string; renameOf?: string } | null>(null);
  /** The "Delete this preset?" question while one is open. */
  /** `many`: several presets, ticked in the Library (`slot` and `name` are the first of them); `kept` is one that stays because a pedal needs a preset. */
  deleteDialog = $state<{ slot: number; name: string; many?: { slot: number; name: string }[]; kept?: string } | null>(null);
  /** Main view or the full-screen Settings sheet, and which of its sections is open. */
  view = $state<View>("main");
  settingsSection = $state(0);

  // ---- Undo, redo, A/B compare and snapshot apply (undo.svelte.ts) ----
  readonly #undo = new UndoCompare({
    tree: () => this.tree, version: () => this.version, source: () => this.source,
    busy: () => this.busy, dirty: () => this.dirty, setDirty: (v) => { this.dirty = v; },
    setNotice: (t) => { this.notice = t; }, notice: () => this.notice,
    writeError: () => this.writeError, setWriteError: (t) => { this.writeError = t; },
    requireEditing: (w) => this.requireEditing(w),
    writeChain: (build) => this.#writeChain(build),
    selectModel: (p, n, live) => this.selectModel(p, n, live),
    setValue: (p, v, live) => this.setValue(p, v, live),
    recallInLive: async (block, models, values) => {
      let error = "";
      const ran = await this.#exclusive(async () => {
        try {
          const r = await this.#api.recallLiveEffect(block, models.map((m) => [m.path, String(m.value)]), values.map((v) => [v.path, v.value]));
          this.#applyChanges(r.changes);
          error = r.error ?? "";
        } catch (e) { error = e instanceof Error ? e.message : String(e); }
      });
      if (error) this.writeError = error;
      return ran && !error;
    },
    idle: () => this.#idle(),
    confirmDiscard: (v) => this.confirmDiscard(v),
    exclusive: (fn) => this.#exclusive(fn),
    applyChanges: (c) => this.#applyChanges(c),
    savePreset: () => this.savePreset(),
    markStored: () => { this.dirty = false; this.#resetHistory(); },
    rev: () => this.rev,
  });
  readonly history = this.#undo.history;
  get canUndo() { return this.#undo.canUndo; }
  get canRedo() { return this.#undo.canRedo; }
  get undoLabel() { return this.#undo.undoLabel; }
  get redoLabel() { return this.#undo.redoLabel; }
  get compare() { return this.#undo.compare; }
  set compare(v) { this.#undo.compare = v; }
  get applyReport() { return this.#undo.applyReport; }
  set applyReport(v) { this.#undo.applyReport = v; }
  undo() { return this.#undo.undo(); }
  redo() { return this.#undo.redo(); }
  toggleCompare() { return this.#undo.toggleCompare(); }
  diffFromSaved() { return this.#undo.diffFromSaved(); }
  savedModel(path: string) { return this.#undo.savedModel(path); }
  currentSnapshot(name?: string) { return this.#undo.currentSnapshot(name); }
  diffWithCurrent(snap: Snapshot) { return this.#undo.diffWithCurrent(snap); }
  applySnapshot(snap: Snapshot) { return this.#undo.applySnapshot(snap); }
  importAsNew(snap: Snapshot) { return this.#undo.importAsNew(snap); }
  /** Run a keyboard shortcut chosen by `shortcutFor`; true when it did something that should stop the key's default. */
  runShortcut(a: "undo" | "redo" | "save" | "compare"): boolean {
    if (this.status !== "connected" || this.view !== "main" || this.prompt || this.nameDialog || this.deleteDialog) return false;
    if (a === "undo") void this.undo();
    else if (a === "redo") void this.redo();
    else if (a === "save") void this.savePreset();
    else void this.toggleCompare();
    return true;
  }
  #resetHistory() { this.#undo.reset(); }
  #idleWaiters: (() => void)[] = [];
  #notifyIdle() {
    if (this.#pending.size) return;
    const w = this.#idleWaiters.splice(0);
    for (const f of w) f();
  }
  /** Resolves once every queued parameter write has been confirmed or has failed. */
  #idle(): Promise<void> {
    if (!this.#pending.size) return Promise.resolve();
    return new Promise((r) => this.#idleWaiters.push(r));
  }

  /** Docked editor height in px once dragged (null = fill the space). Session-only. */
  editorHeight = $state<number | null>(null);
  
  #lock: Promise<void> = Promise.resolve();
  #pending = new Map<string, Pending>();
  /** When each node was last written, kept after confirmation so throttling spans drags. */
  #lastSent = new Map<string, number>();
  #timer: ReturnType<typeof setInterval> | undefined;
  #busy = false;
  /** When the last preset/chain/model operation finished; a poll that started earlier may be stale. */
  #lastExclusiveEnd = 0;
  /** Pedal changes a poll fetched but could not apply (a preset/chain operation was running). The device reports each change only once, so they are kept for the next poll. */
  #missed = new Map<string, unknown>();

  /** Which kind of connection is being made, for the progress indicator. */
  connectingSource = $state<api.Source | null>(null);

  /** The step a connect is on and how much of the pedal's reply has arrived, from the desktop app's events. */
  connectStage = $state("");
  connectBytes = $state(0);
  /** The pedal was found and the system is making the link (slow over Bluetooth on macOS); cleared by the next stage. */
  connectLinking = $state(false);
  /** The pedal was found during this connect (set with `connectLinking`, kept until the connect ends): from then on
   *  the screen never says "still looking". */
  connectFound = $state(false);
  /** `Date.now()` of the last sign of life from the pedal's side, so the screen can say when it goes quiet. */
  connectHeard = $state(0);

  /** Where the last connect went (the Wi-Fi `host:port` or USB port), so a failed switch can go back. */
  #connAddress: string | undefined;
  /** What the last look for pedals found, and which transports it covered. */
  looked = $state<Looked>({ found: [], checked: false, bluetooth: false });
  /** When the last look for other transports finished (ms since the epoch; 0 before one). */
  lastLookAt = 0;
  #looking = false;
  /** The transport being switched to; set from the click until the new connection is up or has failed. */
  switching = $state<Transport | null>(null);
  supportedSources = $state<string[]>(["usb", "ble", "wifi"]);

  /** The connect in flight, so a second request waits for it instead of opening a second link. */
  #connecting: Promise<void> | null = null;
  /** Changes on every disconnect: a connect that finishes under an older value was cancelled. */
  #epoch = 0;

  async connect(source: api.Source, address?: string) {
    let waited = false;
    while (this.#connecting) {
      waited = true;
      await this.#connecting.catch(() => {});
    }
    if (waited && this.tree) return; // the request we waited for already connected
    // (Connecting again while connected is deliberate: switching transport does it.)
    const task = this.#connectOnce(source, address);
    this.#connecting = task;
    try {
      await task;
    } finally {
      if (this.#connecting === task) this.#connecting = null;
    }
  }

  async #connectOnce(source: api.Source, address?: string) {
    const epoch = this.#epoch;
    this.#connAddress = address;
    this.status = "connecting";
    this.connectingSource = source;
    this.error = "";
    this.connectStage = "";
    this.connectBytes = 0;
    this.connectLinking = false;
    this.connectFound = false;
    this.connectHeard = Date.now();
    const off = await api
      .onConnectProgress((p) => {
        this.connectHeard = Date.now();
        if (p.stage !== undefined) {
          this.connectStage = p.stage;
          this.connectBytes = 0;
          this.connectLinking = false;
        }
        if (p.linking) { this.connectLinking = true; this.connectFound = true; }
        if (p.bytes !== undefined) this.connectBytes = p.bytes;
      })
      .catch(() => () => {});
    try {
      const snap = await this.#api.connect(source, address);
      if (epoch !== this.#epoch) return; // disconnected while connecting: do not bring it back
      const tree = new Tree(snap.nodes);
      this.source = snap.source;
      this.name = snap.name;
      this.version = snap.version;
      this.unitKey = snap.key ?? null;
      this.wasConnected = true;
      this.nickname = nicknameFor(this.unitKey);
      this.tree = tree;
      this.sidebarOpen = loadSidebar(snap.name);
      this.drawerOpen = false;
      this.selected = null; // nothing selected: the chain fills the screen until a block is clicked
      this.dirty = false;
      this.#resetHistory();
      this.setlists = loadSetlistsFor(this.unitKey, snap.name);
      this.stompHidden = loadStompHidden(setlistsKey(this.unitKey, snap.name));
      // A unit reached over Wi-Fi has Wi-Fi whatever its tree shows (an AMP Station, 2026-12-18 log).
      if (snap.source !== "sim") saveLastUnitHasWifi(snap.source === "wifi" || tree.get(WIFI_SETTINGS) !== undefined);
      this.editing = true;
      this.status = "connected";
      this.#startPolling();
    } catch (e) {
      if (epoch !== this.#epoch) return; // cancelled by a disconnect: nothing to report
      this.status = "idle";
      this.error = e instanceof Error ? e.message : String(e);
    } finally {
      off();
      if (epoch === this.#epoch) {
        this.connectingSource = null;
        this.connectStage = "";
        this.connectBytes = 0;
        this.connectLinking = false;
        this.connectFound = false;
      }
    }
  }

  /** Look again for the pedal over each transport (Bluetooth only where the build scans it on its own). */
  async refreshTransports() {
    if (this.status !== "connected" || this.source === "sim" || this.switching || this.#looking) return;
    this.#looking = true; // a look takes seconds: never start a second one on top of it
    try {
      const bluetooth = this.source !== "ble" && (await this.#api.bluetoothDefault()) === true;
      const found = await this.#api.scan(bluetooth, this.tree?.get(WIFI_SETTINGS) !== undefined).catch(() => null);
      if (found === null || this.status !== "connected" || this.switching) return;
      this.looked = { found, checked: true, bluetooth };
      this.lastLookAt = Date.now();
    } finally {
      this.#looking = false;
    }
  }

  /**
   * Move to another transport by disconnecting and connecting again. Nothing is written to the pedal and
   * nothing switches by itself. If the new connection fails the previous one is reopened when possible.
   */
  async switchTo(target: Transport) {
    const prev = this.source;
    if (this.status !== "connected" || this.switching || prev === null || prev === "sim" || prev === target) return;
    const address = this.looked.found.find((d) => d.source === target)?.address ?? undefined;
    const before = this.#connAddress;
    if (!(await this.confirmDiscard("disconnect"))) return;
    this.switching = target;
    try {
      await this.disconnect();
      await this.connect(target, address);
      if (this.status === "connected") return;
      const why = this.error || t("editor.msg.noReply");
      await this.connect(prev, before);
      const back = this.status === "connected";
      const is = (t: string) => this.#api.sourceLabel(t as api.Source);
      if (back) this.notice = t("editor.msg.switchFailBack", { target: is(target), why, prev: is(prev) });
      else this.error = t("editor.msg.switchFail", { target: is(target), why, prev: is(prev), error: this.error });
    } finally {
      this.switching = null;
    }
  }

  /** Name the connected unit on this device (empty clears it). Kept in the app only, never sent to the pedal. */
  setNickname(nickname: string) {
    if (!this.unitKey) return;
    saveNickname(this.unitKey, nickname);
    this.nickname = nicknameFor(this.unitKey);
  }

  async disconnect() {
    this.#epoch++;
    this.#stopPolling();
    this.#clearPending();
    this.editing = false;
    this.writeError = "";
    this.notice = "";
    this.busy = false;
    this.dirty = false;
    this.#undo.clear();
    this.backup = null;
    this.midiLog = [];
    this.nameDialog = null;
    this.deleteDialog = null;
    this.#tl.stopTunerPoll();
    this.#tl.stopLive();
    if (this.bridgeOn && !pedals.list.some((p) => p !== this && p.tree)) await this.stopBridge();
    this.view = "main";
    this.liveNotes = false;
    this.settingsSection = 0;
    this.editorHeight = null;
    this.#answer("cancel");
    await this.#api.disconnect().catch(() => {});
    this.status = "idle";
    this.tree = null;
    this.unitKey = null;
    this.nickname = "";
    this.selected = null;
  }

  /** Saving writes the current preset slot; allowed on every connection (the pedal is read back after). */
  /** Footswitches on the connected unit (3 on the PRO: banks of A, B, C; 1 on the Core: no banks). */
  get footswitches(): 1 | 3 {
    void this.rev;
    return footswitchCount(this.tree);
  }

  get canSave() {
    return this.source !== null;
  }

  /**
   * Call before anything that would throw away unsaved edits. Resolves true when it is fine to go on
   * (nothing to lose, or the user saved / chose to discard), false when they cancelled or saving failed.
   */
  async confirmDiscard(verb: DiscardVerb, target?: string): Promise<boolean> {
    if (!this.dirty || !this.tree) return true;
    if (this.prompt) return false;
    this.prompt = { preset: currentPreset(this.tree), verb, target, canSave: this.canSave && this.view !== "live", live: this.view === "live" };
    const choice = await new Promise<"save" | "discard" | "cancel">((r) => (this.#resolvePrompt = r));
    this.prompt = null;
    if (choice === "cancel") return false;
    if (choice === "save") return this.savePreset();
    return true;
  }
  #resolvePrompt: ((c: "save" | "discard" | "cancel") => void) | null = null;
  #answer(c: "save" | "discard" | "cancel") {
    const r = this.#resolvePrompt;
    this.#resolvePrompt = null;
    r?.(c);
  }
  answerPrompt(c: "save" | "discard" | "cancel") {
    if (c === "save" && !this.prompt?.canSave) return;
    this.#answer(c);
  }

  // ---- Tuner and Live mode (tunerlive.svelte.ts) ----
  readonly #tl = new TunerLive({
    view: () => this.view, setView: (v) => { this.view = v; },
    connected: () => this.status === "connected",
    tree: () => this.tree,
    editing: () => this.editing, setEditing: (on, live) => this.setEditing(on, live),
    writing: () => this.busy,
    tryLock: () => { if (this.#busy) return false; this.#busy = true; return true; },
    unlock: () => { this.#busy = false; },
    applyPolled: (c, started) => this.applyPolled(c, started),
    setNotice: (t) => { this.notice = t; },
    setValue: (p, v) => this.setValue(p, v),
  });
  readonly tuner = this.#tl.tuner;
  get tunerStyle() { return this.#tl.tunerStyle; }
  set tunerStyle(v) { this.#tl.tunerStyle = v; }
  openTuner() { this.#tl.openTuner(); }
  tunerSample(s: TunerSample, now = performance.now()) { this.#tl.tunerSample(s, now); }
  setTunerStyle(v: TunerStyle) { this.#tl.setTunerStyle(v); }
  closeTuner() { this.#tl.closeTuner(); }
  enterLive() { if (this.view !== "live") this.liveNotes = this.drawerOpen = false; this.#tl.enterLive(); }
  exitLive() { this.liveNotes = this.drawerOpen = false; this.#tl.exitLive(); }
  /** A preset step as the screen means it: through the setlist in Live while one is active, else through the presets. */
  step(dir: -1 | 1) { return this.view === "live" && this.activeSetlist ? this.stepSetlist(dir) : this.stepPreset(dir); }
  /** Live mode shows the song's notes full screen instead of the controls (only when there is a song to show). */
  liveNotes = $state(false);
  /** Live mode shows the Stomp board (each block as a small faceplate, lit or dimmed) instead of the controls. */
  liveStomp = $state(loadLiveStomp());
  setLiveStomp(on: boolean) { this.liveStomp = on; saveLiveStomp(on); }
  /** Blocks left off the Stomp board, by preset. Only what is shown changes; nothing is written to the pedal. */
  stompHidden = $state.raw<StompHidden>({});
  /** The blocks left off the board in `preset`. */
  stompHiddenIn(preset: string): string[] { return Object.hasOwn(this.stompHidden, preset) ? this.stompHidden[preset] : []; }
  setStompShown(path: string, shown: boolean) {
    if (!this.tree) return;
    const preset = currentPreset(this.tree);
    this.#setStompHidden(preset, [...this.stompHiddenIn(preset).filter((p) => p !== path), ...(shown ? [] : [path])]);
  }
  /** Replace one preset's choice; an empty one is dropped. */
  #setStompHidden(preset: string, paths: string[]) {
    const rest = Object.entries(this.stompHidden).filter(([name]) => name !== preset);
    this.stompHidden = Object.fromEntries(paths.length ? [...rest, [preset, paths]] : rest);
    saveStompHidden(setlistsKey(this.unitKey, this.name), this.stompHidden);
  }

  /**
   * Run a screen action from a MIDI bridge rule (`view:live`, `view:next`…). Only what is shown changes; nothing is
   * written to the pedal (closing the tuner turns the pedal's tuner off, as the tuner's own Done does). Ignored while
   * a question is open, so a footswitch never steps past "save your changes?".
   */
  async runViewAction(target: string): Promise<void> {
    const a = parseViewAction(target);
    if (!a || this.prompt || !this.tree) return;
    const inLive = this.view === "live" || (this.view === "tuner" && this.#tl.tunerFromLive);
    const toMain = () => { if (this.view === "tuner") this.closeTuner(); if (this.view === "settings") this.closeSettings(); if (this.view === "live") this.exitLive(); };
    const toLive = () => { if (this.view === "tuner") this.closeTuner(); if (this.view === "settings") this.closeSettings(); this.enterLive(); };
    switch (a) {
      case "main": return toMain();
      case "live": return toLive();
      case "liveToggle": return inLive ? toMain() : toLive();
      case "tuner":
        if (this.view === "tuner") return this.closeTuner();
        if (this.view === "settings") this.closeSettings();
        return this.openTuner();
      case "notes":
        toLive();
        if (!this.activeSetlist) { this.notice = t("library.midi.noActive"); return; }
        this.liveNotes = !this.liveNotes;
        return;
      case "next": // the editor, then Live mode, then the tuner, then the editor again
        if (this.view === "tuner") { this.closeTuner(); if ((this.view as View) === "live") this.exitLive(); return; }
        if (this.view === "live") return this.openTuner();
        return toLive();
      case "chainGrid": toMain(); return this.setChainView("grid");
      case "chainFaces": toMain(); return this.setChainView("faces");
      case "chainToggle": toMain(); return this.setChainView(this.facesView ? "grid" : "faces");
      default: { // facesPrev, facesNext, zoomIn, zoomOut: in Faces; from anywhere else the first press only shows it
        const shown = this.view === "main" && this.facesView;
        toMain();
        if (!shown) return this.setChainView("faces");
        if (a === "facesPrev" || a === "facesNext") return this.stepFaces(a === "facesNext" ? 1 : -1);
        return this.zoomFaces(a === "zoomIn" ? 1 : -1);
      }
    }
  }
  /**
   * Choose the amp's capture from a MIDI bridge rule (`model:amp`; what `value` means is in midiactions.ts), in the
   * picker the amp is using: the parametric list while its type is Parametric NAM. Live like the bridge's other
   * changes: the preset is not marked edited and there is no undo step, so choosing a preset brings back its own.
   * Works in Live mode although Live locks editing; with the padlock closed in the editor it is refused.
   */
  async runModelAction(value: number): Promise<void> {
    const tree = this.tree;
    if (!tree || this.prompt) return;
    const picker = ["model", "pmodel"].map((n) => tree.get(`root\\app\\amp\\${n}`)).find((n) => n && isModelPicker(n) && !hiddenByModelType(tree, n));
    const list = picker && tree.get(picker.meta.ref)?.value;
    const slots = Array.isArray(list) ? list.map((n) => (typeof n === "string" ? n : "")) : [];
    const name = picker && pickedModel(slots, String(picker.value ?? ""), value);
    if (!picker || !name) { this.notice = value <= MODEL_SLOTS ? t("library.midi.noCapture", { n: value }) : t("library.midi.noCaptures"); return; }
    await this.selectModel(picker.path, name, true);
  }
  /**
   * Recall an effect template from a MIDI bridge rule (`effect:<id>@<block>`), live like the bridge's other changes. A
   * development feature: with it off the rule only says so. Works in Live mode although Live locks editing
   * ("liveEffect" in policy.ts); with the padlock closed in the editor it is refused.
   */
  async runEffectAction(target: string): Promise<void> {
    const a = parseEffectAction(target), tree = this.tree;
    if (!a || !tree || this.prompt) return;
    // The switch belongs to the app, and the pedal on screen's store holds its current state.
    if (!store.devMode) { this.notice = t("library.midi.fxOff"); return; }
    const inLive = this.view === "live";
    const blocked = inLive ? hardwareBlock(this.source, "liveEffect") : null;
    if (blocked) { this.notice = blocked; return; }
    const entry = this.templates.find((e) => e.id === a.id);
    if (!entry) { this.notice = t("library.midi.fxGone"); return; }
    const chain = displayChain(tree);
    if (tree.get(a.block) && chain && !chain.slots.includes(a.block)) { this.notice = t("library.midi.fxNotInChain", { name: entry.template.name, block: midiTargetGroup(tree, a.block) }); return; }
    await this.#undo.recallLive(entry, a.block, inLive);
  }
  /** Settings opened from Live leave it first, so the padlock is the user's own there; closing them goes back to Live, locked. */
  #settingsFromLive = false;
  openSettings() {
    this.#settingsFromLive = this.view === "live";
    this.exitLive();
    this.view = "settings";
  }
  closeSettings() {
    this.view = "main";
    if (this.#settingsFromLive) this.enterLive();
    this.#settingsFromLive = false;
  }

  /**
   * Device actions (Clear Chain, Load Default Chain, Factory reset). Not enabled yet in the simulator
   * or on hardware: the real action protocol is unconfirmed, so nothing is written.
   */
  runAction(_path: string): boolean {
    if (!this.requireEditing("run device actions")) return false;
    const why = hardwareBlock(this.source, "action");
    this.notice = why ?? t("editor.msg.notEnabled");
    return false;
  }

  /** Disconnect from the title bar; asks first if there are unsaved edits. */
  async requestDisconnect() {
    if (await this.confirmDiscard("disconnect")) await this.disconnect();
  }

  select(path: string) {
    this.selected = path;
  }

  /** Close the editor pane: nothing stays selected and the chain takes the whole screen again. */
  closeEditor() {
    this.selected = null;
  }

  setTheme(v: Theme) {
    this.theme = v;
    saveTheme(v);
    applyAppearance(this.theme, this.accent);
  }

  /** The design's swatches apply as they are; any other colour white text cannot be read on is darkened (or replaced by the default). */
  setAccent(hex: string) {
    this.accent = checkedAccent(hex);
    saveAccent(this.accent);
    applyAppearance(this.theme, this.accent);
  }

  setControlStyle(v: ControlStyle) {
    this.controlStyle = v;
    saveControlStyle(v);
  }

  toggleSidebar(narrow: boolean) {
    if (narrow) { this.drawerOpen = !this.drawerOpen; return; }
    this.sidebarOpen = !this.sidebarOpen;
    saveSidebar(this.name, this.sidebarOpen);
  }

  /** `live`: locked because Live mode opened, which does not stop the MIDI bridge as the padlock does. */
  setEditing(on: boolean, live = false) {
    // Turning editing off leaves queued writes to finish; their final values are still sent.
    this.editing = on && this.status === "connected";
    if (this.status !== "connected") return;
    // The backend keeps its own lock; writes wait for it to be in step with the UI.
    this.#lock = this.#api.setEditing(this.editing, live).catch((e) => {
      this.editing = false;
      this.writeError = e instanceof Error ? e.message : String(e);
    });
  }

  /** Hide one notice, or all of them without an id. */
  dismissNotice(id?: number) {
    for (const [k, t] of this.#noticeTimers) if (id === undefined || k === id) { clearTimeout(t); this.#noticeTimers.delete(k); }
    this.notices = id === undefined ? [] : this.notices.filter((n) => n.id !== id);
  }

  /** Tell the user why something is locked; returns true if editing is on. */
  requireEditing(what: string): boolean {
    if (this.editing) return true;
    this.notice = t("editor.msg.needEditing", { what: editingPhrase(what) });
    return false;
  }

  /** Run one preset/chain operation at a time; extra requests while busy are ignored. */
  async #exclusive(fn: () => Promise<void>): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    try {
      await this.#lock;
      await fn();
    } finally {
      this.busy = false;
      this.#lastExclusiveEnd = Date.now();
    }
    return true;
  }

  /** Apply device-reported changes to the tree. */
  #applyChanges(changes: { path: string; value: unknown }[]) {
    for (const c of changes) this.#missed.delete(c.path); // newer than anything a poll held back
    if (changes.some((c) => c.path === "root\\presets")) this.#forgetPresetUse();
    if (this.tree?.apply(changes)) this.rev++;
  }

  /**
   * Firmware 2.5.3's `used` (which model each preset slot uses) comes only with a full `browse root`; a read updates
   * the preset names but not `used`. Once presets are saved, moved, swapped, stored or deleted it no longer lines up
   * with the slots, so it is dropped (the Models and IRs counts disappear) until the next connect reads it afresh.
   */
  #forgetPresetUse() {
    for (const path of USED_HOLDERS) {
      const n = this.tree?.get(path);
      if (n && "used" in n.meta) { delete n.meta.used; this.rev++; }
    }
  }

  async selectPreset(name: string) {
    const tree = this.tree;
    if (!tree || tree.get("root\\app\\preset")?.value === name) return;
    // A pedal off screen (a rig setlist, a MIDI rule) cannot ask about its unsaved edits: leave it as it is.
    if (this !== store && this.dirty) { store.notice = t("chrome.pedals.dirtySkipped", { pedal: pedals.label(this) }); return; }
    if (!(await this.confirmDiscard("switch", name))) return;
    await this.#exclusive(async () => {
      const previous = tree.get("root\\app\\preset")?.value;
      this.#showValue(tree, "root\\app\\preset", name);
      try {
        this.#clearPending();
        this.#applyChanges(await this.#api.selectPreset(name));
        this.dirty = false;
        this.#resetHistory();
      } catch (e) {
        this.#showValue(tree, "root\\app\\preset", previous);
        this.writeError = e instanceof Error ? e.message : String(e);
      }
    });
  }

  /** Choose a model/IR by name. `live` (the MIDI bridge's amp capture) leaves the preset unmarked, records no undo step
   *  and is let through in Live mode, by the backend command that takes only the amp's picker while locked. */
  async selectModel(path: string, name: string, live = false) {
    const inLive = live && this.view === "live";
    if (!inLive && !this.requireEditing("change models")) return;
    const blocked = hardwareBlock(this.source, "model", path);
    if (blocked) { this.notice = blocked; return; }
    const tree = this.tree;
    const previous = tree?.get(path)?.value;
    if (!tree || previous === name) return;
    await this.#exclusive(async () => {
      this.#showValue(tree, path, name);
      try {
        this.#applyChanges(await (inLive ? this.#api.selectLiveAmp(path, name) : this.#api.selectModel(path, name)));
        if (live) return;
        this.dirty = true;
        if (!this.#undo.replaying) { this.history.record(path, previous, name, pathLabel(tree, path)); this.#undo.recorded(); }
      } catch (e) {
        this.#showValue(tree, path, previous);
        this.writeError = e instanceof Error ? e.message : String(e);
      }
    });
  }

  /** Step to the previous/next stored preset (title-bar arrows). */
  async stepPreset(dir: -1 | 1) {
    const tree = this.tree;
    if (!tree) return;
    const names = (Array.isArray(tree.get("root\\presets")?.value) ? (tree.get("root\\presets")!.value as string[]) : []).filter(Boolean);
    const i = names.indexOf(String(tree.get("root\\app\\preset")?.value));
    const next = names[i + dir];
    if (next) await this.selectPreset(next);
  }

  /** Apply a new chain optimistically; roll back if the device refuses it. */
  async #writeChain(build: (c: NonNullable<ReturnType<typeof parseChain>>, tree: Tree) => ReturnType<typeof parseChain>, then?: () => void) {
    const tree = this.tree;
    if (!tree) return false;
    const blocked = hardwareBlock(this.source, "chain");
    if (blocked) { this.notice = blocked; return false; }
    const current = parseChain(tree);
    // A unit without a router (the AMP Station) has a fixed chain: nothing is ever written for it.
    if (!current) { if (hasFixedChain(tree)) this.notice = t("editor.chain.fixedTip"); return false; }
    let next;
    try {
      next = build(current, tree);
    } catch (e) {
      this.writeError = e instanceof Error ? e.message : String(e);
      return false;
    }
    if (!next) return false;
    const value = chainToValue(next);
    const before = tree.get(ROUTER)!.value;
    return this.#exclusive(async () => {
      this.#showValue(tree, ROUTER, value);
      try {
        const changes = await this.#api.setChain(value);
        this.#applyChanges(changes);
        // The echo is not proof: the firmware enforces fixed slots and reverts such writes.
        // The backend reads the router back, so what it reports is what the pedal holds.
        const held = changes.find((c) => c.path === ROUTER)?.value;
        if (held !== undefined && JSON.stringify(held) !== JSON.stringify(value)) {
          this.notice = t("editor.msg.pedalKeptFixed");
          if (JSON.stringify(held) !== JSON.stringify(before)) { this.dirty = true; this.#recordChain(before, held); }
          return;
        }
        this.dirty = true;
        this.#recordChain(before, value);
        then?.();
      } catch (e) {
        this.#showValue(tree, ROUTER, before);
        this.writeError = e instanceof Error ? e.message : String(e);
      }
    });
  }

  #recordChain(before: unknown, after: unknown) {
    if (this.#undo.replaying) return;
    this.history.recordMany([{ path: ROUTER, before, after }], t("editor.undo.chain"));
    this.#undo.recorded();
  }

  moveBlock(from: number, to: number) {
    if (!this.requireEditing("rearrange effects")) return Promise.resolve(false);
    return this.#writeChain((c) => (from === to ? null : moved(c, from, to)), () => {
      const p = this.#chainPath(to);
      if (p && this.selected !== null) this.selected = p;
    });
  }

  removeBlock(slot: number) {
    if (!this.requireEditing("remove effects")) return Promise.resolve(false);
    const gone = this.tree && parseChain(this.tree)?.slots[slot];
    return this.#writeChain((c, t) => (c.slots[slot] ? pedalEdit(t, c, { op: "remove", block: c.slots[slot] }) : removed(c, slot)), () => {
      if (gone && this.selected === gone) this.selected = null; // its editor goes with it
    });
  }

  /** A chain edit in the device-neutral form (docs/engine-plan.md); the pedal carries it out in its own slots. */
  applyChainEdit(edit: ChainEdit) {
    if (!this.requireEditing("change the routing")) return Promise.resolve(false);
    return this.#writeChain((c, t) => pedalEdit(t, c, edit));
  }

  /** Run the block in `slot` in parallel with the next block, or put that link back to Series. */
  setLink(slot: number, parallel: boolean) {
    if (!this.requireEditing("change the routing")) return Promise.resolve(false);
    return this.#writeChain((c) => withLink(c, slot, parallel));
  }

  /** Drop a block onto another: they trade places (the routing stays as it is). */
  swapBlocks(a: number, b: number) {
    if (!this.requireEditing("rearrange effects")) return Promise.resolve(false);
    return this.#writeChain((c) => swapped(c, a, b));
  }

  /** Open a new lane after the group that ends at `last` and put the block from `from` in it (parallel). */
  parallelLane(from: number, last: number) {
    if (!this.requireEditing("change the routing")) return Promise.resolve(false);
    return this.#writeChain((c, t) => (c.slots[from] && c.slots[last] && from !== last ? pedalEdit(t, c, { op: "parallel", block: c.slots[from], beside: c.slots[last] }) : parallelLane(c, from, last, t)));
  }

  /** Every link inside a parallel group back to Series. */
  splitGroup(group: number[]) {
    if (!this.requireEditing("change the routing")) return Promise.resolve(false);
    return this.#writeChain((c) => seriesGroup(c, group));
  }

  /** Drop a block on a wire: take it out of its slot and insert it there (blocks shift, locked ones stay). */
  moveToWire(from: number, wire: number) {
    if (!this.requireEditing("rearrange effects")) return Promise.resolve(false);
    const tree = this.tree, chain = tree && parseChain(tree);
    const path = chain?.slots[from];
    if (!tree || !chain || !path) return Promise.resolve(false);
    if (chain.fixed[from]) { this.notice = lockedNotice(); return Promise.resolve(false); }
    if (wire === from || wire === from + 1) {
      // Already in that place: a block of a parallel group dropped beside its own group leaves the group (it stays here, in series).
      return inParallel(chain, from) ? this.#writeChain((c, t) => pedalEdit(t, c, { op: "series", block: path })) : Promise.resolve(false);
    }
    try { insertedAt(removed(chain, from), wire, path, tree); } catch (e) {
      this.notice = e instanceof Error ? e.message : String(e);
      return Promise.resolve(false);
    }
    return this.#writeChain((c, t) => insertedAt(removed(c, from), wire, path, t), () => { if (this.selected !== null) this.selected = path; });
  }

  /**
   * Insert a picker entry into an empty slot (or, with `wire`, on that wire: later blocks shift along),
   * then apply its settings (mode, folder on/off).
   */
  async addBlock(slot: number, entry: PickerEntry, wire?: number, replace = false) {
    if (!this.requireEditing(replace ? "replace effects" : "add effects")) return false;
    const tree = this.tree;
    const chain = tree && parseChain(tree);
    if (!tree || !chain) return false;
    if (replace && chain.fixed[slot]) { this.notice = lockedNotice(); return false; }
    // Replacing swaps in one write: the old block's instance counts as free for the new one.
    const placed = replace ? chain.slots.map((p, i) => (i === slot ? "" : p)) : chain.slots;
    const av = availability(tree, placed, entry);
    if (!av.enabled) return false;
    if (wire !== undefined) {
      // Refuse politely (a notice, not a write error) when the wire cannot take a block.
      const candidate = freeInstance(tree, entry, placed);
      try { if (candidate) insertedAt(chain, wire, candidate, tree); } catch (e) {
        this.notice = e instanceof Error ? e.message : String(e);
        return false;
      }
    }
    let path: string | null = null;
    const ok = await this.#writeChain((c, tr) => {
      const base = replace ? removed(c, slot) : c;
      path = freeInstance(tr, entry, base.slots);
      if (!path) throw new Error(t("editor.msg.alreadyInChain", { label: entry.label }));
      return wire === undefined ? inserted(base, slot, path, tr) : insertedAt(base, wire, path, tr);
    });
    if (ok && path) {
      this.selected = path;
      for (const [rel, v] of entry.sets ?? []) this.setValue(`${path}\\${rel}`, v);
    }
    return ok;
  }

  #chainPath(slot: number): string | null {
    const c = this.tree && parseChain(this.tree);
    return c?.slots[slot] || null;
  }

  #taps: number[] = [];
  /**
   * Tap tempo: the average of the last few tap intervals becomes the global tempo (a tap after >2 s starts over).
   * The pedal has no tap action in its tree, so this just writes `tempo_bpm` like any slider (editing lock applies).
   */
  /**
   * Turn a chain block on or off, the same write as the editor's power switch (so the same editing
   * gate and hardware rules). Fixed slots can be toggled: only their position is fixed.
   */
  /** Live mode only: tap a chain block to switch it on or off. The one write Live lets through while editing is locked. */
  #liveExempt: string | null = null;
  toggleLiveBlock(path: string) {
    const tree = this.tree;
    if (!tree || this.view !== "live") return;
    const target = effectiveBlock(tree, path);
    const on = isBlockOn(tree, target);
    if (on === null) return;
    this.#liveExempt = `${target}\\on_off`;
    try { this.setValue(this.#liveExempt, on ? "OFF" : "ON"); } finally { this.#liveExempt = null; }
  }

  toggleBlock(path: string) {
    const tree = this.tree;
    if (!tree) return;
    const target = effectiveBlock(tree, path);
    const on = isBlockOn(tree, target);
    if (on === null || !this.requireEditing("turn effects on or off")) return;
    this.setValue(`${target}\\on_off`, on ? "OFF" : "ON");
  }

  tapTempo(now = Date.now()) {
    if (!this.requireEditing("tap the tempo")) return;
    if (this.#taps.length && now - this.#taps[this.#taps.length - 1] > 2000) this.#taps = [];
    this.#taps.push(now);
    this.#taps = this.#taps.slice(-5);
    if (this.#taps.length < 2) return;
    const span = this.#taps[this.#taps.length - 1] - this.#taps[0];
    const bpm = 60000 / (span / (this.#taps.length - 1));
    const node = this.tree?.get("root\\app\\output\\tempo_bpm");
    if (!node) return;
    const lo = Number(node.meta.min ?? 30), hi = Number(node.meta.max ?? 240);
    this.setValue(node.path, Math.round(Math.min(hi, Math.max(lo, bpm)) * 10) / 10);
  }

  async savePreset(): Promise<boolean> {
    if (!this.requireEditing("save presets")) return false;
    if (!this.canSave) {
      this.notice = hardwareBlock(this.source, "presetSave") ?? t("editor.msg.nothingToSave");
      return false;
    }
    if (!(await this.#undo.bringBackEdits())) return false;
    let ok = false;
    await this.#exclusive(async () => {
      try {
        await this.#api.savePreset();
        this.#forgetPresetUse();
        this.dirty = false;
        this.#undo.saved();
        ok = true;
        this.notice = this.source === "sim" ? t("editor.msg.savedSim") : t("editor.msg.savedPedal");
      } catch (e) {
        this.writeError = e instanceof Error ? e.message : String(e);
      }
    });
    return ok;
  }

  /** A free name based on `base` ("X copy", "X copy 2", ...), at most 32 characters. */
  uniquePresetName(base: string): string {
    const taken = new Set((this.tree ? presetListOf(this.tree) : []).map((p) => p.name.toLowerCase()));
    for (let n = 1; ; n++) {
      const sfx = n === 1 ? " copy" : ` copy ${n}`;
      const name = base.slice(0, 32 - sfx.length).trimEnd() + sfx;
      if (!taken.has(name.toLowerCase())) return name;
    }
  }

  /** Open the name box for an empty slot: the name comes first, and the new preset starts blank (not as a copy of the current sound). */
  beginStore(slot: number) {
    if (!this.tree || !this.requireEditing("create presets")) return;
    const list = presetSlots(this.tree).map((p) => p.name);
    if (list[slot] !== "") return; // not an empty slot
    const blocked = hardwareBlock(this.source, "presetNew")
      ?? hardwareBlock(this.source, slot === list.indexOf("") ? "presetStore" : "presetStoreAt");
    if (blocked) { this.notice = blocked; return; }
    this.nameDialog = { slot, value: "" };
  }
  /** Save as: open the name box to store a copy of the preset `name` in the first empty slot. */
  beginSaveAs(name: string) {
    if (!this.tree || !this.requireEditing("save presets")) return;
    const list = presetSlots(this.tree).map((p) => p.name);
    if (!list.includes(name)) return;
    const slot = list.indexOf("");
    if (slot < 0) { this.notice = t("editor.msg.slotsFull"); return; }
    const blocked = hardwareBlock(this.source, "presetStore");
    if (blocked) { this.notice = blocked; return; }
    this.nameDialog = { slot, value: this.uniquePresetName(name), copyOf: name };
  }
  /** Open the name box to rename the preset in `slot`. */
  beginRename(slot: number) {
    if (!this.tree || !this.requireEditing("rename presets")) return;
    const blocked = hardwareBlock(this.source, "presetRename");
    if (blocked) { this.notice = blocked; return; }
    const name = presetSlots(this.tree)[slot]?.name;
    if (!name) return;
    // Renaming the loaded preset loads it again under its new name, which would drop unsaved edits.
    if (this.dirty && currentPreset(this.tree) === name) { this.notice = t("library.lv.dirty"); return; }
    this.nameDialog = { slot, value: name, renameOf: name };
  }
  async #rename(slot: number, from: string, to: string): Promise<boolean> {
    this.nameDialog = null;
    if (from === to) return true;
    let ok = false;
    await this.#exclusive(async () => {
      try {
        const active = !!this.tree && currentPreset(this.tree) === from;
        this.#applyChanges(await this.#api.renamePreset(slot, to));
        const hidden = this.stompHiddenIn(from);
        this.#setStompHidden(from, []);
        this.#setStompHidden(to, hidden);
        this.#setlists.presetRenamed(from, to);
        for (const p of pedals.list) if (p !== this) p.#setlists.rigPresetRenamed(pedalKey(this), from, to);
        if (active) { this.dirty = false; this.#resetHistory(); }
        ok = true;
        this.notice = t("editor.msg.renamed", { from, name: to });
      } catch (e) {
        this.writeError = e instanceof Error ? e.message : String(e);
      }
    });
    return ok;
  }

  /** Set the loaded preset's footswitch LED colour (`#rrggbb` or `rrggbb`; black is off). Part of the preset, so it lasts only once saved. */
  async setPresetColour(hex: string) {
    if (!this.tree || !this.requireEditing("change the preset colour")) return;
    const blocked = hardwareBlock(this.source, "value", PRESET_COLOR);
    if (blocked) { this.notice = blocked; return; }
    const v = hex.replace(/^#/, "").toLowerCase(); // lower case, as VoidX sends it
    if (String(this.tree.get(PRESET_COLOR)?.value ?? "").toLowerCase() === v) return;
    await this.#exclusive(async () => {
      try {
        this.#applyChanges(await this.#api.writeValue(PRESET_COLOR, v));
        this.dirty = true;
        this.#undo.unrecorded();
      } catch (e) {
        this.writeError = e instanceof Error ? e.message : String(e);
      }
    });
  }
  cancelStore() { this.nameDialog = null; }

  /** Create a blank preset called `name` in the chosen empty slot and make it the active preset. The current sound's unsaved edits are not carried over, so they are asked about first. */
  async confirmStore(name: string): Promise<boolean> {
    const d = this.nameDialog;
    const tree = this.tree;
    if (!d || !tree) return false;
    const clean = name.trim();
    const taken = presetListOf(tree).some((p) => p.name.toLowerCase() === clean.toLowerCase() && !(d.renameOf && p.index === d.slot));
    if (!clean || clean.length > 32) { this.writeError = t("editor.msg.nameLength"); return false; }
    if (taken) { this.writeError = t("editor.msg.nameTaken", { name: clean }); return false; }
    if (d.renameOf) return this.#rename(d.slot, d.renameOf, clean);
    if (d.copyOf) {
      // Save as: the copy is the sound of that preset, so load it first (asking about edits to another one).
      if (currentPreset(tree) !== d.copyOf) {
        this.nameDialog = null;
        await this.selectPreset(d.copyOf);
        if (currentPreset(this.tree ?? tree) !== d.copyOf) return false;
      } else this.nameDialog = null;
    } else {
      if (!(await this.confirmDiscard("create"))) return false;
      this.nameDialog = null;
    }
    let ok = false;
    await this.#exclusive(async () => {
      try {
        this.#applyChanges(await this.#api.storePreset(clean, d.slot, !d.copyOf));
        this.#setStompHidden(clean, d.copyOf ? this.stompHiddenIn(d.copyOf) : []); // a copy keeps its Stomp blocks
        this.dirty = false;
        this.#resetHistory();
        ok = true;
        this.notice = d.copyOf ? t("editor.msg.savedAs", { from: d.copyOf, name: clean }) : t("editor.msg.created", { name: clean });
      } catch (e) {
        this.writeError = e instanceof Error ? e.message : String(e);
      }
    });
    return ok;
  }

  /** Ask before deleting the preset in `slot`. The last preset is never deleted. */
  beginDelete(slot: number) {
    if (!this.tree || !this.requireEditing("delete presets")) return;
    const blocked = hardwareBlock(this.source, "presetDelete");
    if (blocked) { this.notice = blocked; return; }
    const names = presetSlots(this.tree).map((p) => p.name);
    if (!names[slot]) return;
    if (names.filter(Boolean).length < 2) { this.notice = t("editor.msg.lastPreset"); return; }
    this.deleteDialog = { slot, name: names[slot] };
  }
  /** Ask before deleting several presets. When that would be all of them, the active one stays. */
  beginDeleteMany(slots: number[]) {
    if (!this.tree || !this.requireEditing("delete presets")) return;
    const blocked = hardwareBlock(this.source, "presetDelete");
    if (blocked) { this.notice = blocked; return; }
    const stored = presetSlots(this.tree).filter((p) => p.name).map((p) => ({ slot: p.index, name: p.name }));
    let many = stored.filter((p) => slots.includes(p.slot));
    let kept: string | undefined;
    if (many.length === stored.length) {
      const stays = many.find((p) => p.name === currentPreset(this.tree!)) ?? many[0];
      if (!stays) return;
      kept = stays.name;
      many = many.filter((p) => p !== stays);
      if (!many.length) { this.notice = t("editor.msg.lastPreset"); return; }
    }
    if (many.length) this.deleteDialog = { ...many[0], many, kept };
  }
  cancelDelete() { this.deleteDialog = null; }

  /** Send a library IR to an empty IR slot (confirmed on a pedal over USB 2026-12-06; see docs/tone3000.md). Resolves to an error message, or null when it worked. */
  async uploadIr(slot: number, name: string, id: string, onProgress?: (done: number, total: number) => void): Promise<string | null> {
    if (!this.tree) return t("editor.msg.notConnected");
    const block = hardwareBlock(this.source, "irUpload");
    if (block) return block;
    let err: string | null = null;
    const ran = await this.#exclusive(async () => {
      try {
        this.#applyChanges(await this.#api.uploadIr(slot, name, id, onProgress));
        this.notice = t("editor.msg.sentIr", { name });
      } catch (e) {
        err = e instanceof Error ? e.message : String(e);
      }
    });
    return ran ? err : t("editor.msg.busy");
  }

  async uploadModel(list: string, slot: number, name: string, id: string, onProgress?: (done: number, total: number) => void): Promise<string | null> {
    if (!this.tree) return t("editor.msg.notConnected");
    const block = hardwareBlock(this.source, "modelUpload");
    if (block) return block;
    let err: string | null = null;
    const ran = await this.#exclusive(async () => {
      try {
        this.#applyChanges(await this.#api.uploadModel(list, slot, name, id, onProgress));
        this.notice = t("editor.msg.sentIr", { name });
      } catch (e) {
        err = e instanceof Error ? e.message : String(e);
      }
    });
    return ran ? err : t("editor.msg.busy");
  }

  /** Rename, delete or reorder a model or IR on the pedal. Resolves to an error text, or null when it worked. */
  async editModel(list: string, op: () => Promise<ValueChange[]>, notice: string): Promise<string | null> {
    if (!this.tree) return t("editor.msg.notConnected");
    const block = hardwareBlock(this.source, "modelEdit", list);
    if (block) return block;
    let err: string | null = null;
    const ran = await this.#exclusive(async () => {
      try {
        this.#applyChanges(await op());
        this.notice = notice;
      } catch (e) {
        err = e instanceof Error ? e.message : String(e);
      }
    });
    return ran ? err : t("editor.msg.busy");
  }

  /** Copy a model off the pedal into the library: the new library item, or an error text. Reading, so it is allowed on any connection. */
  async readModel(list: string, slot: number, name: string, onProgress?: (done: number, total: number) => void): Promise<{ item?: LibraryItem; error?: string }> {
    if (!this.tree) return { error: t("editor.msg.notConnected") };
    let out: { item?: LibraryItem; error?: string } = {};
    const ran = await this.#exclusive(async () => {
      try {
        out = { item: (await this.#api.downloadModel(list, slot, name, onProgress)) ?? t3k.addDemoPedalModel(name) };
      } catch (e) {
        out = { error: e instanceof Error ? e.message : String(e) };
      }
    });
    return ran ? out : { error: t("editor.msg.busy") };
  }

  /**
   * Delete what the dialog names, one at a time, stopping at the first failure. If the active preset is among them it goes
   * last, and the next preset (else the previous one) is selected instead.
   */
  async confirmDelete(): Promise<boolean> {
    const d = this.deleteDialog;
    const tree = this.tree;
    this.deleteDialog = null;
    if (!d || !tree) return false;
    const active = currentPreset(tree);
    const names = presetSlots(tree).map((p) => p.name);
    const doomed = (d.many ?? [{ slot: d.slot, name: d.name }])
      .filter((p) => names[p.slot] === p.name) // still where it was when asked
      .sort((a, b) => Number(a.name === active) - Number(b.name === active));
    const stays = (n: string) => !!n && !doomed.some((p) => p.name === n);
    const at = names.indexOf(active);
    let done = 0;
    let activeGone = false;
    await this.#exclusive(async () => {
      try {
        for (const p of doomed) {
          this.#applyChanges(await this.#api.deletePreset(p.slot));
          this.#setStompHidden(p.name, []);
          done++;
          activeGone ||= p.name === active;
        }
      } catch (e) {
        this.writeError = e instanceof Error ? e.message : String(e);
      }
    });
    if (done) this.notice = d.many ? tn("editor.msg.deletedMany", done) : t("editor.msg.deleted", { name: d.name });
    const neighbour = activeGone ? (names.slice(at + 1).find(stays) ?? names.slice(0, at).reverse().find(stays)) : undefined;
    if (neighbour) {
      this.dirty = false; // the edits belonged to the preset that was just deleted
      this.#resetHistory();
      await this.selectPreset(neighbour);
    }
    return done > 0 && done === doomed.length;
  }

  /** Point Live knob `n` (1-4) at a parameter ("" resets it to the default mapping). Simulator only: the storage is a guess. */
  async assignKnob(n: number, target: string) {
    if (!this.requireEditing("assign knobs")) return;
    const ctl = KNOB_CONTROLLERS[n - 1];
    const blocked = hardwareBlock(this.source, "knobAssign", ctl);
    if (blocked) { this.notice = blocked; return; }
    if (!ctl || !this.tree) return;
    await this.#exclusive(async () => {
      try {
        this.#applyChanges(await this.#api.assignKnob(ctl, target));
        this.dirty = true;
        this.#undo.unrecorded();
      } catch (e) {
        this.writeError = e instanceof Error ? e.message : String(e);
      }
    });
  }

  /** Point a controller's link at a parameter so MIDI CC `link.cc` drives it ("" target clears the link). Simulator only: no write to the pedal's controllers has been tried. */
  async assignController(ctl: string, link: api.ControllerLink) {
    if (!this.requireEditing("assign controllers")) return;
    const blocked = hardwareBlock(this.source, "controllerAssign", ctl);
    if (blocked) { this.notice = blocked; return; }
    if (!this.tree) return;
    await this.#exclusive(async () => {
      try {
        this.#applyChanges(await this.#api.assignController(ctl, link));
        this.dirty = true;
        this.#undo.unrecorded();
      } catch (e) {
        this.writeError = e instanceof Error ? e.message : String(e);
      }
    });
  }

  /** Swap two presets' slots (two moves); an Empty slot may be one of them. */
  async swapPreset(a: number, b: number) {
    if (!this.requireEditing("reorder presets")) return;
    if (!this.tree || a === b) return;
    const blocked = hardwareBlock(this.source, "presetMove");
    if (blocked) { this.notice = blocked; return; }
    if (!(await this.confirmDiscard("reorder"))) return;
    await this.#exclusive(async () => {
      try {
        this.#applyChanges(await this.#api.swapPresets(a, b));
        this.dirty = false;
      } catch (e) {
        this.writeError = e instanceof Error ? e.message : String(e);
      }
    });
  }

  /** What the MIDI test screen sent and what the pedal did, newest first. Not remembered. */
  midiLog = $state<{ sent: string; note: string }[]>([]);

  /** Send a MIDI test message (channel 1-16). Simulator only; changes are applied like any other. */
  async sendMidi(kind: "pc" | "cc", channel: number, number: number, value = 0) {
    if (!this.requireEditing("send MIDI")) return;
    const blocked = hardwareBlock(this.source, "midiSend");
    if (blocked) { this.notice = blocked; return; }
    const sent = kind === "pc" ? `PC ${number} on channel ${channel}` : `CC ${number} = ${value} on channel ${channel}`;
    await this.#exclusive(async () => {
      try {
        const r = await this.#api.sendMidi(kind, channel, number, value);
        this.#applyChanges(r.changes);
        if (r.changes.some((c) => affectsPreset(c.path))) {
          const switched = r.changes.some((c) => c.path === "root\\app\\preset");
          this.dirty = !switched;
          if (switched) this.#resetHistory(); else this.#undo.unrecorded();
        }
        this.midiLog = [{ sent, note: r.note }, ...this.midiLog].slice(0, 20);
      } catch (e) {
        this.writeError = e instanceof Error ? e.message : String(e);
      }
    });
  }

  /** Reorder presets (confirmed on a pedal, including into an Empty slot). */
  async movePreset(from: number, to: number) {
    if (!this.requireEditing("reorder presets")) return;
    const tree = this.tree;
    if (!tree || from === to) return;
    const blocked = hardwareBlock(this.source, "presetMove");
    if (blocked) { this.notice = blocked; return; }
    if (!(await this.confirmDiscard("reorder"))) return;
    await this.#exclusive(async () => {
      try {
        this.#applyChanges(await this.#api.movePreset(from, to));
        this.dirty = false;
      } catch (e) {
        this.writeError = e instanceof Error ? e.message : String(e);
      }
    });
  }

  // ---- Library of snapshots, preset files and backups (library.svelte.ts) ----
  // Shared by every pedal (it is kept on this computer, not on a pedal) and always acts on the pedal on screen.
  /** Preset level matching (levelmatch.svelte.ts); acts on the pedal on screen. */
  static readonly #sharedLevels = new LevelMatch({
    tree: () => store.tree, source: () => store.source, dirty: () => store.dirty,
    requireEditing: () => store.requireEditing("save presets"),
    markClean: () => { store.dirty = false; store.#resetHistory(); },
    exclusive: (fn) => store.#exclusive(fn),
    applyChanges: (c) => store.#applyChanges(c),
  });
  readonly levels = AppStore.#sharedLevels;
  static readonly #sharedLibrary = new SnapshotLibrary({
    tree: () => store.tree, version: () => store.version, deviceName: () => store.name,
    setNotice: (t) => { store.notice = t; }, setWriteError: (t) => { store.writeError = t; },
    dirty: () => store.dirty,
    markClean: () => { store.dirty = false; store.#resetHistory(); },
    currentSnapshot: (n) => store.currentSnapshot(n),
    selectPreset: (n) => store.selectPreset(n),
    importAsNew: (snap) => store.importAsNew(snap),
    exclusive: (fn) => { const s = store; return s.#exclusive(() => api.inUnit(s.unit, fn)); },
    applyChanges: (c) => store.#applyChanges(c),
  });
  readonly #library = AppStore.#sharedLibrary;
  replaceLibrary(items: LibraryEntry[]) { return this.#library.replaceEntries(items); }
  get library() { return this.#library.entries; }
  set library(v) { this.#library.entries = v; }
  get libraryError() { return this.#library.error; }
  set libraryError(v) { this.#library.error = v; }
  get libraryLimit() { return this.#library.limit; }
  get backup() { return this.#library.backup; }
  set backup(v) { this.#library.backup = v; }
  saveToLibrary(name?: string) { return this.#library.saveCurrent(name); }
  addToLibrary(snaps: Snapshot[]) { return this.#library.add(snaps); }
  removeFromLibrary(id: string) { this.#library.remove(id); }
  clearLibrary() { this.#library.clear(); }
  setLibraryNote(id: string, note: string) { this.#library.setNote(id, note); }
  exportSnapshot(snap: Snapshot) { return this.#library.exportSnapshot(snap); }
  exportPreset(name: string) { return this.#library.exportPreset(name); }
  importPresetFiles(files: { name: string; text: () => Promise<string> }[]) { return this.#library.importPresetFiles(files); }
  cancelBackup() { this.#library.cancelBackup(); }
  backupAll() { return this.#library.backupAll(); }
  exportPresets(names: string[]) { return this.#library.exportPresets(names); }
  exportBackup() { return this.#library.exportBackup(); }

  // ---- Effect templates (templates.svelte.ts) ----
  // Shared by every pedal, like the library; acts on the pedal on screen.
  static readonly #sharedTemplates = new Templates({
    tree: () => store.tree, version: () => store.version, source: () => store.source, editing: () => store.editing,
    setNotice: (t) => { store.notice = t; },
    requireEditing: (what) => store.requireEditing(what),
    addBlock: (slot, entry, wire) => store.addBlock(slot, entry, wire),
    recall: (entry, target) => store.#undo.recallTemplate(entry, target),
  });
  readonly #templates = AppStore.#sharedTemplates;
  replaceTemplates(items: TemplateEntry[]) { return this.#templates.replaceEntries(items); }
  get templates() { return this.#templates.entries; }
  set templates(v) { this.#templates.entries = v; }
  get templateError() { return this.#templates.error; }
  set templateError(v) { this.#templates.error = v; }
  get templateLimit() { return this.#templates.limit; }
  saveTemplate(path: string, name: string, includePower = false) { return this.#templates.save(path, name, includePower); }
  addTemplates(items: BlockTemplate[]) { return this.#templates.add(items); }
  deleteTemplate(id: string) { this.#templates.delete(id); }
  renameTemplate(id: string, name: string) { this.#templates.rename(id, name); }
  exportTemplate(t: BlockTemplate) { return this.#templates.export(t); }
  templateBlocked() { return this.#templates.blocked(); }
  /** Reset one EQ band: just its gain to 0 dB, or the whole band to its defaults. One undo step (not for the device-wide Global EQ). */
  async resetEqBand(base: string, index: number, what: BandReset): Promise<boolean> {
    const tree = this.tree;
    if (!tree || !this.requireEditing(what === "gain" ? "reset the band's gain" : "reset the band")) return false;
    const changes = bandResetChanges(tree, base, index, what);
    if (!changes.length) { this.notice = what === "gain" ? t("editor.msg.bandNoGain", { n: index + 1 }) : t("editor.msg.bandDefaults", { n: index + 1 }); return true; }
    const label = what === "gain" ? t("editor.undo.resetGain", { n: index + 1 }) : t("editor.undo.resetBand", { n: index + 1 });
    const ok = await this.#undo.applyGroup(label, changes, affectsPreset(changes[0].path));
    this.notice = t(ok ? (what === "gain" ? "editor.msg.resetGainOk" : "editor.msg.resetBandOk") : what === "gain" ? "editor.msg.resetGainStopped" : "editor.msg.resetBandStopped", { n: index + 1 });
    return ok;
  }
  recallTemplate(entry: TemplateEntry, target: string) { return this.#undo.recallTemplate(entry, target); }
  placeTemplate(entry: TemplateEntry, slot: number, wire?: number) { return this.#templates.place(entry, slot, wire); }

  // ---- Setlists (setlists.svelte.ts) ----
  readonly #setlists = new Setlists({
    tree: () => this.tree, storageKey: () => setlistsKey(this.unitKey, this.name),
    setNotice: (t) => { this.notice = t; },
    selectPreset: (n) => this.selectPreset(n),
    selectRig: (rig) => this.#selectRig(rig),
  });
  /** A song's presets on the other pedals: each connected one switches (side by side); a pedal that is not
   *  connected or lacks the preset is skipped, and the screen says so. */
  async #selectRig(rig: RigPreset[]) {
    await Promise.all(rig.map(async (r) => {
      const p = pedals.list.find((q) => q !== this && q.tree && pedalKey(q) === r.key);
      if (!p) { store.notice = t("library.rigNotConnected", { pedal: r.name || r.key, preset: r.preset }); return; }
      if (!presetListOf(p.tree!).some((x) => x.name === r.preset)) { store.notice = t("library.rigNoPreset", { pedal: pedals.label(p), preset: r.preset }); return; }
      await p.selectPreset(r.preset);
    }));
  }
  /** Choose (or clear, with null) the preset `pedal` plays with a song of this pedal's setlist. */
  setSetlistRig(id: string, index: number, pedal: AppStore, preset: string | null) { this.#setlists.setRig(id, index, { key: pedalKey(pedal), name: pedals.label(pedal) }, preset); }
  collectSetlistPdfs(lists: Setlist[]) { return this.#setlists.collectPdfs(lists); }
  restoreSetlists(lists: Setlist[], pdfs: Map<SetlistItem, IncomingPdf>) { this.#setlists.restoreLists(lists, pdfs); }
  get setlists() { return this.#setlists.state; }
  set setlists(v) { this.#setlists.state = v; }
  get activeSetlist() { return this.#setlists.active; }
  createSetlist(name: string) { return this.#setlists.create(name); }
  deleteSetlist(id: string) { this.#setlists.delete(id); }
  renameSetlist(id: string, name: string) { this.#setlists.rename(id, name); }
  setActiveSetlist(id: string | null) { this.#setlists.setActive(id); }
  addToSetlist(id: string, preset: string, song = "") { this.#setlists.add(id, preset, song); }
  setSetlistSong(id: string, index: number, song: string) { this.#setlists.setSong(id, index, song); }
  removeFromSetlist(id: string, index: number) { this.#setlists.remove(id, index); }
  moveInSetlist(id: string, from: number, to: number) { this.#setlists.move(id, from, to); }
  setSetlistNote(id: string, index: number, note: string) { this.#setlists.setNote(id, index, note); }
  attachSetlistPdf(id: string, index: number, file: File) { return this.#setlists.attachPdf(id, index, file); }
  removeSetlistPdf(id: string, index: number) { this.#setlists.removePdf(id, index); }
  stepSetlist(dir: -1 | 1) { return this.#setlists.step(dir); }
  /** Run a setlist action from a MIDI bridge rule (`setlist:next`, `setlist:song=3`…); `value` is the program for `setlist:programSong`. */
  runSetlistAction(target: string, value = 0) { return this.#setlists.runMidiAction(target, value); }
  exportSetlists(ids?: string[]) { return this.#setlists.exportFile(ids); }
  importSetlists(text: string) { return this.#setlists.importText(text); }

  dismissWriteError() {
    this.writeError = "";
  }

  /** Is a write for this path still unconfirmed? */
  isPending(path: string) {
    return this.#pending.has(path);
  }

  /**
   * Optimistically set a parameter and send it to the device, coalescing rapid calls
   * (at most one write per WRITE_INTERVAL_MS per node; the final value is always sent).
   * `quiet` is for a change from the MIDI bridge: not an edit of the preset, so no "edited" mark and no undo step.
   */
  setValue(path: string, value: unknown, quiet = false) {
    const tree = this.tree;
    const node = tree?.get(path);
    if (!tree || !node || !isEditable(node) || !(this.editing || LOCK_EXEMPT.has(path) || path === this.#liveExempt)) return;
    const blocked = hardwareBlock(this.source, "value", path);
    if (blocked) { this.notice = blocked; return; }
    let v: unknown;
    try {
      v = validateWrite(tree, path, value);
    } catch (e) {
      this.writeError = e instanceof Error ? e.message : String(e);
      return;
    }
    let p = this.#pending.get(path);
    if (!p) {
      p = { latest: v, confirmed: node.value, origin: node.value, inflight: false, quiet };
      this.#pending.set(path, p);
    }
    p.latest = v;
    if (!quiet) p.quiet = false; // an edit by hand in the same burst is still an edit
    p.live = path === this.#liveExempt;
    this.#showValue(tree, path, v);
    this.#schedule(tree, path, p);
  }

  #showValue(tree: Tree, path: string, v: unknown) {
    if (tree.apply([{ path, value: v }])) this.rev++;
  }

  #schedule(tree: Tree, path: string, p: Pending) {
    if (p.inflight || p.timer) return;
    const wait = Math.max(0, (this.#lastSent.get(path) ?? 0) + WRITE_INTERVAL_MS - Date.now());
    if (wait === 0) void this.#send(tree, path, p);
    else p.timer = setTimeout(() => { p.timer = undefined; void this.#send(tree, path, p); }, wait);
  }

  async #send(tree: Tree, path: string, p: Pending) {
    const sent = p.latest;
    p.inflight = true;
    await this.#lock;
    this.#lastSent.set(path, Date.now());
    try {
      const reply = await (p.live ? this.#api.writeLiveBlock(path, sent) : this.#api.writeValue(path, sent));
      if (this.tree !== tree || this.#pending.get(path) !== p) return; // disconnected or reset
      const [written, ...attached] = reply;
      // Changes the pedal volunteered in the reply (e.g. a block toggled by hand) are reported once, so apply them
      // now whichever branch this write takes below, or they are lost.
      if (attached.length) this.#applyChanges(attached);
      p.inflight = false;
      p.confirmed = written.value;
      if (affectsPreset(path) && !p.quiet) this.dirty = true;
      if (JSON.stringify(p.latest) !== JSON.stringify(sent)) return this.#schedule(tree, path, p);
      this.#pending.delete(path);
      this.#showValue(tree, path, written.value); // the device's answer wins
      if (affectsPreset(path) && !p.quiet && !this.#undo.replaying) { this.history.record(path, p.origin, written.value, pathLabel(tree, path)); this.#undo.recorded(); }
      this.#notifyIdle();
    } catch (e) {
      if (this.tree !== tree || this.#pending.get(path) !== p) return;
      if (p.timer) clearTimeout(p.timer);
      this.#pending.delete(path);
      this.#showValue(tree, path, p.confirmed);
      this.writeError = e instanceof Error ? e.message : String(e);
      this.#notifyIdle();
    }
  }

  /** Forget queued writes (on disconnect). */
  #clearPending() {
    for (const p of this.#pending.values()) if (p.timer) clearTimeout(p.timer);
    this.#pending.clear();
    this.#lastSent.clear();
    this.#missed.clear();
    this.#notifyIdle();
  }

  #startPolling() {
    this.#stopPolling();
    this.#timer = setInterval(() => void this.#poll(), POLL_MS);
    // Polling pauses while the window is hidden; read at once when it comes back.
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", this.#onVisible);
  }
  #stopPolling() {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = undefined;
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", this.#onVisible);
  }
  /**
   * Apply values a background read found. The reply describes the device as of the request, so values for anything
   * written since are dropped (they would roll a fresh edit back). The pedal reports each change once, so what cannot
   * be applied while a preset/chain operation runs is kept for the next read.
   */
  applyPolled(fetched: { path: string; value: unknown }[], started: number) {
    for (const c of fetched) this.#missed.set(c.path, c.value);
    if (this.busy || this.#lastExclusiveEnd >= started) return;
    const batch = [...this.#missed].map(([path, value]) => ({ path, value }));
    this.#missed.clear();
    const changes = batch.filter((c) => !this.#pending.has(c.path) && (this.#lastSent.get(c.path) ?? 0) < started);
    if (this.tree?.apply(changes)) this.rev++;
  }
  #onVisible = () => { if (!document.hidden) void this.#poll(); };
  async #poll() {
    // The tuner view polls the pedal itself; skip the big `root\\app` read so it can't delay it.
    if (this.#busy || !this.tree || this.view === "tuner" || this.view === "live") return;
    if (typeof document !== "undefined" && document.hidden) return; // nobody is looking: leave the link alone
    this.#busy = true;
    const started = Date.now();
    try {
      const fetched = await this.#api.refresh();
      this.applyPolled(fetched, started);
    } catch (e) {
      this.error = t("editor.msg.lostConnection", { why: e instanceof Error ? e.message : String(e) });
      await this.disconnect();
    } finally {
      this.#busy = false;
    }
  }
}

/** How a setlist names a pedal: its unit key (stable across connections), else its slot. */
export const pedalKey = (p: AppStore) => p.unitKey ?? `slot.${p.unit}`;

/** Most pedals open at once (the backend's `MAX_UNITS`). */
export const MAX_PEDALS = 8;
const UNIT_IDS = "abcdefgh".split("").slice(0, MAX_PEDALS);

/** Every pedal the app has a slot for, and which one is on screen. */
class Pedals {
  list = $state.raw<AppStore[]>([]);
  active = $state(DEFAULT_UNIT);
  /** The pedal that was on screen before this one, where Back on a connect screen returns to. */
  #previous: string | null = null;
  get(unit: string): AppStore | undefined { return this.list.find((p) => p.unit === unit); }
  get canAdd() { return this.list.length < MAX_PEDALS; }
  /** A slot for another pedal, put on screen (its connect screen shows until it is connected). Takes the lowest free
   *  slot, so a removed pedal 1 comes back first. */
  add(): AppStore | null {
    const unit = UNIT_IDS.find((u) => !this.get(u));
    if (!unit) return null;
    const p = new AppStore(unit);
    this.list = [...this.list, p].sort((x, y) => x.unit.localeCompare(y.unit));
    this.activate(unit);
    return p;
  }
  /** Put a pedal on screen. Its own state comes back as it was; the app-wide preferences are read again. */
  activate(unit: string) {
    const p = this.get(unit);
    if (!p || unit === this.active) return;
    // A preset operation (a backup, a template recall) runs against the pedal on screen: let it finish first.
    if (store.busy) { store.notice = t("chrome.pedals.busy"); return; }
    this.#previous = this.active;
    store = p;
    this.active = unit;
    p.reloadPrefs();
  }
  /** Where Back on the connect screen of the pedal on screen goes: the pedal shown before it (else another), or null
   *  when this is the only pedal. */
  get backTo(): AppStore | null {
    if (this.list.length < 2) return null;
    const prev = this.#previous && this.#previous !== this.active ? this.get(this.#previous) : undefined;
    return prev ?? this.list.find((p) => p !== store) ?? null;
  }
  /** Back from the connect screen of the pedal on screen: show `backTo`, and drop the slot when it never had a pedal
   *  (Add another pedal, then changed one's mind). A slot that lost its pedal stays, to reconnect from the menu. */
  async back() {
    const to = this.backTo;
    const from = store;
    if (!to || from.tree || from.status === "connecting") return;
    this.activate(to.unit);
    if (!from.wasConnected) await this.remove(from.unit);
  }
  /** Remove a pedal: disconnects it and drops its slot. Any pedal can go while another stays open; the last one is
   *  disconnected from its own screen instead. Unsaved edits are shown on that pedal's screen and asked about first. */
  async remove(unit: string): Promise<boolean> {
    const p = this.get(unit);
    if (!p || this.list.length < 2) return false;
    if (p.dirty && unit !== this.active) this.activate(unit);
    if (store.busy) { store.notice = t("chrome.pedals.busy"); return false; }
    if (!(await p.confirmDiscard("disconnect"))) return false;
    if (unit === this.active) this.activate(this.list.find((x) => x !== p)!.unit);
    await p.disconnect();
    this.list = this.list.filter((x) => x !== p);
    return true;
  }
  /** What to call a pedal: its nickname, else its name, else its slot. Two pedals that would read the same (two
   *  units of one model with no nickname) also get their number. */
  label(p: AppStore): string {
    const n = UNIT_IDS.indexOf(p.unit) + 1;
    const base = (q: AppStore) => q.nickname || (q.tree ? q.name : "");
    const name = base(p);
    if (!name) return t("chrome.pedals.slot", { n });
    return this.list.some((q) => q !== p && base(q) === name) ? t("chrome.pedals.numbered", { name, n }) : name;
  }
}
export const pedals = new Pedals();
/** The pedal on screen. Reassigned by `pedals.activate`; the app re-mounts its views when that happens. */
export let store = new AppStore(DEFAULT_UNIT);
pedals.list = [store];
api.setScreenUnit(() => pedals.active);
