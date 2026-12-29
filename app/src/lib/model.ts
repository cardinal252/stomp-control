// Pure data model over the device's node tree. No UI, no I/O: easy to unit test.

export type Meta = Record<string, any>;
export interface RawNode { path: string; meta: Meta }
export interface ValueChange { path: string; value: unknown }

export interface Node {
  path: string;
  name: string;
  desc: string;
  type: string;
  itemType: string;
  value: any;
  meta: Meta;
}

export class Tree {
  readonly nodes = new Map<string, Node>();
  readonly kids = new Map<string, string[]>();

  constructor(raw: RawNode[]) {
    for (const { path, meta } of raw) {
      const name = path.slice(path.lastIndexOf("\\") + 1);
      this.nodes.set(path, {
        path, name, desc: meta.desc ?? name, type: meta.type ?? "", itemType: meta.item_type ?? "",
        value: meta.value, meta,
      });
      const cut = path.lastIndexOf("\\");
      if (cut > 0) {
        const parent = path.slice(0, cut);
        const list = this.kids.get(parent);
        if (list) list.push(path); else this.kids.set(parent, [path]);
      }
    }
  }

  get(path: string): Node | undefined { return this.nodes.get(path); }
  children(path: string): Node[] { return (this.kids.get(path) ?? []).map((p) => this.nodes.get(p)!); }

  /** Apply value changes in place; returns how many nodes actually changed. */
  apply(changes: ValueChange[]): number {
    let n = 0;
    for (const c of changes) {
      const node = this.nodes.get(c.path);
      if (node && JSON.stringify(node.value) !== JSON.stringify(c.value)) { node.value = c.value; n++; }
    }
    return n;
  }
}

export interface Slot { index: number; path: string | null; node?: Node }

/**
 * Units without a router (the AMP Station, the original StompStation) have their effects as `hfolder` items directly
 * under `root\\app`, in signal order, and `output` (the master) last. Those effects, without the master, in tree order;
 * empty when the unit has a router (the PRO) or no such folders.
 */
export function fixedBlocks(tree: Tree): string[] {
  if (tree.get("root\\app\\router")) return [];
  return tree.children("root\\app").filter((n) => n.type === "item" && n.itemType === "hfolder" && n.name !== "output").map((n) => n.path);
}

/** True for a unit whose chain is fixed (no router): effects can be edited and switched, never moved, added or removed. */
export const hasFixedChain = (tree: Tree | null | undefined): boolean => !!tree && fixedBlocks(tree).length > 0;

/** The signal chain: even entries of the router list; "" is an empty slot. Without a router, the fixed effects in order. */
export function chainSlots(tree: Tree): Slot[] {
  const router = tree.get("root\\app\\router")?.value;
  if (!router) return fixedBlocks(tree).map((path, index) => ({ index, path, node: tree.get(path) }));
  const flat: string[] = Array.isArray(router) && Array.isArray(router[0]) ? router[0] : [];
  const slots: Slot[] = [];
  for (let i = 0; i < flat.length; i += 2) {
    const path = flat[i] || null;
    slots.push({ index: slots.length, path, node: path ? tree.get(path) : undefined });
  }
  return slots;
}

export function isBlockOn(tree: Tree, blockPath: string): boolean | null {
  const v = tree.get(`${blockPath}\\on_off`)?.value;
  return v === "ON" ? true : v === "OFF" ? false : null;
}

export function presetList(tree: Tree): { index: number; name: string }[] {
  const v = tree.get("root\\presets")?.value;
  return (Array.isArray(v) ? v : []).map((name: string, index: number) => ({ index, name })).filter((p) => p.name);
}

/** Every preset slot in order, empty ones with an empty name (the pedal has 60). */
export function presetSlots(tree: Tree): { index: number; name: string }[] {
  const v = tree.get("root\\presets")?.value;
  return (Array.isArray(v) ? v : []).map((name: unknown, index: number) => ({ index, name: typeof name === "string" ? name : "" }));
}

export function currentPreset(tree: Tree): string { return String(tree.get("root\\app\\preset")?.value ?? ""); }

/**
 * How many footswitches the connected unit has, which decides whether presets are grouped in banks.
 * The PRO has three (banks of A, B, C); the Core has one, so there are no banks. It is read from the
 * unit's name (`root\\sys\\_name`); a name that is missing or not recognised counts as three, the
 * layout this app was built and measured on. The Core's real name has not been seen.
 */
