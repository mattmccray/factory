<script lang="ts">
  // The Mac app's mini mode view (100), in the desk widget's A2 look (092): a small glass panel
  // floating over other windows, one row per project with live work, each job a 4-segment pill,
  // epics' members in a bracket, a footer with the needs-you, live, and merged counts. It follows the
  // service's live stream as the board does (live.ts) and keeps watching merges (widget.ts
  // `watchMerges`), so a pill changes color in place, a new one grows in, a just-merged one goes
  // green and then shrinks away, and the rows reflow. A hovered (or focused) pill shows its tooltip
  // inside the glass. Clicking a pill goes back to the full app on that job; right-clicking a pill
  // or an epic's bracket shows the board's job or epic menu; double-clicking the glass, or its expand
  // button (shown in the corner on hover), goes back to the full app; a single click on the glass
  // does nothing; pressing on the glass and moving drags the window. After every change in height
  // (and after a drag) the page tells the Mac app its glass's height, so the window fits it and its
  // place is remembered. widget.ts holds the logic; this only lays it out. In a browser it renders,
  // and clicks do nothing.
  import { onMount } from 'svelte';
  import { flip } from 'svelte/animate';
  import { fade, scale } from 'svelte/transition';
  import type { Fetcher } from './api';
  import { startLive } from './live';
  import { motionMs } from './motion';
  import { ALL, boardJobs } from './projects';
  import { shellMode } from './sidebar';
  import { emptyState } from './state';
  import type { UiState } from './state';
  import { fitHeight, footerText, glassRelease, miniMenuArmer, pillLabel, pillOpens, pressMove, pressStart, tipPlace, watchMerges, watchStart, widgetCaller, widgetView } from './widget';
  import type { Pill, Press, RowItem } from './widget';

  const mac = widgetCaller(shellMode(window.location.search), Reflect.get(window, 'tiny'));
  const fetcher: Fetcher = (path) => fetch(path, { cache: 'no-store' });

  let ui = $state.raw<UiState>(emptyState());
  let watch = $state.raw(watchStart());
  const view = $derived(widgetView(ui, watch));
  const foot = $derived(footerText(view.footer));
  const itemKey = (item: RowItem): string => (item.kind === 'pill' ? item.pill.key : `epic:${item.epic.key}`);

  const step = (s: UiState): void => {
    watch = watchMerges(watch, boardJobs(s, ALL), Date.now());
  };

  let glass = $state<HTMLElement>();
  let reported = 0;
  let fitTimer: ReturnType<typeof setTimeout> | null = null;
  /** Tells the Mac app the glass's height (when it changed, or `always`), after the layout settles. */
  function report(always = false): void {
    if (fitTimer !== null) clearTimeout(fitTimer);
    fitTimer = setTimeout(() => {
      fitTimer = null;
      if (glass === undefined) return;
      const h = fitHeight(glass.getBoundingClientRect().height);
      if (!always && h === reported) return;
      reported = h;
      mac?.fit(h);
    }, 120);
  }

  onMount(() => {
    const live = startLive({
      connect: (path) => new EventSource(path),
      fetcher,
      onState: (s) => {
        ui = s;
        step(s);
      },
      onStatus: () => undefined, // a dropped stream keeps the last view; live.ts reconnects
    });
    // A just-merged pill leaves on time even when no event arrives.
    const timer = setInterval(() => step(ui), 400);
    const ro = typeof ResizeObserver === 'undefined' || glass === undefined ? null : new ResizeObserver(() => report());
    if (glass !== undefined) ro?.observe(glass);
    report(true);
    // The right-click menus: armed for the pill or bracket under the pointer (widget.ts `miniMenuArmer`).
    const arm = mac === null ? null : miniMenuArmer((m) => mac.menu(m));
    const onpointerover = (e: PointerEvent): void => arm?.point(e.target);
    const onpointerout = (e: PointerEvent): void => {
      if (e.relatedTarget === null) arm?.leave();
    };
    const onpress = (e: MouseEvent): void => arm?.press(e.target, e);
    if (arm !== null) {
      window.addEventListener('pointerover', onpointerover);
      window.addEventListener('pointerout', onpointerout);
      window.addEventListener('mousedown', onpress, true);
    }
    return () => {
      if (arm !== null) {
        window.removeEventListener('pointerover', onpointerover);
        window.removeEventListener('pointerout', onpointerout);
        window.removeEventListener('mousedown', onpress, true);
      }
      live.stop();
      clearInterval(timer);
      ro?.disconnect();
      if (fitTimer !== null) clearTimeout(fitTimer);
    };
  });

  // ---- the glass: a double-click goes back to the full app, a press and move drags the window ----
  let press: Press | null = null;
  const onPill = (t: EventTarget | null): boolean => t instanceof Element && t.closest('button') !== null;
  function onmousedown(e: MouseEvent): void {
    if (e.button !== 0 || e.ctrlKey || onPill(e.target)) return;
    press = pressStart(e.screenX, e.screenY);
  }
  function onmousemove(e: MouseEvent): void {
    if (press === null) return;
    if ((e.buttons & 1) === 0) {
      // the button came up somewhere we didn't hear (the native drag took the mouse-up)
      if (press.dragging) report(true);
      press = null;
      return;
    }
    const r = pressMove(press, e.screenX, e.screenY);
    press = r.press;
    if (r.drag) void mac?.drag().then(() => report(true));
  }
  function onmouseup(e: MouseEvent): void {
    if (press === null || e.button !== 0) return;
    const done = glassRelease(press, e.detail);
    press = null;
    if (done === 'expand') mac?.showAndon();
    else if (done === 'fit') report(true);
  }

  // ---- the tooltip ----
  let hover = $state<{ pill: Pill; anchor: { x: number; y: number; width: number; height: number } } | null>(null);
  let tipW = $state(0);
  let tipH = $state(0);
  function onhover(p: Pill | null, el: HTMLElement | null): void {
    if (p === null || el === null || glass === undefined) {
      hover = null;
      return;
    }
    const g = glass.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    hover = { pill: p, anchor: { x: r.left - g.left, y: r.top - g.top, width: r.width, height: r.height } };
  }
  // The hovered pill's latest tooltip (it may change while shown); gone when the pill leaves the view.
  const hoverPill = $derived.by(() => {
    const h = hover;
    if (h === null) return null;
    for (const row of view.rows) for (const item of row.items) for (const p of item.kind === 'pill' ? [item.pill] : item.epic.pills) if (p.key === h.pill.key) return p;
    return null;
  });
  const tipAt = $derived(hover === null || glass === undefined ? null : tipPlace(hover.anchor, { width: glass.clientWidth, height: glass.clientHeight }, { width: tipW, height: tipH }));
