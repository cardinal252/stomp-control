// The MIDI bridge (desktop app), split out of the main store. CCs arriving on a computer MIDI port move parameters
// live. Changes are applied to the tree but never mark the preset as edited and are never saved: choosing a preset
// brings back what is stored.
import * as api from "./api";
import { MODEL_AMP, MODEL_SLOTS } from "./midiactions";
import { bridgeRulesFileName, mergeBridgeRules, parseBridgeRules, serializeBridgeRules } from "./transfer";
import { DEFAULT_UNIT, loadBridge, saveBridge, type BridgeRule } from "./prefs";

/** What the bridge needs from the store. */
export interface BridgeHost {
  connected(): boolean;
  /** Apply device-reported changes to `unit`'s tree (not `dirty`: a live change is not an edit of the preset). */
  applyChanges(changes: { path: string; value: unknown }[], unit: string): void;
  setNotice(text: string): void;
  /** Run a setlist action a rule for `unit` fired (`target` as in the rule, e.g. `setlist:next`) on that pedal. */
  runAction(target: string, value: number, unit: string): Promise<void>;
}

export class MidiBridge {
  /** Input ports switched off; every other port is listened on (so a controller plugged in later is included). */
  off = $state<string[]>(loadBridge().off);
  rules = $state<BridgeRule[]>(loadBridge().rules);
  on = $state(false);
  /** The inputs open now: those opened at Start, kept up to date while it runs (an input plugged in, switched off or
   *  back on is picked up within a few seconds). Empty while stopped. */
  open = $state<string[]>([]);
  error = $state("");
  seen = $state<api.MidiSeen | null>(null);
  /** The rule being learned: the next CC seen on the port fills in its channel and CC. */
  learn = $state<number | null>(null);
  #off: (() => void) | null = null;
  #actions: Promise<void> = Promise.resolve();
  /** Fired actions not started yet, oldest first. */
  #waiting: api.MidiAction[] = [];
  /** Run the oldest waiting action, unless the one right after it chooses another capture by number for the same pedal:
   *  a knob swept over the list then loads the capture it stops on, not every one on the way. */
  async #runNext() {
    const a = this.#waiting.shift(), next = this.#waiting[0];
    if (!a) return;
    const unit = a.unit ?? DEFAULT_UNIT;
    if (a.action === MODEL_AMP && next?.action === MODEL_AMP && next.value <= MODEL_SLOTS && (next.unit ?? DEFAULT_UNIT) === unit) return;
    await this.#host.runAction(a.action, a.value, unit);
  }
  #host: BridgeHost;
  constructor(host: BridgeHost) { this.#host = host; }

  #save() { saveBridge({ off: [...this.off], rules: this.rules.map((r) => ({ ...r })) }); }
  #dto() { return this.rules.filter((r) => r.target).map((r) => ({ ...r })); }
  async setRules(rules: BridgeRule[]) {
    this.rules = rules;
    this.#save();
    if (!this.on) return;
    try { await api.bridgeSetRules(this.#dto()); this.error = ""; } catch (e) { this.error = e instanceof Error ? e.message : String(e); }
  }
  /** Write the rules (not the ports, which are specific to this device) to a file the user chooses. */
  async exportRules(): Promise<string | null> {
    if (!this.rules.length) { this.#host.setNotice("There are no rules to export."); return null; }
    const where = await api.saveTextFile(bridgeRulesFileName(), serializeBridgeRules(this.rules));
    if (where) this.#host.setNotice(`Saved ${this.rules.length} rule${this.rules.length === 1 ? "" : "s"}: ${where}`);
    return where;
  }
  /** Add the rules in a file after the current ones (identical rules are skipped). Throws a readable error for a bad file. */
  async importRules(text: string): Promise<number> {
    const { rules, added } = mergeBridgeRules(this.rules, parseBridgeRules(text));
    await this.setRules(rules);
    this.#host.setNotice(added ? `Added ${added} rule${added === 1 ? "" : "s"}. Check each parameter: a rule for a block this pedal lacks does nothing.` : "Those rules are already here.");
    return added;
  }
  setPortOn(port: string, on: boolean) {
    this.off = on ? this.off.filter((p) => p !== port) : this.off.includes(port) ? this.off : [...this.off, port];
    this.#save();
  }
  async start() {
    if (!this.#host.connected() || this.on) return;
    this.error = "";
    let skipped: string[] = [];
    try {
      const ports = await api.bridgePorts().catch(() => [] as string[]);
      this.#off = await api.bridgeStart(this.off, this.#dto(), {
        // Each pedal's changes and setlist steps go to that pedal, on screen or not.
        change: (c, unit) => this.#host.applyChanges(c, unit),
        seen: (s) => {
          this.seen = s;
          if (this.learn !== null && this.rules[this.learn]) {
            const rules = this.rules.map((r, i) => (i === this.learn ? { ...r, channel: s.channel, cc: s.cc } : r));
            this.learn = null;
            void this.setRules(rules);
          }
        },
        error: (m) => (this.error = m),
        // One at a time and in order: a quick double press is two steps, never two preset changes racing.
        action: (a) => { this.#waiting.push(a); this.#actions = this.#actions.then(() => this.#runNext()).catch(() => {}); },
        skipped: (p) => { skipped = p; this.error = `Could not open: ${p.join(", ")}`; },
        inputs: (i) => {
          this.open = i.open;
          this.error = i.skipped.length ? `Could not open: ${i.skipped.join(", ")}` : i.open.length ? "" : "No MIDI input to listen on";
        },
      });
      this.open = ports.filter((p) => !this.off.includes(p) && !skipped.includes(p));
      this.on = true;
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
    }
  }
  async stop() {
    this.#off?.(); this.#off = null;
    this.on = false; this.learn = null; this.open = [];
    try { await api.bridgeStop(); } catch (e) { this.error = e instanceof Error ? e.message : String(e); }
  }
}