export function footswitchCount(tree: Tree | null | undefined): 1 | 3 {
  const name = String(tree?.get("root\\sys\\_name")?.value ?? "");
  if (/\bpro\b/i.test(name)) return 3;
  // The Core by name. The AMP Station (the original StompStation) has one switch that is either bypass or A/B: its
  // tree has `settings\footswitch` with a preset A and B (user report, firmware 2.5.1), which the PRO does not have.
  if (/\bcore\b/i.test(name) || /\bamp station\b/i.test(name)) return 1;
  return tree?.get("root\\settings\\footswitch\\footswitch\\slot_a") ? 1 : 3;
}

/** Is this a StompStation Core (by its name)? The firmware check uses it to pick the Core's download page. */
export function isCoreUnit(tree: Tree | null | undefined): boolean {
  const name = String(tree?.get("root\\sys\\_name")?.value ?? "");
  return /\bcore\b/i.test(name) && !/\bpro\b/i.test(name);
}

/**
 * Which vendor firmware page fits this unit: the PRO's or the Core's, or null for any other unit (the AMP Station,
 * the original StompStation), whose firmware the app does not know. A unit with no name counts as a PRO unless it has
 * no router (the AMP Station's layout), as before.
 */
export function firmwareFamily(tree: Tree | null | undefined): "pro" | "core" | null {
  if (isCoreUnit(tree)) return "core";
  const name = String(tree?.get("root\\sys\\_name")?.value ?? "").trim();
  if (/\bpro\b/i.test(name)) return "pro";
  return name || hasFixedChain(tree) ? null : "pro";
}

/** Label for a preset slot: 01A (bank 1, switch A) with three footswitches, plain 01 with one. */
export function presetLabel(index: number, per: 1 | 3 = 3): string {
  if (per === 1) return String(index + 1).padStart(2, "0");
  return `${String(Math.floor(index / 3) + 1).padStart(2, "0")}${"ABC"[index % 3]}`;
}

export function formatFloat(node: Node): string {
  const v = Number(node.value);
  if (!Number.isFinite(v)) return "–";
  const dec = typeof node.meta.decimals === "number" && node.meta.decimals >= 0
    ? node.meta.decimals : Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2;
  const unit = node.meta.unit ? ` ${node.meta.unit}` : "";
  return `${v.toFixed(dec)}${unit}`;
}

/** 0..1 slider position honouring the device's `shape` curve (0.5 = linear). */
export function sliderPos(node: Node): number {
  const { min = 0, max = 1, shape = 0.5, inv = 0 } = node.meta;
  const span = max - min;
  if (!span) return 0;
  let t = (Number(node.value) - min) / span;
  t = Math.min(1, Math.max(0, t));
  if (Math.abs(shape - 0.5) > 0.01 && shape > 0 && shape < 1) {
    // curve exponent: shape<0.5 → log-like, >0.5 → anti-log; chosen so shape=0.5 → 1 (linear)
    t = Math.pow(t, Math.log(0.5) / Math.log(shape));
  }
  return inv ? 1 - t : t;
}

/** Inverse of [`sliderPos`]: the value for a 0..1 slider position, clamped to min..max. */
export function valueFromPos(node: Pick<Node, "meta">, pos: number, round = true): number {
  const { min = 0, max = 1, shape = 0.5, inv = 0 } = node.meta;
  let t = Math.min(1, Math.max(0, Number.isFinite(pos) ? pos : 0));
  if (inv) t = 1 - t;
  if (Math.abs(shape - 0.5) > 0.01 && shape > 0 && shape < 1) {
    t = Math.pow(t, Math.log(shape) / Math.log(0.5));
  }
  let v = min + t * (max - min);
  if (round) {
    const dec = typeof node.meta.decimals === "number" && node.meta.decimals >= 0 ? node.meta.decimals : 3;
    v = Number(v.toFixed(Math.min(dec, 6)));
  }
  return Math.min(Math.max(min, max), Math.max(Math.min(min, max), v));
}

/** Paths the app never writes (mirrors `stomp_core::is_protected_path`). */
export function isProtectedPath(path: string): boolean {
  const p = path.toLowerCase();
  return ["root\\sys", "root\\presets"].some((b) => p === b || p.startsWith(b + "\\"));
}

/** Whether the UI offers an editor for this node (floats and enums only). */
export const isReadOnlyNode = (node: Node) => node.name.startsWith("_") || node.path.toLowerCase() === "root\\settings\\tuner\\tuner\\lvl";

export function isEditable(node: Node): boolean {
  return (node.type === "float" || node.type === "enum") && !isReadOnlyNode(node) && !isProtectedPath(node.path);
}

