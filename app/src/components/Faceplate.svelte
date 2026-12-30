<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  // Faceplate control style: the block drawn as an amp (British head and cab, Cali head and cab, American
  // combo) or a stompbox in its chain colour. Fake brands on purpose. Design: design/AmpFace.dc.html, design/EffectFace.dc.html.
  import { store } from "../lib/store.svelte";
  import type { Face } from "../lib/faceplates";
  import FaceKnob from "./FaceKnob.svelte";
  import FaceFader from "./FaceFader.svelte";
  import FaceRotary from "./FaceRotary.svelte";
  import SegDisplay from "./SegDisplay.svelte";
  import { formatFloat, isEditable } from "../lib/model";
  import { stripVendor } from "../lib/blocks";
  let { face, power, on, testid = "faceplate" }: { face: Face; power: string | null; on: boolean | null; testid?: string } = $props();
  const nodes = $derived.by(() => { void store.rev; return face.knobs.flatMap((k) => { const n = store.tree?.get(k.path); return n ? [{ n, legend: k.legend }] : []; }); });
  const treadle = $derived.by(() => { void store.rev; return face.treadle ? store.tree?.get(face.treadle) ?? null : null; });
  const level = $derived.by(() => { void store.rev; return face.level ? store.tree?.get(face.level) ?? null : null; });
  const modeNode = $derived.by(() => { void store.rev; return face.mode ? store.tree?.get(face.mode) ?? null : null; });
  const modeVal = $derived.by(() => { void store.rev; return modeNode ? String(modeNode.value) : ""; });
  const shownNode = $derived.by(() => { void store.rev; return face.display ? store.tree?.get(face.display) ?? null : null; });
  const readout = $derived.by(() => { void store.rev; return shownNode ? formatFloat(shownNode).replace(/\s+/g, "") : ""; });
  const modOn = $derived.by(() => { void store.rev; return power ? store.tree?.get(`${power}\\modfolder\\on_off`)?.value === "ON" : false; });
  const pickMode = (m: string) => { if (modeNode && store.requireEditing(`change ${modeNode.desc}`)) store.setValue(modeNode.path, m); };
  const modeOpts = $derived((Array.isArray(modeNode?.meta.options) ? modeNode.meta.options : []) as string[]);
  const marksOf = (path: string) => face.knobs.find((k) => k.path === path)?.marks;
  const outNode = $derived.by(() => { void store.rev; return face.output ? store.tree?.get(face.output) ?? null : null; });
  // The output pickup over two lines of the display: its family, then its name ("_" draws as a blank cell).
  const outLines = $derived.by(() => {
    void store.rev;
    const [, family, name] = /^(Humbucker|Single Coil)\s*(.*)$/i.exec(String(outNode?.value ?? "")) ?? [null, String(outNode?.value ?? ""), ""];
    return [family, name].map((s) => s.toUpperCase().replace(/\s+/g, "_").slice(0, 11).padEnd(11, "_"));
  });
  // The tone match loaded in a VxAmp, without the vendor's prefix, as the picker's tile shows it.
  const matchName = $derived.by(() => { void store.rev; return face.model ? stripVendor(store.tree?.get(face.model)?.value).trim() : ""; });
  const words = $derived(face.title.trim().split(/\s+/));
  // The reverb's type on a 7-cell display: the name, or its last word when it is longer (ETHEREAL ABYSS -> ABYSS).
  const typeShort = $derived(modeVal.length > 7 ? modeVal.split(/\s+/).pop()!.slice(0, 7) : modeVal);
  const fam = $derived(face.family ?? "british");
  const look = $derived(fam === "british" ? "gold" : fam === "cali" ? "gloss" : "dome");
  const nums = $derived(fam === "british" ? "all" : fam === "cali" ? "ends" : "ten");
  const brand = $derived({ british: ["Britannia", "CLEAN · 100 WATT"], cali: ["SOL DORADO", "SUPER LEAD · CALI"], american: ["Fairmount", "BLACKLINE REVERB"] }[fam]);
  const jacks = $derived({ british: ["HIGH TREBLE", "LOW TREBLE"], cali: ["INPUT"], american: ["INPUT 1", "INPUT 2"] }[fam]);
  const toggle = () => { if (power && store.requireEditing("switch this block")) store.setValue(`${power}\\on_off`, on ? "OFF" : "ON"); };
</script>

