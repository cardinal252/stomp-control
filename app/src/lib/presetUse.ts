// Which presets use a model or IR, from what the pedal itself reports (firmware 2.5.3). Read-only.
import { footswitchCount, presetLabel, type Tree } from "./model";

/** The nodes that can carry `used`: a PRO on 2.5.3 puts it on `root\presets`, a Core on 1.0.8 on `root\app\preset`. */
export const USED_HOLDERS = ["root\\presets", "root\\app\\preset"] as const;

/** The pedal's `used` map (picker path to one name per preset slot), wherever the unit puts it; `null` if none. */
export function presetUseMap(tree: Tree | null | undefined): Record<string, unknown> | null {
  for (const path of USED_HOLDERS) {
    const used: unknown = tree?.get(path)?.meta.used;
    if (used && typeof used === "object" && !Array.isArray(used)) return used as Record<string, unknown>;
  }
  return null;
}

export interface PresetUse {
  /** Preset slot, from 0. */
  index: number;
  /** As the app numbers presets: 01A on a PRO, 01 on a one-footswitch unit. */
  label: string;
  name: string;
}

/**
 * The pedal reports `used` (PRO 2.5.3 on `root\presets`, Core 1.0.8 on `root\app\preset`): from a model picker's path (`root\app\amp\model`, `root\app\drive\model`,
 * `root\app\ir\ir`, `root\app\ir\ir2\ir`) to one name per preset slot, the model or IR that preset uses. For the pedal
 * list `listPath` (`root\nam_amp`, `root\nam_drive`, `root\ir_list`), the stored presets that use `model`, in slot
 * order, counted once even when both cab IRs use it. `null` when the unit does not report this for that list (older
 * firmware, the AMP Station), so the caller can show nothing rather than "used by none".
 */
export function presetsUsing(tree: Tree | null | undefined, listPath: string, model: string): PresetUse[] | null {
  const presets = tree?.get("root\\presets");
  const used = presetUseMap(tree);
  if (!tree || !presets || !used) return null;
  const names: unknown[] = Array.isArray(presets.value) ? presets.value : [];
  const slots = new Set<number>();
  let reported = false;
  for (const [picker, perPreset] of Object.entries(used)) {
    if (tree.get(picker)?.meta.ref !== listPath || !Array.isArray(perPreset)) continue;
    reported = true;
    perPreset.forEach((m, i) => { if (model && m === model) slots.add(i); });
  }
  if (!reported) return null;
  const per = footswitchCount(tree);
  return [...slots]
    .sort((a, b) => a - b)
    .flatMap((i) => (typeof names[i] === "string" && names[i] ? [{ index: i, label: presetLabel(i, per), name: names[i] as string }] : []));
}

/** "01A Clean, 02B Lead" for a tooltip or a prompt; at most `max` presets, then "…". */
export function presetUseList(uses: PresetUse[], max = 6): string {
  const shown = uses.slice(0, max).map((u) => `${u.label} ${u.name}`);
  return uses.length > max ? `${shown.join(", ")}, …` : shown.join(", ");
}

export interface MissingUse extends PresetUse {
  /** The name the preset uses, which the pedal's list no longer has. */
  model: string;
}

/**
 * The stored presets that name, in a picker choosing from `listPath`, something that list no longer has (seen on a
 * real PRO on 2.5.3: presets keep a deleted or renamed model's name). One entry per preset and name, in slot order;
 * `null` when the unit does not report `used` for that list.
 */
export function presetsWithMissing(tree: Tree | null | undefined, listPath: string): MissingUse[] | null {
  const presets = tree?.get("root\\presets");
  const used = presetUseMap(tree);
  if (!tree || !presets || !used) return null;
  const list = tree.get(listPath)?.value;
  const have = new Set((Array.isArray(list) ? list : []).filter((x): x is string => typeof x === "string" && x !== ""));
  const names: unknown[] = Array.isArray(presets.value) ? presets.value : [];
  const per = footswitchCount(tree);
  const seen = new Set<string>();
  const out: MissingUse[] = [];
  let reported = false;
  for (const [picker, perPreset] of Object.entries(used)) {
    if (tree.get(picker)?.meta.ref !== listPath || !Array.isArray(perPreset)) continue;
    reported = true;
    perPreset.forEach((m, i) => {
      const name = names[i];
      if (typeof m !== "string" || !m || have.has(m) || typeof name !== "string" || !name || seen.has(`${i}\n${m}`)) return;
      seen.add(`${i}\n${m}`);
      out.push({ index: i, label: presetLabel(i, per), name, model: m });
    });
  }
  return reported ? out.sort((a, b) => a.index - b.index || a.model.localeCompare(b.model)) : null;
}