/** Client-side mirror of `Tree::validate_write`; returns the value to send or throws. */
export function validateWrite(tree: Tree, path: string, value: unknown): unknown {
  const node = tree.get(path);
  if (!node) throw new Error(`node not found: ${path}`);
  if (node.type === "item" && node.meta.item_type === "color" && !isProtectedPath(path)) {
    if (typeof value !== "string" || !/^[0-9a-f]{6}$/i.test(value)) throw new Error(`${path}: a colour must be six hexadecimal digits`);
    return value;
  }
  if (!isEditable(node)) throw new Error(`${path}: not writable`);
  if (/^root\\settings\\misc\\ctl\d+\\(src|lrn|opt1_address)$/i.test(path)) { // a controller never set up holds leftover memory (mirror of Rust)
    const src = tree.get(path.replace(/[^\\]+$/, "src"));
    if (!src || !(src.meta.options as unknown[] | undefined)?.includes(src.value)) throw new Error(`${path}: this controller has not been set up, set it up in VoidX first`);
  }
  if (node.type === "float") {
    const x = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
    if (typeof x !== "number" || !Number.isFinite(x)) throw new Error(`${path}: not a finite number`);
    const { min = 0, max = 1 } = node.meta;
    if (x < min || x > max) throw new Error(`${path}: ${x} is outside ${min}..${max}`);
    return x;
  }
  const options: unknown[] = Array.isArray(node.meta.options) ? node.meta.options : [];
  if (typeof value !== "string" || !options.includes(value)) throw new Error(`${path}: not one of the allowed options`);
  return value;
}

/** Model/IR picker nodes: a `plist` whose `ref` is a list of names (not the preset itself, not protected). */
export function isModelPicker(node: Node): boolean {
  return node.type === "plist" && !!node.meta.ref && node.path !== "root\\app\\preset" && !isProtectedPath(node.path) && !isProtectedPath(node.meta.ref);
}

/** The selectable names of a picker's list, empty (unused) slots hidden. */
export function modelOptions(tree: Tree, node: Node): string[] {
  const list = tree.get(node.meta.ref)?.value;
  return (Array.isArray(list) ? list : []).filter((n): n is string => typeof n === "string" && n !== "");
}

/** Mirror of `Tree::validate_model_select`. */
export function validateModel(tree: Tree, path: string, name: unknown): string {
  const node = tree.get(path);
  if (!node) throw new Error(`node not found: ${path}`);
  if (!isModelPicker(node)) throw new Error(`${path}: not a model picker`);
  if (typeof name !== "string" || !modelOptions(tree, node).includes(name)) throw new Error(`${path}: unknown model`);
  return name;
}

/** The value of the `type` enum that switches a block to its parametric model (firmware 2.5.3: amp, drive, Dual Amp). */
export const PARAMETRIC_NAM = "Parametric NAM";

/**
 * Firmware 2.5.3 gives the amp, the drive and the Dual Amp (`nam2`) two model pickers, switched by a sibling `type`
 * enum (`NAM` or `Parametric NAM`): `model` for a NAM model and `pmodel` for a Parametric NAM one. Only the picker in
 * use is offered; the other would list a different set of models (on a pedal with no parametric models, none).
 */
export function hiddenByModelType(tree: Tree, node: Node): boolean {
  if (node.name !== "model" && node.name !== "pmodel") return false;
  const parent = node.path.slice(0, node.path.lastIndexOf("\\"));
  const type = tree.get(`${parent}\\type`);
  if (type?.type !== "enum" || !Array.isArray(type.meta.options) || !type.meta.options.includes(PARAMETRIC_NAM)) return false;
  return (type.value === PARAMETRIC_NAM) === (node.name === "model");
}

/**
 * Whether a model picker's part of its block is switched on. The second cab IR (`ir\\ir2\\ir`) and the Dual Amp
 * (`amp\\nam2\\model`) sit in a folder with its own `on_off`; the block's own on/off (bypass) does not count.
 */
export function pickerSwitchedOn(tree: Tree, path: string): boolean {
  const parts = path.split("\\");
  return parts.length < 5 || tree.get(`${parts.slice(0, -1).join("\\")}\\on_off`)?.value !== "OFF";
}

export type ParamGroup = { title: string; node?: Node; params: Node[]; groups: ParamGroup[] };

/** Build a renderable hierarchy for a block: folders become groups, others are parameters. */
export function blockParams(tree: Tree, path: string): ParamGroup {
  const build = (p: string): ParamGroup => {
    const node = tree.get(p);
    const g: ParamGroup = { title: node?.desc ?? "", node, params: [], groups: [] };
    for (const c of tree.children(p)) {
      if (c.name === "on_off" && p === path) continue; // shown in the header
      if (hiddenByModelType(tree, c)) continue;
      if (c.type === "item" && /folder|module/.test(c.itemType) && tree.children(c.path).length) g.groups.push(build(c.path));
      else if (["float", "enum", "item", "action", "plist"].includes(c.type)) g.params.push(c);
    }
    return g;
  };
  return build(path);
}