{#snippet slide(name: string)}
  <!-- A slide switch for a short enum (the face's mode): the names are radio buttons, the slider sits level with the chosen one. -->
  {#if modeNode}
    {@const live = store.editing && isEditable(modeNode)}
    <div class="slide" role="radiogroup" aria-label={modeNode.desc} data-testid="face-toggle" style="--n:{modeOpts.length};--i:{Math.max(0, modeOpts.indexOf(modeVal))}">
      <span class="slot" aria-hidden="true"><i></i></span>
      <span class="snames">{#each modeOpts as m (m)}<button type="button" role="radio" aria-checked={modeVal === m} disabled={!live} onclick={() => pickMode(m)}>{m.replace(/^Classic /, "")}</button>{/each}</span>
      <span class="slabel" aria-hidden="true">{name}</span>
    </div>
  {/if}
{/snippet}

{#if face.kind === "amp"}
  <div class="rig amp {fam}" data-testid={testid} data-face={fam} style="--cat: var(--cat-{face.cat})">
    {#if fam !== "american"}<div class="handle"></div>{:else}<div class="strap"></div>{/if}
    <div class="body">
      <div class="plate">
        <i class="screw tl"></i><i class="screw tr"></i><i class="screw bl"></i><i class="screw br"></i>
        <div class="logo"><span class="name">{brand[0]}</span><span class="sub">{brand[1]}</span></div>
        <div class="jacks">{#each jacks as j}<span class="jack"><span class="jl">{j}</span><span class="ring"><span class="hole"></span></span></span>{/each}</div>
        <div class="knobs">
          {#each nodes as k (k.n.path)}<FaceKnob node={k.n} legend={k.legend} {look} {nums} wrap={88} body={60} />{/each}
        </div>
        <div class="lamp"><span class="jl">POWER</span><span class="ring"><span class="gem" class:lit={on === true}></span></span></div>
      </div>
    </div>
    <div class="lower"><div class="cloth"></div>{#if fam === "american"}<span class="badge">Fairmount</span>{/if}</div>
  </div>
{:else if face.kind === "match"}
  <!-- VxAmp: a tone-match head. Glowing valves behind a slotted vent, a screen with the loaded match's name over two
       response curves (an emblem, not a measurement), and the block's six controls. -->
  <div class="rig mat" class:lit={on === true} data-testid={testid} data-face="match" style="--cat: var(--cat-{face.cat})">
    <div class="handle"></div>
    <div class="mbox">
      <i class="screw tl"></i><i class="screw tr"></i><i class="screw bl"></i><i class="screw br"></i>
      <div class="mtop">
        <div class="mvent" aria-hidden="true">{#each [0, 1, 2, 3] as v (v)}<i></i>{/each}</div>
        <div class="mbrand"><span class="mname">{face.title}</span><span class="mtag">{face.tag}</span></div>
      </div>
      <div class="mpanel">
        <div class="mscreen" data-testid="face-match" title={matchName || undefined}>
          <svg viewBox="0 0 200 60" preserveAspectRatio="none" aria-hidden="true">
            <path class="grid" d="M0 15H200M0 30H200M0 45H200M40 0V60M80 0V60M120 0V60M160 0V60" />
            <path class="ref" d="M0 54C16 30 28 18 48 20S78 38 98 34S128 8 146 12S176 42 200 57" />
            <path class="fit" d="M0 57C16 33 28 22 48 23S78 35 98 31S128 12 146 15S176 39 200 54" />
          </svg>
          <span class="mmodel">{matchName || "NO MATCH LOADED"}</span>
        </div>
        <div class="mknobs">
          {#each nodes as k (k.n.path)}<FaceKnob node={k.n} legend={k.legend} look="white" under labels={marksOf(k.n.path)} wrap={74} body={52} />{/each}
        </div>
        <div class="lamp"><span class="jl">POWER</span><span class="ring"><span class="gem" class:lit={on === true}></span></span></div>
      </div>
    </div>
  </div>
{:else if face.kind === "geq"}
  <!-- Graphic EQ: landscape box, VOL fader first, a dark slot per band with a lamp in the cap, printed dB scales, badge, footswitch and name along the bottom. -->
  {@const half = Math.ceil(nodes.length / 2)}
  <div class="rig pedal geq" data-testid="faceplate" data-face="geq" style="--cat: var(--cat-{face.cat})">
    <div class="jackrow"><i></i><i></i><i></i><i></i></div>
    <div class="box">
      <i class="screw tl"></i><i class="screw tr"></i><i class="screw bl"></i><i class="screw br"></i>
      <div class="gjacks"><span>OUT 1</span><span>OUT 2</span><span>POWER</span><span>IN</span></div>
      <div class="faders">
        {#if level}<div class="lvl"><FaceFader node={level} legend="VOL" look="dark" lit={on === true} /></div>{/if}
        {#snippet scale()}<div class="gscale" aria-hidden="true"><span>+12</span><span>+6</span><span>0</span><span>-6</span><span>-12</span></div>{/snippet}
        {@render scale()}
        {#each nodes as k, i (k.n.path)}
          <FaceFader node={k.n} legend={k.legend.replace(/\.?0*k$/i, "K")} look="dark" lit={on === true} />
          {#if i === half - 1 && nodes.length > 4}{@render scale()}{/if}
        {/each}
        {@render scale()}
      </div>
      <div class="gbase">
        <span class="cbadge">{face.tag}</span>
        <button type="button" class="foot" aria-label={t("editor.ctl.footswitch", { title: face.title })} aria-pressed={on === true} disabled={!store.editing || !power} onclick={toggle} data-testid="footswitch"><span class="dome"></span></button>
        <span class="gname">{nodes.length} band {face.title.toLowerCase()}</span>
      </div>
    </div>
  </div>
{:else if face.kind === "chorus"}
  <!-- Chorus: compact sparkle-finish box (optional top pair of tone cuts, then Level, Rate, Depth), side jacks, lens LED, outlined badge. -->
  <div class="rig pedal cho" data-testid="faceplate" data-face="chorus" style="--cat: var(--cat-{face.cat})">
    <span class="sidejack l"><i></i><i></i><b>OUTPUT</b></span><span class="sidejack r"><i></i><i></i><b>INPUT</b></span>
    <div class="box">
      {#if face.small}
        <div class="crow top">
          {#each nodes.slice(0, face.small) as k, i (k.n.path)}<FaceKnob node={k.n} legend={k.legend} look="knurl" ends={face.knobs[i]?.ends} under wrap={74} body={54} />{/each}
        </div>
      {/if}
      <div class="crow">
        {#each nodes.slice(face.small ?? 0) as k (k.n.path)}<FaceKnob node={k.n} legend={k.legend} look="knurl" under wrap={70} body={54} />{/each}
      </div>
      <span class="lens" class:lit={on === true}><i></i></span>
      <span class="cbadge">{face.tag}</span>
      <button type="button" class="foot" aria-label={t("editor.ctl.footswitch", { title: face.title })} aria-pressed={on === true} disabled={!store.editing || !power} onclick={toggle} data-testid="footswitch"><span class="dome"></span></button>
      <div class="cname">{face.title.toLowerCase()}</div>
    </div>
  </div>
{:else if face.kind === "delay" || face.kind === "verb"}
  <!-- Delay and reverb: studio layout (segment display, a rotary with LEDs, two rows of knobs, a MOD lamp on the delay), in the block's colour.
       The delay's display shows its time, the reverb's its type. -->
  {@const top = nodes.slice(0, face.small ?? 0)}
  {@const low = nodes.slice(face.small ?? 0)}
  <div class="rig pedal dly" class:sky={face.kind === "verb"} data-testid="faceplate" data-face={face.kind} style="--cat: var(--cat-{face.cat})">
    <div class="jackrow"><i></i><i></i><i></i><i></i><i></i></div>
    <div class="box">
      <i class="screw tl"></i><i class="screw tr"></i><i class="screw bl"></i><i class="screw br"></i>
      <div class="dgrid">
        <div class="dleft">
          {#if shownNode || modeNode}<div class="dwin" title={shownNode?.desc ?? modeNode?.desc}><SegDisplay text={shownNode ? readout : typeShort} cells={7} testid="face-display" /></div>{/if}
          {#if modeNode}<FaceRotary node={modeNode} legend={face.kind === "verb" ? "TYPE" : "DIVISION"} leds />{/if}
        </div>
        <div class="dknobs">
          <div class="drow">{#each top as k (k.n.path)}<FaceKnob node={k.n} legend={k.legend} look="knurl" under wrap={76} body={50} />{/each}</div>
          <div class="drow low">
            {#each low as k (k.n.path)}<FaceKnob node={k.n} legend={k.legend} look="knurl" under wrap={76} body={50} />{/each}
            {#if low.some((k) => k.legend === "SPEED")}<span class="dmod" class:on={modOn}><i></i>MOD</span>{/if}
          </div>
        </div>
      </div>
      <div class="dbase">
        <div class="dsw">
          <span class="dlamp"><span class="gem" class:lit={on === true}></span><b>ON</b></span>
          <button type="button" class="foot" aria-label={t("editor.ctl.footswitch", { title: face.title })} aria-pressed={on === true} disabled={!store.editing || !power} onclick={toggle} data-testid="footswitch"><span class="dome"></span></button>
        </div>
        <div class="dname"><span>{face.kind === "verb" ? face.title : face.title.toUpperCase()}</span></div>
      </div>
    </div>
  </div>
{:else if face.kind === "pitch"}
  <!-- Pitch: pitch-shifter layout (Blend and Shift, the Engine on a two-way toggle, a diagonal dark panel with a fork graphic and a two-tone name), in the pitch colour. -->
  {@const live = !!modeNode && store.editing && isEditable(modeNode)}
  <div class="rig pedal pit" data-testid="faceplate" data-face="pitch" style="--cat: var(--cat-{face.cat})">
    <span class="sidejack l"><i></i><b>OUTPUT</b></span><span class="sidejack r"><i></i><i></i><b>INPUT</b></span>
    <div class="box">
      <div class="prow">
        {#each nodes as k (k.n.path)}<FaceKnob node={k.n} legend={k.legend} look="knurl" under labels={marksOf(k.n.path)} wrap={k.legend === "SHIFT" ? 118 : 96} body={64} />{/each}
      </div>
      {#if modeNode && modeOpts.length === 2}
        <div class="ptoggle" role="radiogroup" aria-label={modeNode.desc} data-testid="face-toggle">
          <button type="button" role="radio" aria-checked={modeVal === modeOpts[0]} disabled={!live} onclick={() => pickMode(modeOpts[0])}>△ {modeOpts[0]}</button>
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <span class="bat" class:down={modeVal === modeOpts[1]} class:live aria-hidden="true" onclick={() => live && pickMode(modeVal === modeOpts[0] ? modeOpts[1] : modeOpts[0])}><i></i></span>
          <button type="button" role="radio" aria-checked={modeVal === modeOpts[1]} disabled={!live} onclick={() => pickMode(modeOpts[1])}>▼ {modeOpts[1]}</button>
        </div>
      {/if}
      <div class="ppanel">
        <svg class="fork" viewBox="0 0 60 150" aria-hidden="true">
          <path d="M14 4 L6 18 H11 V70 Q11 88 30 88 Q49 88 49 70 V18 H54 L46 4 L38 18 H43 V70 Q43 82 30 82 Q17 82 17 70 V18 H22 Z" fill="var(--amp-cream)" />
          <path d="M27 18 H33 V128 H38 L30 146 L22 128 H27 Z" fill="var(--cat)" />
        </svg>
        <div class="pword"><span class="w1">{words[0]}</span>{#if words.length > 1}<span class="w2">{words.slice(1).join(" ")}</span>{/if}</div>
        <span class="lens" class:lit={on === true}><i></i></span>
        <button type="button" class="foot" aria-label={t("editor.ctl.footswitch", { title: face.title })} aria-pressed={on === true} disabled={!store.editing || !power} onclick={toggle} data-testid="footswitch"><span class="dome"></span></button>
        <span class="ptag">{face.tag.toLowerCase()} shifter</span>
      </div>
    </div>
  </div>
{:else if face.kind === "drive"}
  <!-- Overdrive: boutique layout (three tone knobs across the top, Level and Gain below with the lamp between, an engraved dial behind a ruled serif name), in the drive colour. -->
  {@const top = nodes.slice(0, face.small ?? 0)}
  {@const low = nodes.slice(face.small ?? 0)}
  <div class="rig pedal drv" data-testid="faceplate" data-face="drive" style="--cat: var(--cat-{face.cat})">
    <span class="sidejack r"><i></i></span>
    <div class="box">
      <i class="engrave" aria-hidden="true"></i>
      <div class="krow">{#each top as k (k.n.path)}<FaceKnob node={k.n} legend={k.legend} look="fluted" under wrap={70} body={56} />{/each}</div>
      <div class="krow low">
        {#if low[0]}<FaceKnob node={low[0].n} legend={low[0].legend} look="fluted" under wrap={70} body={56} />{/if}
        <span class="lens" class:lit={on === true}><i></i></span>
        {#if low[1]}<FaceKnob node={low[1].n} legend={low[1].legend} look="fluted" under wrap={70} body={56} />{/if}
      </div>
      <div class="dplate"><span class="dt">{face.title.toUpperCase()}</span><span class="ds">{face.tag}</span></div>
      <button type="button" class="foot" aria-label={t("editor.ctl.footswitch", { title: face.title })} aria-pressed={on === true} disabled={!store.editing || !power} onclick={toggle} data-testid="footswitch"><span class="dome"></span></button>
    </div>
  </div>
{:else if face.kind === "flanger"}
  <!-- Flanger: three knobs on a black panel inside a hammered frame in the block colour, a coloured border line,
       the first word of a two-word name in script and the rest in heavy slotted lettering. -->
  <div class="rig pedal flg" data-testid="faceplate" data-face="flanger" style="--cat: var(--cat-{face.cat})">
    <span class="sidejack l"><i></i><i></i><b>OUTPUT</b></span><span class="sidejack r"><i></i><b>INPUT</b></span>
    <div class="box">
      <div class="fpanel">
        <div class="frow">{#each nodes as k (k.n.path)}<FaceKnob node={k.n} legend={k.legend} look="knurl" under wrap={64} body={54} />{/each}</div>
        <span class="lens" class:lit={on === true}><i></i></span>
        <div class="fword">
          {#if words.length > 1}<span class="fscript">{words[0]}</span>{/if}
          <span class="fbig">{(words.length > 1 ? words.slice(1).join(" ") : words[0]).toLowerCase()}</span>
        </div>
        <button type="button" class="foot" aria-label={t("editor.ctl.footswitch", { title: face.title })} aria-pressed={on === true} disabled={!store.editing || !power} onclick={toggle} data-testid="footswitch"><span class="dome"></span></button>
        <span class="ftag">{face.tag.toLowerCase()}</span>
      </div>
    </div>
  </div>
{:else if face.kind === "studio"}
  <!-- Studio compressor: a black rounded panel of six cream knobs (legends above the top row, below the bottom row), an italic name over a boxed caption, an oval badge. -->
  {@const top = nodes.slice(0, face.small ?? 0)}
  {@const low = nodes.slice(face.small ?? 0)}
  <div class="rig pedal stu" data-testid="faceplate" data-face="studio" style="--cat: var(--cat-{face.cat})">
    <div class="jackrow"><i></i><i></i><i></i></div>
    <div class="box">
      <div class="spanel">
        <div class="srow">{#each top as k (k.n.path)}<FaceKnob node={k.n} legend={k.legend} look="white" wrap={66} body={58} />{/each}</div>
        <div class="srow">{#each low as k (k.n.path)}<FaceKnob node={k.n} legend={k.legend} look="white" under wrap={66} body={58} />{/each}</div>
      </div>
      <div class="sname"><span class="sn">{face.title}</span><span class="sc">STUDIO {face.title.toUpperCase()}</span></div>
      <span class="lens amber" class:lit={on === true}><i></i></span>
      <span class="soval">{face.tag}</span>
      <button type="button" class="foot" aria-label={t("editor.ctl.footswitch", { title: face.title })} aria-pressed={on === true} disabled={!store.editing || !power} onclick={toggle} data-testid="footswitch"><span class="dome"></span></button>
    </div>
  </div>
{:else if face.kind === "dyna"}
  <!-- Two-knob compressor: two big fluted knobs, side jacks, an outlined badge, a lens lamp and the name in lowercase (shares the chorus box). -->
  <div class="rig pedal cho dyn" data-testid="faceplate" data-face="dyna" style="--cat: var(--cat-{face.cat})">
    <span class="sidejack l"><i></i><b>OUTPUT</b></span><span class="sidejack r"><i></i><b>INPUT</b></span>
    <div class="box">
      <div class="crow">{#each nodes as k (k.n.path)}<FaceKnob node={k.n} legend={k.legend} look="fluted" under wrap={104} body={92} />{/each}</div>
      <span class="cbadge">{face.tag}</span>
      <span class="lens" class:lit={on === true}><i></i></span>
      <button type="button" class="foot" aria-label={t("editor.ctl.footswitch", { title: face.title })} aria-pressed={on === true} disabled={!store.editing || !power} onclick={toggle} data-testid="footswitch"><span class="dome"></span></button>
      <div class="cname">{face.title.toLowerCase()}</div>
    </div>
  </div>
{:else if face.kind === "gate"}
  <!-- Noise gate: compact-pedal layout (a dark control window with Threshold, Decay and the Source switch, a check lamp,
       arrows to the jacks, the name and a big ridged rubber pad that is the footswitch), in the gate colour. -->
  <div class="rig pedal gat" data-testid="faceplate" data-face="gate" style="--cat: var(--cat-{face.cat})">
    <span class="sidejack l"><i></i></span><span class="sidejack r"><i></i></span>
    <div class="box">
      <div class="gwin">
        <span class="gcheck"><b>CHECK</b><span class="gem" class:lit={on === true}></span></span>
        <div class="gknobs">
          {#each nodes as k (k.n.path)}<FaceKnob node={k.n} legend={k.legend} look="boss" ends={face.knobs.find((x) => x.path === k.n.path)?.ends} wrap={56} body={44} />{/each}
          {#if modeNode}<div class="gmode"><FaceRotary node={modeNode} legend="MODE" arc={56} /></div>{/if}
        </div>
      </div>
      <div class="garrows"><span>← OUTPUT</span><span>INPUT ←</span></div>
      <div class="gtitle"><span class="gn">{face.title}</span><span class="gm">{face.tag}</span></div>
      <button type="button" class="pad" aria-label={t("editor.ctl.footswitch", { title: face.title })} aria-pressed={on === true} disabled={!store.editing || !power} onclick={toggle} data-testid="footswitch"><span class="ridges"></span></button>
      <i class="thumb" aria-hidden="true"></i>
    </div>
  </div>
{:else if face.kind === "detune"}
  <!-- Dual Detune: a twin-voice detuner, a dark band of three knobs per voice, the name between two offset waves. -->
  <div class="rig pedal det" data-testid="faceplate" data-face="detune" style="--cat: var(--cat-{face.cat})">
    <div class="jackrow"><i></i><i></i><i></i></div>
    <div class="box">
      <i class="screw tl"></i><i class="screw tr"></i><i class="screw bl"></i><i class="screw br"></i>
      {#each [nodes.slice(0, face.small ?? 0), nodes.slice(face.small ?? 0)] as row, v}
        <div class="voice" role="group" aria-label={v ? t("editor.view.voice2") : t("editor.view.voice1")}>
          <span class="vno" aria-hidden="true">{v + 1}</span>
          {#each row as k (k.n.path)}<FaceKnob node={k.n} legend={k.legend} look="knurl" under wrap={74} body={54} />{/each}
        </div>
      {/each}
      <div class="dtname">
        <svg viewBox="0 0 260 54" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 27 Q16 3 32 27 T65 27 T97 27 T130 27 T162 27 T195 27 T227 27 T260 27" />
          <path class="b" d="M0 27 Q19 51 37 27 T74 27 T111 27 T149 27 T186 27 T223 27 T260 27" />
        </svg>
        <span>{face.title}</span>
      </div>
      <div class="dtbase"><span class="lens" class:lit={on === true}><i></i></span><button type="button" class="foot" aria-label={t("editor.ctl.footswitch", { title: face.title })} aria-pressed={on === true} disabled={!store.editing || !power} onclick={toggle} data-testid="footswitch"><span class="dome"></span></button><span class="ptag2">{face.tag}</span></div>
    </div>
  </div>
{:else if face.kind === "bend"}
  <!-- Classic Pitch: a wide treadle pedal, controls on the left, the treadle on the right (dimmed unless it bends the pitch). -->
  <div class="rig pedal bnd" data-testid="faceplate" data-face="bend" style="--cat: var(--cat-{face.cat})">
    <div class="jackrow"><i></i><i></i><i></i></div>
    <div class="box">
      <div class="bleft">
        <div class="bknobs">{#each nodes as k (k.n.path)}<FaceKnob node={k.n} legend={k.legend} look="knurl" under wrap={72} body={50} />{/each}{@render slide("VOICING")}</div>
        <div class="bname">{#each words as w}<span>{w}</span>{/each}</div>
        <div class="bbase"><button type="button" class="foot" aria-label={t("editor.ctl.footswitch", { title: face.title })} aria-pressed={on === true} disabled={!store.editing || !power} onclick={toggle} data-testid="footswitch"><span class="dome"></span></button><span class="lens" class:lit={on === true}><i></i></span></div>
      </div>
      {#if treadle}
        <div class="bright" class:idle={!face.flex}>
          <span class="blab"><i class:on={face.flex && on === true}></i>FLEX</span>
          <span class="blab">TOE</span>
          <div class="tread"><FaceKnob node={treadle} legend="POSITION" look="treadle" /></div>
          <span class="blab">HEEL</span>
        </div>
      {/if}
    </div>
  </div>
{:else if face.kind === "pickup"}
  <!-- Pickup Sim: the output pickup's name on a two-line display over its big dial, the input on a slide switch, two small knobs. -->
  <div class="rig pedal pku" data-testid="faceplate" data-face="pickup" style="--cat: var(--cat-{face.cat})">
    <span class="sidejack l"><i></i></span><span class="sidejack r"><i></i></span>
    <div class="box">
      <div class="pkwin" title={outNode?.desc}>
        <SegDisplay text={outLines[0]} cells={11} testid="face-display" />
        <SegDisplay text={outLines[1]} cells={11} testid="face-display-2" />
      </div>
      {#if outNode}<div class="pkdial"><FaceRotary node={outNode} legend="OUTPUT" bare arc={270} testid="face-output" /></div>{/if}
      <div class="pkrow">
        {@render slide("INPUT")}
        {#each nodes as k (k.n.path)}<FaceKnob node={k.n} legend={k.legend} look="knurl" under wrap={60} body={44} />{/each}
      </div>
      <div class="pkbase">
        <svg viewBox="0 0 92 30" aria-hidden="true"><rect x="1" y="1" width="90" height="28" rx="14" />{#each [0, 1, 2, 3, 4, 5] as i}<circle cx={16 + i * 12} cy="15" r="3.6" />{/each}</svg>
        <span class="lens" class:lit={on === true}><i></i></span>
      </div>
      <button type="button" class="foot" aria-label={t("editor.ctl.footswitch", { title: face.title })} aria-pressed={on === true} disabled={!store.editing || !power} onclick={toggle} data-testid="footswitch"><span class="dome"></span></button>
      <div class="pkname">{face.title}</div>
    </div>
  </div>
{:else if face.kind === "phaser"}
  <!-- Phaser: one big fluted Speed knob, side jacks, a lens lamp, the name in script at the foot. -->
  <div class="rig pedal pha" data-testid="faceplate" data-face="phaser" style="--cat: var(--cat-{face.cat})">
    <span class="sidejack l"><i></i><b>OUTPUT</b></span><span class="sidejack r"><i></i><b>INPUT</b></span>
    <div class="box">
      {#each nodes as k (k.n.path)}<FaceKnob node={k.n} legend={k.legend} look="fluted" under wrap={112} body={98} />{/each}
      <span class="lens" class:lit={on === true}><i></i></span>
      <button type="button" class="foot" aria-label={t("editor.ctl.footswitch", { title: face.title })} aria-pressed={on === true} disabled={!store.editing || !power} onclick={toggle} data-testid="footswitch"><span class="dome"></span></button>
      <div class="pname">{face.title}</div>
    </div>
  </div>
{:else}
  <div class="rig pedal" class:wah={face.kind === "wah"} data-testid="faceplate" data-face={face.cat} style="--cat: var(--cat-{face.cat})">
    <i class="nub l"></i><i class="nub r"></i>
    <div class="box">
      <i class="screw tl"></i><i class="screw tr"></i><i class="screw bl"></i><i class="screw br"></i>
      <div class="head"><span class="gem" class:lit={on === true}></span><span class="tag">{face.tag}</span></div>
      <div class="grid" class:one={face.big} class:three={face.kind === "wah"}>
        {#each nodes as k, i (k.n.path)}
          <div class="cell" class:lone={nodes.length % 2 === 1 && i === nodes.length - 1 && nodes.length > 1 && face.kind !== "wah"}>
            <FaceKnob node={k.n} legend={k.legend} look="pedal" nums={face.big ? "all" : "none"} wrap={face.big ? 170 : face.kind === "wah" ? 66 : 84} body={face.big ? 86 : face.kind === "wah" ? 38 : 50} />
          </div>
        {/each}
      </div>
      {#if treadle}<div class="tread"><FaceKnob node={treadle} legend="POSITION" look="treadle" /></div>
      {:else}
        <button type="button" class="foot" aria-label={t("editor.ctl.footswitch", { title: face.title })} aria-pressed={on === true} disabled={!store.editing || !power} onclick={toggle} data-testid="footswitch"><span class="dome"></span></button>
      {/if}
      <div class="plate-name">{face.title.toUpperCase()}</div>
    </div>
  </div>
{/if}

<style>
  .rig { margin: 0 auto 8px; --face-ink: var(--amp-ink); color: var(--face-ink); }
  .screw { position: absolute; width: 9px; height: 9px; border-radius: 50%; background: radial-gradient(circle at 38% 32%, var(--amp-chromeHi), var(--amp-chrome) 52%, var(--amp-chromeLo)); box-shadow: 0 1px 1px rgba(0,0,0,.5); }
  .tl { left: 9px; top: 9px; } .tr { right: 9px; top: 9px; } .bl { left: 9px; bottom: 9px; } .br { right: 9px; bottom: 9px; }
  .gem { display: block; width: 20px; height: 20px; border-radius: 50%; background: radial-gradient(circle at 38% 30%, var(--amp-jewel), var(--amp-jewel) 55%, var(--amp-tolexLo)); box-shadow: inset 0 -2px 3px rgba(0,0,0,.45); opacity: .55; }
  .gem.lit { background: radial-gradient(circle at 38% 30%, var(--amp-jewelHi), var(--amp-jewel) 55%, var(--amp-tolexLo)); box-shadow: 0 0 16px 4px rgba(229,40,30,.55), inset 0 -2px 3px rgba(0,0,0,.45); opacity: 1; }
  .ring { display: grid; place-items: center; border-radius: 50%; background: radial-gradient(circle at 38% 32%, var(--amp-chromeHi), var(--amp-chrome) 52%, var(--amp-chromeLo)); box-shadow: 0 2px 3px rgba(0,0,0,.5); }

  /* ---- amp ---- */
  .amp { width: min(100%, 880px); display: flex; flex-direction: column; }
  .amp.british { --plate-bg: repeating-linear-gradient(90deg, rgba(255,255,255,.07) 0 1px, rgba(0,0,0,.05) 1px 3px), linear-gradient(180deg, var(--amp-goldHi), var(--amp-gold) 48%, var(--amp-goldLo)); --plate-edge: var(--amp-goldLo); --cloth: repeating-linear-gradient(45deg, rgba(210,174,85,.22) 0 2px, transparent 2px 5px), repeating-linear-gradient(-45deg, rgba(255,255,255,.07) 0 2px, transparent 2px 5px), var(--amp-grille); --piping: var(--amp-cream); }
  .amp.cali { --plate-bg: repeating-linear-gradient(90deg, rgba(255,255,255,.07) 0 1px, rgba(0,0,0,.05) 1px 3px), linear-gradient(180deg, var(--amp-silverHi), var(--amp-silver) 48%, var(--amp-silverLo)); --plate-edge: var(--amp-silverLo); --cloth: repeating-linear-gradient(45deg, rgba(255,255,255,.05) 0 2px, transparent 2px 5px), repeating-linear-gradient(-45deg, rgba(255,255,255,.05) 0 2px, transparent 2px 5px), var(--amp-grille); --piping: var(--amp-silver); }
  .amp.american { --plate-bg: linear-gradient(180deg, var(--amp-plateHi), var(--amp-plate) 22%, var(--amp-tolexLo)); --plate-edge: var(--amp-chrome); --face-ink: var(--amp-cream); }
  .handle { margin: 0 auto; width: 210px; height: 20px; border-radius: 10px 10px 0 0; background: linear-gradient(180deg, var(--amp-plateHi), var(--amp-tolexLo)); box-shadow: inset 0 1px 0 rgba(255,255,255,.2), 0 -1px 0 #000; }
  .strap { margin: 0 auto; width: 170px; height: 18px; border-radius: 9px 9px 0 0; background: linear-gradient(180deg, var(--amp-strapHi), var(--amp-strap) 50%, var(--amp-strapLo)); box-shadow: inset 0 1px 0 rgba(255,255,255,.25), 0 -1px 0 #000; }
  .body { padding: 12px 14px 14px; border-radius: 6px 6px 3px 3px; background: radial-gradient(rgba(255,255,255,.05) 1px, transparent 1.4px) 0 0/4px 4px, linear-gradient(180deg, var(--amp-tolexHi), var(--amp-tolex) 30%, var(--amp-tolexLo)); box-shadow: 0 16px 34px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.1); }
  .american .body { padding-bottom: 0; border-radius: 14px 14px 0 0; box-shadow: inset 0 1px 0 rgba(255,255,255,.1); }
  .plate { position: relative; min-height: 178px; box-sizing: border-box; padding: 14px 40px; display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 8px 14px; border-radius: 3px; background: var(--plate-bg); border: 1px solid var(--plate-edge); box-shadow: inset 0 1px 0 rgba(255,255,255,.5), 0 2px 4px rgba(0,0,0,.6); }
  .american .plate { min-height: 152px; border-width: 4px; box-shadow: inset 0 1px 0 rgba(255,255,255,.25), 0 2px 4px rgba(0,0,0,.6); gap: 12px; padding: 10px 34px; }
  .logo { order: 0; flex: none; width: 150px; display: flex; flex-direction: column; align-items: center; gap: 7px; }
  .british .name { padding: 6px 16px 9px; border-radius: 6px; background: var(--amp-tolexLo); color: var(--amp-cream); font: 400 31px/1 "Snell Roundhand", "Apple Chancery", "Brush Script MT", "Segoe Script", cursive; box-shadow: 0 1px 0 rgba(255,255,255,.3), inset 0 0 0 1px rgba(255,255,255,.12); }
  .cali .logo { align-items: flex-start; }
  .cali .name { font: 800 italic 21px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .04em; }
  .american .logo { order: 3; width: 124px; align-items: flex-end; gap: 5px; }
  .american .name { font: 400 28px/1 "Snell Roundhand", "Apple Chancery", "Brush Script MT", "Segoe Script", cursive; color: var(--amp-chromeHi); text-shadow: 0 1px 2px #000; }
  .sub { font: 700 8.5px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .16em; }
  .american .sub { color: var(--amp-chrome); }
  .jacks { order: 1; display: flex; gap: 12px; flex: none; }
  .american .jacks { order: 0; }
  .jack, .lamp { display: flex; flex-direction: column; align-items: center; gap: 5px; flex: none; }
  .lamp { order: 0; }
  .jl { font: 700 8px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .1em; }
  .jack .ring { width: 26px; height: 26px; }
  .hole { width: 11px; height: 11px; border-radius: 50%; background: radial-gradient(circle at 50% 70%, var(--amp-tolex), var(--amp-tolexLo)); box-shadow: inset 0 1px 3px #000; }
  .lamp .ring { width: 30px; height: 30px; }
  .knobs { order: 2; flex: 1 1 440px; display: flex; flex-wrap: wrap; justify-content: space-between; }
  .lower { height: 170px; margin: 4px 12px 0; box-sizing: border-box; padding: 14px 14px 0; border-radius: 4px 4px 0 0; background: radial-gradient(rgba(255,255,255,.05) 1px, transparent 1.4px) 0 0/4px 4px, linear-gradient(180deg, var(--amp-tolexHi), var(--amp-tolex) 30%, var(--amp-tolexLo)); -webkit-mask-image: linear-gradient(#000 55%, transparent); mask-image: linear-gradient(#000 55%, transparent); }
  .cloth { height: 100%; box-sizing: border-box; border: 3px solid var(--piping); border-bottom: 0; border-radius: 3px 3px 0 0; background: var(--cloth); box-shadow: inset 0 3px 10px rgba(0,0,0,.7); }
  .american .lower { position: relative; height: 216px; margin: 0; padding: 12px 14px 14px; border-radius: 0 0 10px 10px; -webkit-mask-image: none; mask-image: none; box-shadow: 0 18px 34px rgba(0,0,0,.55); }
  .american .cloth { border: 2px solid var(--amp-tolexLo); border-radius: 2px; background: radial-gradient(circle, rgba(255,255,255,.55) 0 .8px, transparent 1.2px) 0 0/6px 6px, repeating-linear-gradient(0deg, rgba(0,0,0,.14) 0 1px, transparent 1px 3px), repeating-linear-gradient(90deg, rgba(0,0,0,.14) 0 1px, transparent 1px 3px), linear-gradient(160deg, var(--amp-sparkle), var(--amp-sparkleLo)); box-shadow: inset 0 2px 8px rgba(0,0,0,.45); }
  .badge { position: absolute; left: 34px; bottom: 30px; padding: 3px 10px 5px; border-radius: 3px; background: var(--amp-plate); box-shadow: 0 1px 3px rgba(0,0,0,.6), inset 0 0 0 1px var(--amp-chromeLo); font: 400 17px/1 "Snell Roundhand", "Apple Chancery", "Brush Script MT", "Segoe Script", cursive; color: var(--amp-chromeHi); }

  /* ---- VxAmp (tone-match head) ---- */
  .mat { width: min(100%, 720px); --face-ink: var(--amp-cream); }
  .mbox { position: relative; box-sizing: border-box; padding: 18px 24px 20px; border-radius: 10px; display: flex; flex-direction: column; gap: 14px;
    background: repeating-linear-gradient(90deg, rgba(255,255,255,.06) 0 1px, rgba(0,0,0,.05) 1px 3px), linear-gradient(180deg, var(--amp-chrome), var(--amp-chromeLo) 45%, var(--amp-plateHi));
    box-shadow: 0 16px 34px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.45), inset 0 0 0 1px rgba(0,0,0,.35); }
  .mtop { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 22px; }
  .mvent { position: relative; flex: 1 1 260px; height: 66px; overflow: hidden; display: flex; justify-content: space-evenly; align-items: flex-end; border-radius: 6px; background: var(--amp-tolexLo); box-shadow: inset 0 3px 10px #000, 0 1px 0 rgba(255,255,255,.25); }
  .mvent::after { content: ""; position: absolute; inset: 0; background: repeating-linear-gradient(90deg, var(--amp-chromeLo) 0 4px, transparent 4px 13px); }
  .mvent i { width: 30px; height: 56px; border-radius: 14px 14px 3px 3px; background: linear-gradient(180deg, rgba(255,255,255,.2), rgba(255,255,255,.05)); box-shadow: inset 0 0 0 1px rgba(255,255,255,.14); }
  .mat.lit .mvent i { background: radial-gradient(ellipse at 50% 72%, var(--amp-goldHi), var(--cat-drive) 34%, rgba(255,102,0,.16) 74%); box-shadow: 0 0 22px 7px rgba(255,102,0,.38), inset 0 0 0 1px rgba(255,255,255,.18); }
  .mbrand { flex: none; display: flex; flex-direction: column; align-items: flex-start; gap: 7px; color: var(--amp-ink); }
  .mname { font: 800 italic 34px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: -.01em; }
  .mtag { padding: 4px 7px; border-radius: 3px; background: var(--amp-tolexLo); color: var(--amp-cream); font: 700 9px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .22em; }
  .mpanel { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px 16px; padding: 14px 16px; border-radius: 6px; border-top: 3px solid var(--cat);
    background: linear-gradient(180deg, var(--amp-plateHi), var(--amp-plate) 40%, var(--amp-tolexLo)); box-shadow: inset 0 1px 0 rgba(255,255,255,.12), 0 1px 0 rgba(255,255,255,.2); }
  .mscreen { order: 0; flex: 1 1 180px; min-width: 0; height: 84px; box-sizing: border-box; padding: 8px 12px; display: flex; flex-direction: column; gap: 6px; border-radius: 5px; background: var(--amp-tolexLo); box-shadow: inset 0 2px 8px #000, 0 0 0 1px var(--amp-chromeLo); }
  .mscreen svg { flex: 1; min-height: 0; width: 100%; opacity: .4; }
  .mscreen path { fill: none; stroke-width: 2; vector-effect: non-scaling-stroke; }
  .mscreen .grid { stroke: rgba(255,255,255,.1); stroke-width: 1; }
  .mscreen .ref { stroke: var(--amp-chrome); stroke-dasharray: 4 4; }
  .mscreen .fit { stroke: var(--amp-jewelHi); }
  /* contain: a long name must be cut on the screen, not widen the plate where it is sized by its content (Faces, Stomp) */
  .mmodel { flex: none; contain: inline-size; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 600 15px/1.25 ui-monospace, Menlo, Consolas, monospace; color: var(--amp-jewelHi); opacity: .55; }
  .mat.lit .mscreen svg, .mat.lit .mmodel { opacity: 1; }
  .mpanel .lamp { order: 1; }
  .mknobs { order: 2; flex: 1 1 100%; display: flex; flex-wrap: wrap; justify-content: space-evenly; gap: 10px 4px; }
  .mat :global(.legend) { font-size: 10px; letter-spacing: .08em; }

  /* ---- pedal ---- */
  .pedal { position: relative; width: 232px; }
  .nub { position: absolute; top: 70px; width: 9px; height: 34px; border-radius: 2px; background: radial-gradient(circle at 38% 32%, var(--amp-chromeHi), var(--amp-chrome) 52%, var(--amp-chromeLo)); box-shadow: 0 2px 3px rgba(0,0,0,.5); }
  .nub.l { left: -7px; } .nub.r { right: -7px; }
  .box { position: relative; box-sizing: border-box; width: 232px; height: 410px; padding: 16px; border-radius: 10px; display: flex; flex-direction: column; gap: 6px;
    background: radial-gradient(rgba(0,0,0,.07) 1px, transparent 1.4px) 0 0/5px 5px, linear-gradient(180deg, rgba(255,255,255,.3), rgba(255,255,255,0) 28%, rgba(0,0,0,.2)), var(--cat);
    box-shadow: 0 16px 28px rgba(0,0,0,.55), inset 0 0 0 2px rgba(0,0,0,.28), inset 0 2px 0 rgba(255,255,255,.4); }
  .head { display: flex; justify-content: space-between; align-items: center; padding: 0 4px; height: 20px; }
  .head .gem { width: 12px; height: 12px; }
  .tag { font: 800 10px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .2em; }
  /* minmax(0, ...): a long legend must not widen its column and push the next knob off the plate */
  .grid { flex: 1; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-content: center; justify-items: center; gap: 6px 0; }
  .grid.one { grid-template-columns: 1fr; }
  .grid.three { grid-template-columns: repeat(3, minmax(0, 1fr)); flex: none; align-content: start; }
  .cell.lone { grid-column: 1 / -1; }
  .tread { flex: 1; display: flex; margin-top: 4px; }
  .foot { margin: auto auto 0; width: 66px; height: 66px; padding: 0; border: 0; border-radius: 50%; display: grid; place-items: center; cursor: pointer; background: radial-gradient(circle at 38% 32%, var(--amp-chromeHi), var(--amp-chrome) 52%, var(--amp-chromeLo)); box-shadow: 0 5px 8px rgba(0,0,0,.5); }
  .foot:disabled { cursor: default; }
  .foot:focus-visible { outline: 3px solid color-mix(in srgb, var(--color-accent) 60%, transparent); outline-offset: 3px; }
  .foot[aria-pressed="false"] .dome { transform: translateY(2px); }
  .dome { width: 44px; height: 44px; border-radius: 50%; background: radial-gradient(circle at 38% 30%, var(--amp-chromeHi), var(--amp-chrome) 60%, var(--amp-chromeLo)); box-shadow: inset 0 -3px 5px rgba(0,0,0,.35), 0 1px 2px rgba(0,0,0,.5); }
  .plate-name { text-align: center; font: 800 15px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .16em; padding-top: 8px; }
  .pedal.geq { width: min(100%, 620px); }
  .geq .box { width: 100%; height: auto; padding: 14px 18px 16px; gap: 6px; border-radius: 8px;
    background: repeating-linear-gradient(90deg, rgba(255,255,255,.06) 0 1px, rgba(0,0,0,.04) 1px 3px), linear-gradient(180deg, rgba(255,255,255,.28), rgba(255,255,255,0) 30%, rgba(0,0,0,.18)), var(--cat); }
  .gjacks { display: flex; justify-content: space-around; padding: 0 40px; font: 700 11px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .08em; }
  .faders { display: flex; flex-wrap: wrap; justify-content: center; align-items: flex-start; gap: 8px 2px; padding: 12px 0 4px; }
  .lvl { margin-right: 2px; }
  /* Printed scale: five labels spaced over the 150 px slot, starting below the 9 px legend and the 6 px gap. */
  .gscale { height: 150px; margin-top: 15px; display: flex; flex-direction: column; justify-content: space-between; align-items: flex-end; width: 22px; font: 500 8.5px/0 "Helvetica Neue", Helvetica, Arial, sans-serif; }
  .gbase { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 16px; padding: 10px 8px 0; }
  .gbase .cbadge { margin: 0; justify-self: start; }
  .gbase .foot { margin: 0; }
  .gname { justify-self: start; font: 400 30px/1 "ITC Avant Garde Gothic", "Avant Garde", "Futura", "Century Gothic", "URW Gothic", sans-serif; }
  .geq :global(.fader .legend) { font: 700 10.5px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: 0; }
  .pedal :global(.legend) { font-size: 10px; }
  .pedal.wah :global(.legend) { font-size: 8.5px; }
  .pedal :global(.val) { padding: 2px 7px; font-size: 10px; }
  .jackrow { display: flex; justify-content: center; gap: 46px; height: 9px; }
  .jackrow i { width: 34px; height: 9px; border-radius: 3px 3px 0 0; background: linear-gradient(180deg, var(--amp-chromeHi), var(--amp-chrome) 50%, var(--amp-chromeLo)); box-shadow: inset 0 -1px 0 rgba(0,0,0,.4); }
  /* ---- chorus (compact sparkle box) ---- */
  .pedal.cho { width: 268px; }
  .cho .box { width: 100%; height: auto; min-height: 430px; padding: 14px 12px 16px; gap: 0; align-items: center; border-radius: 12px;
    background: radial-gradient(rgba(255,255,255,.35) .6px, transparent 1px) 0 0/4px 4px, radial-gradient(rgba(0,0,0,.12) .6px, transparent 1px) 2px 2px/5px 5px, linear-gradient(180deg, rgba(255,255,255,.18), rgba(255,255,255,0) 30%, rgba(0,0,0,.16)), var(--cat); }
  .crow { display: flex; justify-content: center; gap: 2px; align-self: stretch; }
  .crow.top { gap: 26px; margin-bottom: -4px; }
  .sidejack { position: absolute; z-index: 1; top: 110px; display: flex; flex-direction: column; gap: 6px; }
  .sidejack.l { left: -8px; } .sidejack.r { right: -8px; }
  .sidejack i { display: block; width: 9px; height: 22px; border-radius: 2px; background: radial-gradient(circle at 38% 32%, var(--amp-chromeHi), var(--amp-chrome) 52%, var(--amp-chromeLo)); box-shadow: 0 2px 3px rgba(0,0,0,.5); }
  .sidejack b { position: absolute; top: 60px; font: 500 11px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .08em; color: var(--face-ink); writing-mode: vertical-rl; }
  .sidejack.l b { left: 16px; transform: rotate(180deg); } .sidejack.r b { right: 16px; }
  .lens { margin-top: 18px; width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; background: radial-gradient(circle at 40% 35%, var(--amp-plateHi), var(--amp-tolexLo)); box-shadow: 0 1px 2px rgba(0,0,0,.5); }
  .lens i { width: 11px; height: 11px; border-radius: 50%; background: radial-gradient(circle at 40% 30%, rgba(255,255,255,.85), rgba(255,255,255,.25) 60%, rgba(0,0,0,.3)); }
  .lens.lit i { background: radial-gradient(circle at 40% 30%, var(--amp-jewelHi), var(--amp-jewel) 60%, var(--amp-tolexLo)); box-shadow: 0 0 12px 3px rgba(229,40,30,.55); }
  .cbadge { margin-top: 16px; padding: 5px 14px 4px; border: 3.5px solid var(--face-ink); border-radius: 11px; font: 900 24px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .01em; transform: scaleX(1.28); }
  .cho .foot { margin: 18px auto 0; }
  .cname { margin-top: auto; padding-top: 14px; max-width: 230px; text-align: center; font: 400 36px/.9 "ITC Avant Garde Gothic", "Avant Garde", "Futura", "Century Gothic", "URW Gothic", sans-serif; letter-spacing: 0; }
  .cho :global(.legend) { font: 400 14px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: 0; }
  .cho :global(.end) { font: 400 9px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: 0; }
  /* ---- phaser (one-knob script box) ---- */
  .pedal.pha { width: 232px; }
  .pha .box { width: 100%; height: auto; min-height: 410px; padding: 22px 16px 16px; gap: 0; align-items: center; border-radius: 12px;
    background: linear-gradient(180deg, rgba(255,255,255,.3), rgba(255,255,255,0) 26%, rgba(0,0,0,.14)), var(--cat); }
  .pha .sidejack { top: 150px; }
  .pha .sidejack b { top: -10px; }
  .pha .lens { margin-top: 36px; }
  .pha .foot { margin: 22px auto 0; }
  .pname { margin-top: auto; padding-top: 10px; text-align: center; font: 400 44px/1 "Snell Roundhand", "Apple Chancery", "Brush Script MT", "Segoe Script", cursive; }
  .pha :global(.legend) { font: 700 13px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .02em; }
  /* ---- delay (studio layout) ---- */
  .pedal.dly { width: min(100%, 560px); }
  .dly .jackrow { gap: 40px; }
  .dly .box { width: 100%; height: auto; padding: 18px 20px 16px; gap: 6px; border-radius: 10px;
    background: linear-gradient(180deg, rgba(255,255,255,.2), rgba(255,255,255,0) 30%, rgba(0,0,0,.22)), repeating-linear-gradient(90deg, rgba(255,255,255,.03) 0 1px, transparent 1px 3px), var(--cat); }
  /* Beside each other where both fit; in a narrow editor the display and the rotary go above the knobs, which keep their size.
     Wrapping, not a media query: Faces and the Stomp board draw the plate at its full width on a phone too. */
  .dgrid { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; }
  .dleft { flex: none; width: 150px; display: flex; flex-direction: column; align-items: center; gap: 12px; }
  .dwin { align-self: stretch; height: 40px; box-sizing: border-box; padding: 7px 8px; border-radius: 4px; background: var(--amp-tolexLo); box-shadow: inset 0 2px 6px #000, 0 1px 0 rgba(255,255,255,.3); }
  .dknobs { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
  .drow { position: relative; display: flex; justify-content: space-around; }
  .drow > :global(.col) { min-width: 0; } /* on the narrowest phones the knobs move closer together */
  .dmod { position: absolute; left: 75%; bottom: 1px; transform: translateX(-50%); display: flex; align-items: center; gap: 4px; font: 600 8px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .12em; }
  .dmod i { width: 6px; height: 6px; border-radius: 50%; background: var(--amp-tolexLo); }
  .dmod.on i { background: var(--amp-jewelHi); box-shadow: 0 0 6px 1px rgba(229,40,30,.6); }
  .dname { flex: 1; text-align: right; padding: 0 10px 14px; }
  .dname span { display: inline-block; transform: scaleX(1.35); transform-origin: right; font: 800 30px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .02em; color: transparent; -webkit-text-stroke: 1.6px var(--face-ink); }
  .dly :global(.legend) { font: 700 12px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .02em; }
  .dly :global(.rlab) { font: 600 8.5px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .02em; text-transform: uppercase; }
  .dly :global(.vsel-h) { font: 700 12px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .02em; }
  .dbase { display: flex; align-items: flex-end; gap: 14px; padding: 6px 6px 0; }
  .dsw { display: flex; flex-direction: column; align-items: center; gap: 8px; }
  .dlamp { display: flex; align-items: center; gap: 6px; font: 700 15px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; }
  .dlamp .gem { width: 12px; height: 12px; }
  .dly .foot { margin: 0; width: 58px; height: 58px; }
  .dly .foot .dome { width: 38px; height: 38px; }
  /* ---- pitch (pitch-shifter layout) ---- */
  .pedal.pit { width: 268px; }
  .pit .box { width: 100%; height: auto; min-height: 450px; padding: 14px 12px 14px; gap: 0; align-items: stretch; border-radius: 12px; overflow: hidden;
    background: linear-gradient(180deg, rgba(255,255,255,.3), rgba(255,255,255,0) 30%), var(--cat); }
  .pit .sidejack { top: 214px; }
  .pit .sidejack b { top: auto; bottom: 34px; color: var(--face-ink); }
  .pit .sidejack.r b { top: 52px; bottom: auto; color: var(--amp-cream); }
  .prow { display: flex; justify-content: space-around; align-items: flex-start; padding-top: 10px; }
  .pit :global(.legend) { font: 700 12px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .04em; }
  .pit :global(.num.mk) { font: 600 8.5px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; }
  .ptoggle { position: relative; z-index: 1; display: flex; flex-direction: column; align-items: center; gap: 3px; margin: 4px auto 0; }
  .ptoggle button { padding: 0; border: 0; background: none; color: var(--face-ink); font: 700 9.5px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .04em; opacity: .55; cursor: pointer; }
  .ptoggle button[aria-checked="true"] { opacity: 1; }
  .ptoggle button:disabled { cursor: default; }
  .ptoggle button:focus-visible { outline: 2px solid color-mix(in srgb, var(--color-accent) 60%, transparent); outline-offset: 1px; }
  .bat { position: relative; width: 16px; height: 16px; border-radius: 50%; background: radial-gradient(circle at 40% 35%, var(--amp-chromeHi), var(--amp-chrome) 55%, var(--amp-chromeLo)); box-shadow: 0 1px 2px rgba(0,0,0,.5); }
  .bat.live { cursor: pointer; }
  .bat i { position: absolute; left: 5px; bottom: 7px; width: 6px; height: 16px; border-radius: 3px; background: linear-gradient(90deg, var(--amp-chromeLo), var(--amp-chromeHi), var(--amp-chromeLo)); transform-origin: 50% 100%; }
  .bat.down i { bottom: auto; top: 7px; transform-origin: 50% 0; }
  .ppanel { position: relative; margin: 6px -12px -14px; padding: 62px 18px 14px; flex: 1; display: grid; grid-template-columns: 1fr 70px; grid-template-rows: auto auto auto auto; column-gap: 8px; align-items: center;
    background: linear-gradient(166deg, transparent 0 15%, var(--amp-tolexLo) 15.2%); color: var(--amp-cream); }
  .fork { grid-column: 2; grid-row: 1 / 4; width: 62px; height: 150px; align-self: start; }
  .pword { grid-column: 1; grid-row: 1; display: flex; flex-direction: column; font: 700 34px/.95 "Copperplate", "Copperplate Gothic Bold", "Rockwell", "Georgia", serif; letter-spacing: .02em; text-transform: uppercase; }
  .pword .w2 { color: var(--cat); }
  .pit .lens { grid-column: 1; grid-row: 2; margin: 14px 0 0 6px; }
  .pit .foot { grid-column: 1 / -1; grid-row: 3; margin: 8px auto 0; }
  .ptag { grid-column: 1 / -1; grid-row: 4; margin-top: 12px; text-align: center; font: 300 22px/1 "Avenir Next", "Futura", "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: -.01em; }
  /* reverb on the studio layout: cream ink and a rounded script-like wordmark */
  .dly.sky { --face-ink: var(--amp-cream); }
  .sky .dname span { transform: none; color: var(--amp-cream); -webkit-text-stroke: 0; font: 700 40px/1 "Arial Rounded MT Bold", "Avenir Next", "Helvetica Rounded", "Nunito", Arial, sans-serif; letter-spacing: -.02em; text-shadow: 0 1px 1px rgba(0,0,0,.25); }
  /* ---- overdrive (boutique layout) ---- */
  .pedal.drv { width: 250px; }
  .drv .sidejack { top: 250px; }
  .drv .box { width: 100%; height: auto; min-height: 440px; padding: 14px 10px 16px; gap: 0; align-items: center; border-radius: 10px; overflow: hidden;
    background: radial-gradient(rgba(255,255,255,.12) .6px, transparent 1px) 0 0/3px 3px, linear-gradient(180deg, rgba(255,255,255,.14), rgba(0,0,0,0) 30%, rgba(0,0,0,.28)), var(--cat); }
  /* An engraved dial behind the name: rings and ticks, faint. */
  .engrave { position: absolute; left: 50%; top: 262px; width: 230px; height: 230px; margin: -115px 0 0 -115px; border-radius: 50%; opacity: .2; pointer-events: none;
    background: radial-gradient(circle, transparent 0 58%, var(--face-ink) 58% 59%, transparent 59% 66%, var(--face-ink) 66% 66.8%, transparent 67% 69%, var(--face-ink) 69% 69.6%, transparent 70%); }
  .engrave::before { content: ""; position: absolute; inset: 0; border-radius: 50%; background: repeating-conic-gradient(var(--face-ink) 0 .7deg, transparent .7deg 6deg);
    -webkit-mask: radial-gradient(circle, transparent 0 59.5%, #000 60% 65.5%, transparent 66%); mask: radial-gradient(circle, transparent 0 59.5%, #000 60% 65.5%, transparent 66%); }
  .krow { position: relative; display: flex; justify-content: space-between; align-self: stretch; padding: 0 2px; }
  .krow.low { align-items: flex-start; padding: 0 8px; margin-top: 2px; }
  .krow.low .lens { margin-top: 22px; }
  .drv :global(.legend) { font: 600 10.5px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .04em; }
  .dplate { position: relative; margin-top: 26px; display: flex; flex-direction: column; align-items: center; gap: 4px; }
  .dt { padding: 5px 12px 3px; border-top: 2px solid var(--face-ink); border-bottom: 2px solid var(--face-ink); box-shadow: 0 -4px 0 -2.5px var(--face-ink), 0 4px 0 -2.5px var(--face-ink); font: 400 28px/1 "Trajan Pro", "Trajan Pro 3", "Optima", "Cinzel", "Times New Roman", serif; letter-spacing: .06em; }
  .ds { font: 400 12px/1 "Trajan Pro", "Optima", "Times New Roman", serif; letter-spacing: .3em; }
  .drv .foot { position: relative; margin: 22px auto 0; }
  /* ---- flanger (black panel in a hammered frame) ---- */
  .pedal.flg { width: 272px; --face-ink: var(--amp-cream); }
  .flg .sidejack { top: 220px; }
  .flg .sidejack b { color: var(--amp-tolexLo); top: -72px; font-weight: 700; }
  .flg .sidejack.l b { left: 13px; } .flg .sidejack.r b { right: 13px; top: -56px; }
  .flg .box { width: 100%; height: auto; min-height: 440px; padding: 22px 22px 20px; border-radius: 10px;
    background: radial-gradient(rgba(255,255,255,.45) .8px, transparent 1.4px) 0 0/5px 5px, radial-gradient(rgba(0,0,0,.25) 1px, transparent 1.6px) 2px 3px/7px 6px, linear-gradient(180deg, rgba(255,255,255,.25), rgba(0,0,0,.15)), var(--cat); }
  .fpanel { flex: 1; display: flex; flex-direction: column; align-items: center; padding: 18px 10px 12px; border-radius: 18px 18px 10px 10px; background: var(--amp-tolexLo);
    box-shadow: inset 0 0 0 3px var(--amp-tolexLo), inset 0 0 0 5px var(--cat), 0 1px 0 rgba(255,255,255,.3); }
  .frow { display: flex; justify-content: space-around; align-self: stretch; }
  .flg :global(.knob) { box-shadow: 0 6px 10px rgba(0,0,0,.8), inset 0 1px 0 rgba(255,255,255,.25), 0 0 0 1.5px rgba(255,255,255,.14); }
  .flg :global(.legend) { font: 700 12px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .02em; color: var(--amp-cream); }
  .flg .lens { margin-top: 6px; }
  /* The lettering is painted with a background clipped to the text, so its box must take in ascenders and descenders. */
  .fword { display: flex; flex-direction: column; align-items: center; margin-top: 0; }
  .fscript { align-self: flex-start; margin: 0 0 -14px 12px; font: 400 26px/1 "Snell Roundhand", "Apple Chancery", "Brush Script MT", "Segoe Script", cursive; color: var(--cat); }
  /* Heavy geometric lowercase with two horizontal slots cut through the middle of the letters, after the lettering on the reference. */
  .fbig { max-width: 230px; text-align: center; font: 900 50px/1.25 "Futura", "Avenir Next", "Century Gothic", "Arial Black", sans-serif; letter-spacing: -.02em; overflow-wrap: anywhere; padding: 0 .06em;
    color: transparent; background: linear-gradient(180deg, var(--amp-cream) 0 50%, transparent 50% 54%, var(--amp-cream) 54% 66%, transparent 66% 70%, var(--amp-cream) 70%); -webkit-background-clip: text; background-clip: text; }
  .flg .foot { margin: 6px auto 0; }
  .ftag { margin-top: auto; padding-top: 12px; font: 400 18px/1 "Avenir Next", "Futura", "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .02em; color: var(--amp-cream); }
  /* ---- studio compressor ---- */
  .pedal.stu { width: 250px; }
  .stu .jackrow { gap: 54px; }
  .stu .box { width: 100%; height: auto; min-height: 440px; padding: 12px 12px 16px; gap: 0; align-items: center; border-radius: 10px;
    background: repeating-linear-gradient(90deg, rgba(255,255,255,.07) 0 1px, rgba(0,0,0,.04) 1px 3px), linear-gradient(180deg, rgba(255,255,255,.3), rgba(255,255,255,0) 35%, rgba(0,0,0,.16)), var(--cat); }
  .spanel { align-self: stretch; padding: 8px 4px 6px; border-radius: 22px; background: var(--amp-tolexLo); box-shadow: inset 0 0 0 2px rgba(255,255,255,.12), 0 1px 0 rgba(255,255,255,.4); display: flex; flex-direction: column; gap: 2px; }
  .srow { display: flex; justify-content: space-around; }
  .srow + .srow { border-top: 1.5px solid rgba(255,255,255,.55); padding-top: 4px; }
  .stu :global(.legend) { font: 500 12.5px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .03em; color: var(--amp-cream); }
  .sname { margin-top: 10px; display: flex; flex-direction: column; align-items: center; gap: 2px; }
  .sn { font: 800 italic 32px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: -.03em; }
  .sc { padding: 2px 8px; border-top: 1.5px solid var(--face-ink); border-bottom: 1.5px solid var(--face-ink); font: 600 9px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .14em; }
  .stu .lens { margin-top: 14px; }
  .lens.amber.lit i { background: radial-gradient(circle at 40% 30%, var(--amp-goldHi), var(--amp-gold) 60%, var(--amp-goldLo)); box-shadow: 0 0 12px 3px color-mix(in srgb, var(--amp-gold) 60%, transparent); }
  .soval { margin-top: 12px; padding: 5px 18px; border: 1.5px solid var(--face-ink); border-radius: 50%; font: 600 13px/1 "Trajan Pro", "Optima", "Times New Roman", serif; letter-spacing: .14em; }
  .stu .foot { margin: 16px auto 0; }
  /* ---- two-knob compressor (on the chorus box) ---- */
  .pedal.dyn { width: 250px; }
  .dyn .crow { gap: 8px; }
  .dyn .cbadge { margin-top: 22px; }
  .dyn .lens { margin-top: 14px; }
  .dyn .foot { margin: 14px auto 0; }
  .dyn :global(.legend) { font: 500 13px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .02em; }
  /* ---- noise gate (compact pedal with a rubber pad) ---- */
  .pedal.gat { width: 244px; }
  .gat .sidejack { top: 196px; }
  .gat .box { width: 100%; height: auto; min-height: 440px; padding: 12px 12px 0; gap: 0; border-radius: 12px 12px 8px 8px; overflow: visible;
    background: linear-gradient(180deg, rgba(255,255,255,.32), rgba(255,255,255,0) 30%, rgba(0,0,0,.12)), var(--cat); }
  .gwin { position: relative; padding: 18px 6px 8px; border-radius: 6px; background: var(--amp-tolexLo); color: var(--amp-cream); box-shadow: inset 0 1px 3px #000, 0 1px 0 rgba(255,255,255,.35); }
  .gcheck { position: absolute; top: 4px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 5px; font: 600 9px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .06em; }
  .gcheck .gem { width: 8px; height: 8px; }
  .gknobs { display: flex; justify-content: space-between; gap: 8px; padding: 0 2px; align-items: flex-start; --face-ink: var(--amp-cream); }
  .gat :global(.legend) { font: 600 11px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .02em; color: var(--amp-cream); }
  .gat :global(.end) { font: 500 7.5px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; color: var(--amp-cream); }
  .gmode { width: 66px; margin: -6px 16px 0 0; }
  .gmode :global(.rotary) { width: 66px; height: 74px; --r: 30px; }
  .gmode :global(.rlab) { font: 500 8px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; text-transform: uppercase; color: var(--amp-cream); top: 46px; }
  .gmode :global(.rknob) { top: 46px; }
  .gmode :global(.vsel-h) { font: 600 11px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; color: var(--amp-cream); order: 2; }
  /* The MODE knob matches the boss knobs: knurled white skirt, flat top, black line to the edge. */
  .gmode :global(.rbody) { background: repeating-conic-gradient(rgba(0,0,0,.16) 0 2deg, rgba(255,255,255,.5) 2deg 4deg), radial-gradient(circle at 50% 40%, var(--color-white), var(--amp-cream) 60%, var(--amp-chrome));
    box-shadow: 0 5px 0 -1px var(--amp-chromeLo), 0 9px 10px rgba(0,0,0,.6), inset 0 -3px 4px rgba(0,0,0,.25); }
  .gmode :global(.rbody::before) { inset: 9%; background: radial-gradient(circle at 45% 35%, var(--color-white) 55%, var(--amp-cream)); box-shadow: 0 1px 1px rgba(0,0,0,.25), inset 0 -1px 2px rgba(0,0,0,.12); }
  .gmode :global(.rbody i) { z-index: 1; top: 10%; width: 3px; height: 40%; margin-left: -1.5px; border-radius: 1px; background: var(--amp-tolexLo); }
  /* A dot beside MIN and MAX, as printed on the reference. */
  .gat :global(.end.l::after), .gat :global(.end.r::before) { content: ""; display: inline-block; width: 4px; height: 4px; margin: 0 3px; border-radius: 50%; background: var(--amp-cream); vertical-align: 1px; }
  .garrows { display: flex; justify-content: space-between; margin: 16px -2px 0; font: 700 14px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .01em; }
  .gtitle { display: flex; flex-direction: column; margin-top: 10px; padding: 0 4px; }
  .gn { font: 500 27px/1 "ITC Avant Garde Gothic", "Avant Garde", "Futura", "Century Gothic", "URW Gothic", sans-serif; letter-spacing: -.01em; }
  .gm { align-self: flex-end; font: 700 18px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; }
  /* The rubber pad is the whole lower face, and it is the footswitch. */
  .pad { position: relative; margin: 12px -4px 0; height: 150px; padding: 0; border: 0; border-radius: 6px 6px 2px 2px; cursor: pointer;
    background: linear-gradient(180deg, rgba(255,255,255,.06), rgba(0,0,0,.2)), var(--amp-tolex); box-shadow: inset 0 2px 0 rgba(255,255,255,.08), 0 3px 6px rgba(0,0,0,.5); }
  .pad:disabled { cursor: default; }
  .pad:focus-visible { outline: 3px solid color-mix(in srgb, var(--color-accent) 60%, transparent); outline-offset: 3px; }
  .pad[aria-pressed="false"] { transform: translateY(1px); }
  .ridges { position: absolute; inset: 22px 18px 50px; border-radius: 4px; background: repeating-linear-gradient(180deg, rgba(255,255,255,.06) 0 2px, rgba(0,0,0,.25) 2px 5px); box-shadow: inset 0 0 0 1px rgba(255,255,255,.05); }
  .thumb { display: block; width: 36px; height: 14px; margin: 0 auto -10px; border-radius: 0 0 6px 6px; background: repeating-linear-gradient(90deg, var(--amp-tolex) 0 2px, var(--amp-tolexLo) 2px 4px); }
  /* ---- slide switch (Classic Pitch's algorithm, Pickup Sim's input) ---- */
  .slide { display: grid; grid-template-columns: 14px auto; column-gap: 6px; align-items: stretch; --row: 15px; }
  .slot { position: relative; height: calc(var(--n) * var(--row)); border-radius: 4px; background: var(--amp-tolexLo); box-shadow: inset 0 1px 3px #000, 0 1px 0 rgba(255,255,255,.35); }
  .slot i { position: absolute; left: 2px; right: 2px; top: calc(var(--i) * var(--row) + 2px); height: calc(var(--row) - 4px); border-radius: 2px; background: linear-gradient(180deg, var(--amp-chromeHi), var(--amp-chrome) 50%, var(--amp-chromeLo)); transition: top .12s; }
  .snames { display: flex; flex-direction: column; }
  .snames button { height: var(--row); padding: 0; border: 0; background: none; color: var(--face-ink); text-align: left; white-space: nowrap; text-transform: uppercase; font: 600 8.5px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .02em; opacity: .62; cursor: pointer; }
  .snames button[aria-checked="true"] { opacity: 1; font-weight: 800; }
  .snames button:disabled { cursor: default; }
  .snames button:focus-visible { outline: 2px solid color-mix(in srgb, var(--color-accent) 60%, transparent); outline-offset: 1px; }
  .slabel { grid-column: 1 / -1; margin-top: 6px; font: 700 11px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .02em; }
  /* ---- Dual Detune (twin-voice detuner) ---- */
  .pedal.det { width: 300px; }
  .det .box { width: 100%; height: auto; min-height: 430px; padding: 26px 16px 18px; gap: 8px; border-radius: 10px;
    background: linear-gradient(180deg, rgba(255,255,255,.3), rgba(255,255,255,0) 30%, rgba(0,0,0,.14)), var(--cat); }
  .voice { display: flex; align-items: center; justify-content: space-between; padding: 4px 6px 9px 10px; border-radius: 8px; background: var(--amp-tolexLo); box-shadow: inset 0 1px 3px #000, 0 1px 0 rgba(255,255,255,.4); --face-ink: var(--amp-cream); }
  .vno { width: 18px; color: var(--cat); font: 800 24px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; }
  .det :global(.legend) { font: 600 10.5px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .04em; }
  .det :global(.knob), .bnd :global(.knob) { box-shadow: 0 6px 10px rgba(0,0,0,.6), inset 0 1px 0 rgba(255,255,255,.25), 0 0 0 1.5px rgba(255,255,255,.14); }
  .dtname { position: relative; margin-top: 6px; height: 62px; display: grid; place-items: center; font: 700 29px/1 "Avenir Next", "Futura", "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: -.01em; }
  .dtname svg { position: absolute; inset: 0; width: 100%; height: 100%; fill: none; stroke: var(--face-ink); stroke-width: 1.5; opacity: .22; }
  .dtname .b { stroke: var(--amp-jewel); opacity: .9; }
  .dtname span { position: relative; }
  .dtbase { margin-top: auto; display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; padding: 0 12px; }
  .det .lens { margin: 0; } .det .foot { margin: 0; }
  .ptag2 { justify-self: end; font: 800 11px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .14em; }
  /* ---- Classic Pitch (treadle bender) ---- */
  .pedal.bnd { width: 400px; }
  .bnd .box { width: 100%; height: auto; min-height: 480px; padding: 18px; gap: 16px; flex-direction: row; border-radius: 12px;
    background: radial-gradient(rgba(0,0,0,.08) .7px, transparent 1.1px) 0 0/4px 4px, linear-gradient(180deg, rgba(255,255,255,.28), rgba(255,255,255,0) 28%, rgba(0,0,0,.18)), var(--cat); }
  .bleft { flex: 1; display: flex; flex-direction: column; align-items: flex-start; gap: 12px; min-width: 0; }
  .bknobs { align-self: stretch; display: grid; grid-template-columns: 1fr 1fr; justify-items: center; gap: 8px 0; }
  .bnd :global(.legend) { font: 700 11px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .02em; }
  /* Fills the empty cell beside an odd knob (Flex), else its own row; the box keeps one height in both modes. */
  .bnd .slide { --row: 18px; margin: 14px 0 0 10px; justify-self: start; } .bnd .snames button { font-size: 11px; }
  .bname { margin: auto 0 0 8px; display: flex; flex-direction: column; font: 900 italic 33px/.92 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: -.04em; }
  .bbase { display: flex; align-items: center; gap: 16px; margin-left: 8px; }
  .bnd .foot, .bnd .lens { margin: 0; }
  .bright { flex: none; width: 168px; display: flex; flex-direction: column; align-items: center; gap: 7px; }
  @media (max-width: 480px) { .pedal.bnd { width: 298px; } .bright { width: 104px; } .bnd .box { padding: 16px 12px; gap: 8px; } }
  .bright .tread { align-self: stretch; margin: 0; }
  .bright.idle .tread { opacity: .45; }
  .blab { display: flex; align-items: center; gap: 5px; font: 800 10px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .14em; }
  .blab i { width: 8px; height: 8px; border-radius: 50%; background: var(--amp-tolexLo); }
  .blab i.on { background: var(--amp-jewelHi); box-shadow: 0 0 7px 2px rgba(229,40,30,.6); }
  /* ---- Pickup Sim ---- */
  .pedal.pku { width: 268px; }
  .pku .box { width: 100%; height: auto; min-height: 470px; padding: 16px 14px 16px; gap: 0; align-items: center; border-radius: 12px;
    background: repeating-linear-gradient(90deg, rgba(255,255,255,.1) 0 1px, rgba(0,0,0,.05) 1px 3px), linear-gradient(180deg, rgba(255,255,255,.3), rgba(255,255,255,0) 30%, rgba(0,0,0,.2)), var(--cat); }
  .pkwin { align-self: stretch; height: 72px; box-sizing: border-box; padding: 9px 12px; display: grid; grid-template-rows: 1fr 1fr; gap: 8px; border-radius: 5px; background: var(--amp-tolexLo); box-shadow: inset 0 2px 6px #000, 0 1px 0 rgba(255,255,255,.4); }
  .pkwin :global(svg) { min-height: 0; }
  .pkdial { margin-top: 10px; }
  .pkdial :global(.vsel) { flex-direction: column-reverse; gap: 0; }
  .pkdial :global(.vsel-h), .pku :global(.legend) { font: 700 11px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .02em; }
  .pkdial :global(.rotary) { width: 124px; height: 118px; --r: 54px; }
  .pkdial :global(.tick) { top: 60px; }
  .pkdial :global(.rknob) { top: 60px; width: 88px; height: 88px; margin: -44px 0 0 -44px; }
  .pkdial :global(.rbody i) { top: 4px; width: 4px; height: 20px; margin-left: -2px; }
  .pkrow { align-self: stretch; display: flex; justify-content: space-between; align-items: flex-end; margin-top: 12px; }
  .pkbase { align-self: stretch; display: flex; align-items: center; justify-content: space-between; margin-top: 14px; padding: 0 4px; }
  .pkbase svg { width: 92px; fill: var(--amp-tolexLo); } .pkbase circle { fill: var(--amp-chrome); }
  .pku .lens { margin: 0; } .pku .foot { margin: -6px auto 0; }
  .pkname { margin-top: auto; padding-top: 12px; font: 400 30px/1 "ITC Avant Garde Gothic", "Avant Garde", "Futura", "Century Gothic", "URW Gothic", sans-serif; }
</style>
