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
  // does nothing; pressing on the glass and moving drags the window. The glass fills the window's
  // width, which Matt drags by hand (Tiny's native edge grips), and picks its level of detail from it
  // (104: compact, standard, or detailed, widget.ts `miniLevel`). After every change in its content,
  // a resize, and a drag, the page tells the Mac app its own width (clamped to 240–640) and its
  // content's natural height, so the window fits them (capped by its display: past the cap the rows
  // scroll and the footer stays pinned) and its place and width are remembered. widget.ts holds the
  // logic; this only lays it out. In a browser it renders, and clicks do nothing.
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
  import { detailedItems, fitHeight, fitWidth, footerText, glassRelease, miniLevel, miniMenuArmer, naturalHeight, pillLabel, pillOpens, pressMove, pressStart, tipPlace, watchMerges, watchStart, widgetCaller, widgetView } from './widget';
  import type { DetailItem, DetailLine, Pill, Press, RowItem } from './widget';

  const mac = widgetCaller(shellMode(window.location.search), Reflect.get(window, 'tiny'));
  const fetcher: Fetcher = (path) => fetch(path, { cache: 'no-store' });

  let ui = $state.raw<UiState>(emptyState());
  let watch = $state.raw(watchStart());
  const view = $derived(widgetView(ui, watch));
  const foot = $derived(footerText(view.footer));
  const itemKey = (item: RowItem): string => (item.kind === 'pill' ? item.pill.key : `epic:${item.epic.key}`);
  const detailKey = (item: DetailItem): string => (item.kind === 'job' ? item.line.key : `epic:${item.key}`);
  // The window's width (the glass fills it), and the level of detail it picks.
  let width = $state(window.innerWidth);
  const level = $derived(miniLevel(fitWidth(width)));

  const step = (s: UiState): void => {
    watch = watchMerges(watch, boardJobs(s, ALL), Date.now());
  };

  let glass = $state<HTMLElement>();
  let rowsEl = $state<HTMLElement>();
  let reported = { width: 0, height: 0 };
  let fitTimer: ReturnType<typeof setTimeout> | null = null;
  const px = (v: string): number => {
    const n = Number.parseFloat(v);
    return Number.isFinite(n) ? n : 0;
  };
  /** The content's natural height: the rows' full scroll height (never the clipped box) plus the
   *  glass's padding and the rows' margins. */
  function measure(): number {
    if (glass === undefined || rowsEl === undefined) return 0;
    const g = getComputedStyle(glass);
    const r = getComputedStyle(rowsEl);
    return naturalHeight({ empty: view.empty, rows: rowsEl.scrollHeight, around: px(g.paddingTop) + px(g.paddingBottom) + px(r.marginTop) + px(r.marginBottom) });
  }
  /** Tells the Mac app the page's width and its content's height (when they changed, or `always`), after the layout settles. */
  function report(always = false): void {
    if (fitTimer !== null) clearTimeout(fitTimer);
    fitTimer = setTimeout(() => {
      fitTimer = null;
      if (glass === undefined) return;
      const next = { width: fitWidth(window.innerWidth), height: fitHeight(measure()) };
      if (!always && next.width === reported.width && next.height === reported.height) return;
      reported = next;
      mac?.fit(next.width, next.height);
    }, 120);
  }
  // Jobs come and go: the height follows.
  $effect(() => {
    void view;
    report();
  });
  // A resize (Matt's drag on an edge, or the Mac app's fit): the level follows the width, and the
  // fit always runs, so a drag past the bounds or one that changed the height settles back.
  function onresize(): void {
    width = window.innerWidth;
    report(true);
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
    if (rowsEl !== undefined) ro?.observe(rowsEl);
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
<svelte:window {onmousemove} {onmouseup} {onresize} />

{#snippet line(l: DetailLine)}
  <div class="dw-line" class:indent={l.indent} data-job-menu={l.pill.id} data-job-menu-project={l.pill.project}>
    {@render pill(l.pill)}
    <span class="dw-title">{l.title}</span>
    <span class="dw-status" class:urgent={l.urgent}>{l.status}</span>
  </div>
{/snippet}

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
<div class="dw" class:empty={view.empty} class:compact={level === 'compact'} class:detailed={level === 'detailed'} bind:this={glass} {onmousedown}>
  <div class="dw-rows" aria-hidden={view.empty} bind:this={rowsEl}>
    {#each view.rows as row (row.key)}
      <div class="dw-row" animate:flip={{ duration: motionMs(450) }} in:fade={{ duration: motionMs(300) }} out:fade={{ duration: motionMs(300) }}>
        <div class="dw-label">{row.label}</div>
        {#if level === 'detailed'}
        <div class="dw-lines">
          {#each detailedItems(row) as item (detailKey(item))}
            {#if item.kind === 'job'}
              {@render line(item.line)}
            {:else}
              <div class="dw-group" role="group" aria-label={item.tip.replace('\n', ', ')} data-epic-menu={item.slug} data-epic-menu-project={row.key}>
                <div class="dw-group-name">{item.name}</div>
                {#each item.lines as l (l.key)}
                  {@render line(l)}
                {/each}
              </div>
            {/if}
          {/each}
        </div>
        {:else}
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
        {/if}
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