</script>

<svelte:head><title>Andon Mini</title></svelte:head>
<svelte:window {onmousemove} {onmouseup} />

{#snippet pill(p: Pill)}
  <button
    type="button"
    class="dw-pill t-{p.tone}"
    aria-label={pillLabel(p)}
    data-job-menu={p.id}
    data-job-menu-project={p.project}
    onclick={(e) => {
      if (pillOpens(e)) mac?.openJob(p.project, p.id);
    }}
    onmouseenter={(e) => onhover(p, e.currentTarget)}
    onmouseleave={() => onhover(null, null)}
    onfocus={(e) => onhover(p, e.currentTarget)}
    onblur={() => onhover(null, null)}
  >
    {#each p.fills as f, i (i)}<i class="f-{f}"></i>{/each}
  </button>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="dw" class:empty={view.empty} bind:this={glass} {onmousedown}>
  <div class="dw-rows" aria-hidden={view.empty}>
    {#each view.rows as row (row.key)}
      <div class="dw-row" animate:flip={{ duration: motionMs(450) }} in:fade={{ duration: motionMs(300) }} out:fade={{ duration: motionMs(300) }}>
        <div class="dw-label">{row.label}</div>
        <div class="dw-pills">
          {#each row.items as item (itemKey(item))}
            <span class="dw-item" animate:flip={{ duration: motionMs(450) }} in:scale={{ duration: motionMs(420), start: 0.4 }} out:scale={{ duration: motionMs(420), start: 0.6 }}>
              {#if item.kind === 'pill'}
                {@render pill(item.pill)}
              {:else}
                <span class="dw-epic" role="group" aria-label={item.epic.tip.replace('\n', ', ')} data-epic-menu={item.epic.slug} data-epic-menu-project={row.key}>
                  {#each item.epic.pills as p (p.key)}
                    <span class="dw-item" animate:flip={{ duration: motionMs(450) }} in:scale={{ duration: motionMs(420), start: 0.4 }} out:scale={{ duration: motionMs(420), start: 0.6 }}>
                      {@render pill(p)}
                    </span>
                  {/each}
                </span>
              {/if}
            </span>
          {/each}
        </div>
      </div>
    {/each}
  </div>
  <footer class="dw-foot" aria-hidden={view.empty}>
    <span><b class:zero={view.footer.needsYou === 0}>{view.footer.needsYou}</b> needs you</span>
    <span>{foot.counts}</span>
  </footer>
  <p class="dw-empty" aria-hidden={!view.empty}>Nothing running</p>
  {#if mac !== null}
    <button type="button" class="dw-expand" aria-label="Back to the full app" title="Back to the full app" onclick={() => mac.showAndon()}>
      <svg viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M7 1.5h3.5V5M10.5 1.5 6.8 5.2M5 10.5H1.5V7M1.5 10.5l3.7-3.7" /></svg>
    </button>
  {/if}
  {#if hoverPill !== null && tipAt !== null}
    <div class="dw-tip" role="tooltip" style:left="{tipAt.x}px" style:top="{tipAt.y}px" bind:clientWidth={tipW} bind:clientHeight={tipH}>{hoverPill.tip}</div>
  {/if}
</div>
