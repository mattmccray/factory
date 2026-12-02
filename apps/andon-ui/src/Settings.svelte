<script lang="ts">
  // The Mac app's Settings window: a General section with "Show status bar" and "Show Merged column"
  // (063), and a T3 Code section
  // (036) with what the needs-human box's Approve and the sheets' Copy do besides copying: "Open a
  // draft in T3 Code", "Send in T3 Code right away", or "Copy only". Without `t3` the choices are
  // grayed out and a line says T3 Code wasn't found. The settings are the Mac app's: the view reads
  // them (getSettings), asks for each change at once with no Save button (setSetting), and follows
  // status bar and Merged column changes made elsewhere (the View menu, ⌘/) through their pushed events.
  // A Ribbon section (brief andon-ribbon-window) holds the Ribbon's Style (Capsules, Bare), Align
  // (Left, Center, Right), and Edge (Top, Bottom); a choice made in the Ribbon's own menu arrives as
  // the pushed `ribbon` event.
  // settings.ts and sidebar.ts hold the logic; this only lays it out. The board's window frame
  // (sidebar, toolbar, drag regions) doesn't apply here: the window has a standard title bar.
  import { onMount } from 'svelte';
  import { RIBBON_EVENT, ribbonPush } from './ribbon';
  import type { RibbonAlign, RibbonEdge, RibbonStyle } from './ribbon';
  import { HANDOFF_CHOICES, RIBBON_ALIGN_CHOICES, RIBBON_EDGE_CHOICES, RIBBON_STYLE_CHOICES, settingsCaller, showsMerged, showsStatusBar, withRibbonPush } from './settings';
  import type { HandoffMode, Settings } from './settings';
  import { MERGED_EVENT, STATUS_BAR_EVENT, mergedHidden, pushSubscriber, shellMode, statusBarHidden } from './sidebar';

  const mode = shellMode(window.location.search);
  const host: unknown = Reflect.get(window, 'tiny');
  const api = settingsCaller(mode, host);
  // null until the Mac app answers: the controls stay disabled rather than guess.
  let settings = $state<Settings | null>(null);

  onMount(() => {
    // Subscribe first, so a change pushed while the first answer is on its way isn't lost.
    const subscribe = pushSubscriber(mode, host);
    const off = subscribe?.(STATUS_BAR_EVENT, (data) => {
      const hidden = statusBarHidden(data);
      if (hidden !== null && settings !== null) settings = { ...settings, statusBarHidden: hidden };
    });
    const offMerged = subscribe?.(MERGED_EVENT, (data) => {
      const hidden = mergedHidden(data);
      if (hidden !== null && settings !== null) settings = { ...settings, mergedHidden: hidden };
    });
    const offRibbon = subscribe?.(RIBBON_EVENT, (data) => {
      const push = ribbonPush(data);
      if (push !== null && settings !== null) settings = withRibbonPush(settings, push);
    });
    void api?.get().then((s) => {
      if (s !== null) settings = s;
    });
    return () => {
      off?.();
      offMerged?.();
      offRibbon?.();
    };
  });

  async function onchange(e: Event & { currentTarget: HTMLInputElement }): Promise<void> {
    const show = e.currentTarget.checked;
    if (settings !== null) settings = { ...settings, statusBarHidden: !show };
    const after = await api?.setStatusBarHidden(!show);
    if (after !== undefined && after !== null) settings = after;
  }

  async function onmerged(e: Event & { currentTarget: HTMLInputElement }): Promise<void> {
    const show = e.currentTarget.checked;
    if (settings !== null) settings = { ...settings, mergedHidden: !show };
    const after = await api?.setMergedHidden(!show);
    if (after !== undefined && after !== null) settings = after;
  }

  async function choose(choice: HandoffMode): Promise<void> {
    if (settings === null) return;
    settings = { ...settings, t3Handoff: choice };
    const after = await api?.setT3Handoff(choice);
    if (after !== undefined && after !== null) settings = after;
  }

  async function chooseStyle(value: RibbonStyle): Promise<void> {
    if (settings === null) return;
    settings = { ...settings, ribbonStyle: value };
    const after = await api?.setRibbonStyle(value);
    if (after !== undefined && after !== null) settings = after;
  }

  async function chooseAlign(value: RibbonAlign): Promise<void> {
    if (settings === null) return;
    settings = { ...settings, ribbonAlign: value };
    const after = await api?.setRibbonAlign(value);
    if (after !== undefined && after !== null) settings = after;
  }

  async function chooseEdge(value: RibbonEdge): Promise<void> {
    if (settings === null) return;
    settings = { ...settings, ribbonEdge: value };
    const after = await api?.setRibbonEdge(value);
    if (after !== undefined && after !== null) settings = after;
  }

  const t3Off = $derived(settings === null || !settings.t3Found);
