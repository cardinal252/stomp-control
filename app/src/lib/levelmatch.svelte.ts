// Preset level matching: selects each chosen preset, listens to the output meters while the same thing is played, then
// writes the presets' own Level and saves them. Simulator only until it has been tried on a pedal (docs/write-policy.md).
import * as api from "./api";
import { currentPreset, type Tree } from "./model";
import { hardwareBlock } from "./policy";
import { intervalFor } from "./meters.svelte";
import { LISTEN_MS, PRESET_LEVEL, isPlaying, suggest, takeOf, type Suggestion, type Take } from "./levelmatch";
import { t } from "./i18n.svelte";

export interface LevelHost {
  tree(): Tree | null;
  source(): string | null;
  dirty(): boolean;
  requireEditing(): boolean;
  markClean(): void;
  exclusive(fn: () => Promise<void>): Promise<boolean>;
  applyChanges(changes: { path: string; value: unknown }[]): void;
}
/** A Level change to make or that was made. */
export interface LevelChange { name: string; from: number; to: number }

const same = (a: unknown, b: number) => typeof a === "number" && Math.abs(a - b) < 0.05;
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class LevelMatch {
  takes = $state<Take[]>([]);
  /** What a run is doing now: `heard` is 0..1 of the listening done (measuring only). */
  progress = $state<{ kind: "measure" | "write"; name: string; done: number; total: number; heard: number } | null>(null);
  error = $state("");
  /** What the last write changed, so it can be put back. */
  written = $state<LevelChange[]>([]);
  #tree: Tree | null = null; // the connection the takes belong to
  #stop = false;
  #skip = false;
  #host: LevelHost;
  constructor(host: LevelHost) { this.#host = host; }

  /** Why nothing can be measured or written on this connection, or null. */
  get blocked(): string | null { return hardwareBlock(this.#host.source(), "levelMatch"); }
  stop() { this.#stop = true; }
  skip() { this.#skip = true; }
  /** Forget results from another pedal or an earlier connection. */
  sync() {
    if (this.progress || this.#host.tree() === this.#tree) return;
    this.#tree = this.#host.tree();
    this.takes = [];
    this.written = [];
    this.error = "";
  }
  suggestions(reference: string): Suggestion[] {
    const meta = this.#host.tree()?.get(PRESET_LEVEL)?.meta;
    return suggest(this.takes, reference, { min: Number(meta?.min ?? -20), max: Number(meta?.max ?? 20) });
  }

  /** Shared by both runs: the checks before, one operation at a time, and back to the preset that was loaded. */
  async #run(work: (tree: Tree) => Promise<void>): Promise<void> {
    const h = this.#host, tree = h.tree();
    if (!tree || this.progress) return;
    this.error = this.blocked ?? "";
    if (this.error) return;
    if (h.dirty()) { this.error = t("library.lv.dirty"); return; }
    this.sync();
    this.#stop = this.#skip = false;
    const original = currentPreset(tree);
    const ran = await h.exclusive(async () => {
      let failed = false;
      try { await work(tree); } catch (e) { this.error = msg(e); failed = true; }
      // After a failure load it even if it is the one on screen: that drops a Level written but not saved.
      try { if (h.tree() === tree && original) await this.#select(tree, original, failed); } catch (e) { this.error ||= msg(e); }
      if (h.tree() === tree) h.markClean();
      this.progress = null;
    });
    if (!ran) this.error = t("library.backupBusy");
  }
  /** Calls go to the pedal on screen, so stop as soon as that is another one (or none). */
  #check(tree: Tree) { if (this.#host.tree() !== tree) throw new Error(t("library.lv.changedPedal")); }
  async #select(tree: Tree, name: string, reload = false) {
    this.#check(tree);
    if (reload || currentPreset(tree) !== name) {
      const changes = await api.selectPreset(name);
      this.#check(tree);
      this.#host.applyChanges(changes);
    }
  }

  /** Listen to each preset in turn. A take is kept as soon as it is complete; Skip leaves one out, Stop ends the run. */
  measure(names: string[]): Promise<void> {
    return this.#run(async (tree) => {
      const every = intervalFor(this.#host.source() ?? "");
      const need = Math.ceil(LISTEN_MS / every);
      for (const [done, name] of names.entries()) {
        if (this.#stop) break;
        this.#skip = false;
        this.progress = { kind: "measure", name, done, total: names.length, heard: 0 };
        await this.#select(tree, name);
        await new Promise((r) => setTimeout(r, every * 3)); // let the last preset's tail die away
        const heard: api.Meters[] = [];
        while (heard.length < need && !this.#stop && !this.#skip) {
          this.#check(tree);
          const m = await api.readMeters();
          this.#check(tree);
          this.#host.applyChanges(m.changes ?? []);
          if (currentPreset(tree) !== name) throw new Error(t("library.lv.changedPreset", { name }));
          if (isPlaying(m)) heard.push(m);
          this.progress = { ...this.progress, heard: heard.length / need };
          await new Promise((r) => setTimeout(r, every));
        }
        if (heard.length < need) continue;
        const take = takeOf(name, Number(tree.get(PRESET_LEVEL)?.value ?? 0), heard);
        this.takes = [...this.takes.filter((x) => x.name !== name), take];
      }
    });
  }

  /** Write and save each Level. Stops at the first surprise; what was saved before it stays, and can be put back. */
  async write(changes: LevelChange[]): Promise<void> {
    const made = await this.#write(changes);
    if (made.length) this.written = made;
  }
  /** Returns the changes that were saved. */
  async #write(changes: LevelChange[]): Promise<LevelChange[]> {
    if (!changes.length || !this.#host.requireEditing()) return [];
    const made: LevelChange[] = [];
    await this.#run(async (tree) => {
      for (const [done, c] of changes.entries()) {
        if (this.#stop) break;
        this.progress = { kind: "write", name: c.name, done, total: changes.length, heard: 0 };
        await this.#select(tree, c.name);
        if (!same(tree.get(PRESET_LEVEL)?.value, c.from)) throw new Error(t("library.lv.changedLevel", { name: c.name }));
        const reported = await api.writeValue(PRESET_LEVEL, c.to);
        this.#check(tree);
        this.#host.applyChanges(reported);
        if (!same(tree.get(PRESET_LEVEL)?.value, c.to)) throw new Error(t("library.lv.notHeld", { name: c.name }));
        await api.savePreset();
        made.push(c);
        // The same playing would now read this much higher or lower.
        this.takes = this.takes.map((x) => (x.name === c.name ? { ...x, level: c.to, out: x.out + c.to - c.from, peak: x.peak + c.to - c.from } : x));
      }
    });
    return made;
  }
  /** Give the presets changed by the last write their old Level back. Any it did not get to stay in `written`, to try again. */
  async putBack(): Promise<void> {
    const made = await this.#write(this.written.map((c) => ({ name: c.name, from: c.to, to: c.from })));
    this.written = this.written.filter((c) => !made.some((m) => m.name === c.name));
  }
}
