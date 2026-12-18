// Setlist actions a MIDI bridge rule can run instead of moving a parameter. A rule stores its action in `target`
// as `setlist:<name>` (or `setlist:song=N`, `setlist:list=N`); the Rust side checks the same names
// (`stomp_core::valid_action`) and only reports that one fired. Running it is the setlists' job (setlists.svelte.ts).

export const SETLIST_ACTIONS = ["next", "prev", "first", "last", "song", "list", "nextList", "prevList", "programSong"] as const;
export type SetlistAction = (typeof SETLIST_ACTIONS)[number];
/** Actions that carry a number, and its largest value (songs per setlist, setlists per pedal). */
export const NUMBERED: Partial<Record<SetlistAction, number>> = { song: 200, list: 50 };
/** What an action rule can listen for: a press. `programSong` always listens to every program change. */
export const ACTION_KINDS = ["cc", "note", "program"] as const;

export const isActionTarget = (target: string) => target.startsWith("setlist:");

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