</script>

<svelte:head><title>Settings</title></svelte:head>

<main class="settings">
  <section class="set-group" aria-labelledby="set-general">
    <h2 id="set-general">General</h2>
    <div class="set-box">
      <label class="set-row">
        <input type="checkbox" checked={settings !== null && showsStatusBar(settings)} disabled={settings === null} {onchange} />
        <span>Show status bar</span>
      </label>
      <label class="set-row">
        <input type="checkbox" checked={settings !== null && showsMerged(settings)} disabled={settings === null} onchange={onmerged} />
        <span>Show Merged column</span>
      </label>
    </div>
  </section>
  <section class="set-group" aria-labelledby="set-t3">
    <h2 id="set-t3">T3 Code</h2>
    <div class="set-box">
      <div class="set-choices" role="radiogroup" aria-labelledby="set-t3-what" aria-describedby={settings !== null && !settings.t3Found ? 'set-t3-missing' : undefined}>
        <p class="set-what" id="set-t3-what">What Approve, Rework, and Abandon do. The command is always copied too.</p>
        {#each HANDOFF_CHOICES as c (c.mode)}
          <label class="set-row">
            <input type="radio" name="t3Handoff" value={c.mode} checked={settings !== null && settings.t3Handoff === c.mode} disabled={t3Off} onchange={() => choose(c.mode)} />
            <span>{c.label}</span>
          </label>
        {/each}
      </div>
      {#if settings !== null && !settings.t3Found}<p class="set-note" id="set-t3-missing">T3 Code wasn't found.</p>{/if}
    </div>
  </section>
  <section class="set-group" aria-labelledby="set-ribbon">
    <h2 id="set-ribbon">Ribbon</h2>
    <div class="set-box">
      <div class="set-choices set-inline" role="radiogroup" aria-labelledby="set-ribbon-style">
        <p class="set-what" id="set-ribbon-style">Style</p>
        {#each RIBBON_STYLE_CHOICES as c (c.value)}
          <label class="set-row">
            <input type="radio" name="ribbonStyle" value={c.value} checked={settings !== null && settings.ribbonStyle === c.value} disabled={settings === null} onchange={() => chooseStyle(c.value)} />
            <span>{c.label}</span>
          </label>
        {/each}
      </div>
      <div class="set-choices set-inline" role="radiogroup" aria-labelledby="set-ribbon-align">
        <p class="set-what" id="set-ribbon-align">Align</p>
        {#each RIBBON_ALIGN_CHOICES as c (c.value)}
          <label class="set-row">
            <input type="radio" name="ribbonAlign" value={c.value} checked={settings !== null && settings.ribbonAlign === c.value} disabled={settings === null} onchange={() => chooseAlign(c.value)} />
            <span>{c.label}</span>
          </label>
        {/each}
      </div>
      <div class="set-choices set-inline" role="radiogroup" aria-labelledby="set-ribbon-edge">
        <p class="set-what" id="set-ribbon-edge">Edge</p>
        {#each RIBBON_EDGE_CHOICES as c (c.value)}
          <label class="set-row">
            <input type="radio" name="ribbonEdge" value={c.value} checked={settings !== null && settings.ribbonEdge === c.value} disabled={settings === null} onchange={() => chooseEdge(c.value)} />
            <span>{c.label}</span>
          </label>
        {/each}
      </div>
    </div>
  </section>
</main>
