// Setlist and screen actions a MIDI bridge rule can run instead of moving a parameter. A rule stores its action in `target`
// as `setlist:<name>` (or `setlist:song=N`, `setlist:list=N`); the Rust side checks the same names
// (`stomp_core::valid_action`) and only reports that one fired. Running it is the setlists' job (setlists.svelte.ts).

export const SETLIST_ACTIONS = ["next", "prev", "first", "last", "song", "list", "nextList", "prevList", "programSong"] as const;
export type SetlistAction = (typeof SETLIST_ACTIONS)[number];
/** Actions that carry a number, and its largest value (songs per setlist, setlists per pedal). */
export const NUMBERED: Partial<Record<SetlistAction, number>> = { song: 200, list: 50 };
/** What an action rule can listen for: a press. `programSong` always listens to every program change. */
export const ACTION_KINDS = ["cc", "note", "program"] as const;

/** Screen actions: they only change what the app shows on the pedal on screen, so nothing is written to a pedal.
 *  `liveToggle` goes into Live mode and back out; `next` cycles the editor, Live mode and the tuner; `notes` shows or
 *  hides the song's notes in Live mode. The chain ones go to the editor first: `chainGrid`, `chainFaces` and
 *  `chainToggle` pick the chain's view; `facesPrev`/`facesNext` move the Faces strip one block and `zoomIn`/`zoomOut`
 *  size its plates (from the grid, the first press only shows Faces). Stored as `view:<name>`, checked by
 *  `stomp_core::valid_action` too. */
export const VIEW_ACTIONS = ["live", "main", "liveToggle", "tuner", "notes", "next", "chainGrid", "chainFaces", "chainToggle", "facesPrev", "facesNext", "zoomIn", "zoomOut"] as const;
export type ViewAction = (typeof VIEW_ACTIONS)[number];

/** Chooses the amp's capture from a CC's value: 1-60 is the slot in the pedal's list, 61 the next capture and 62 the
 *  one before (empty slots skipped, round the ends). Listens for a CC only, at any value, not for a press. */
export const MODEL_AMP = "model:amp";
export const MODEL_SLOTS = 60, MODEL_NEXT = 61, MODEL_PREV = 62;

/** The capture a `model:amp` value chooses from `slots` (the pedal's list, "" for an empty slot), or null for none. */
export function pickedModel(slots: readonly string[], current: string, value: number): string | null {
  if (value >= 1 && value <= MODEL_SLOTS) return slots[value - 1] || null;
  if (value !== MODEL_NEXT && value !== MODEL_PREV) return null;
  const names = slots.filter(Boolean);
  if (!names.length) return null;
  const at = names.indexOf(current);
  if (value === MODEL_NEXT) return names[(at + 1) % names.length];
  return names[at <= 0 ? names.length - 1 : at - 1];
}

/** Recalls an effect template onto a block (a development feature: offered and run only with Development features on).
 *  Stored as `effect:<template id>@<block path>`, so renaming the template keeps the rule; listens for a press. Rust
 *  checks the same shape (`stomp_core::valid_action`). */
export const effectTarget = (id: string, block: string) => `effect:${id}@${block}`;
export function parseEffectAction(target: string): { id: string; block: string } | null {
  const m = /^effect:([A-Za-z0-9_-]{1,64})@(root\\app\\[A-Za-z0-9_]{1,64})$/.exec(target);
  return m ? { id: m[1], block: m[2] } : null;
}

export const isActionTarget = (target: string) => ["setlist:", "view:", "model:", "effect:"].some((p) => target.startsWith(p));

/** What an action rule can listen for, by its target. */
export const actionKinds = (target: string): readonly ("cc" | "note" | "program")[] => (target === MODEL_AMP ? ["cc"] : ACTION_KINDS);

/** The screen action in a rule's target, or null for anything else. */
export function parseViewAction(target: string): ViewAction | null {
  return VIEW_ACTIONS.find((a) => target === `view:${a}`) ?? null;
}
/** Whether a target is an action this app knows (a setlist step, a screen, the amp's capture or an effect template). */
export const isKnownAction = (target: string) => target === MODEL_AMP || parseAction(target) !== null || parseViewAction(target) !== null || parseEffectAction(target) !== null;

/** The action in a rule's target, or null when the target is a parameter (or an action this app does not know). */
export function parseAction(target: string): { action: SetlistAction; n: number | null } | null {
  const m = /^setlist:([A-Za-z]+)(?:=(\d{1,3}))?$/.exec(target);
  const action = SETLIST_ACTIONS.find((a) => a === m?.[1]);
  if (!m || !action) return null;
  const max = NUMBERED[action];
  if (max === undefined) return m[2] === undefined ? { action, n: null } : null;
  const n = Number(m[2]);
  return Number.isInteger(n) && n >= 1 && n <= max ? { action, n } : null;
}

/** The target for an action; a numbered one without a usable number gets 1. */
export function actionTarget(action: SetlistAction, n?: number | null): string {
  const max = NUMBERED[action];
  if (max === undefined) return `setlist:${action}`;
  const k = Number.isInteger(n) ? Math.min(max, Math.max(1, n as number)) : 1;
  return `setlist:${action}=${k}`;
}
