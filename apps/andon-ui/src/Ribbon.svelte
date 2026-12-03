<script lang="ts">
  // The Ribbon (brief andon-ribbon-page), built to docs/design/ribbon/chosen/ribbon.html: a thin
  // strip of chips in the Mac app's transparent Ribbon window. It follows the service's live stream
  // as the board does (live.ts) and watches merges (widget.ts). ribbon.ts holds the logic (the view
  // model, the overflow plan, the sizing plan, the batching, the settings, and the caller); this only
  // lays it out:
  // - Live changes land in batches (BATCH_MS). Each batch measures every form the chips can take
  //   (an offscreen probe), plans the overflow against the width the Mac app allows, asks the Mac
  //   app for the larger size before anything grows (the sizer), then lays the chips out. A chip
  //   grows in from zero width and shrinks out to zero while its neighbors slide; a chip whose width
  //   changes animates to it; the smaller size is asked only once the shrink has finished.
  //   Reduced Motion makes all of it instant.
  // - The glass sits in a box of the size the page asked for, by the alignment setting, never by
  //   resize events; the strip at the top edge or the bottom one.
  // - Hovering a pill, a needs-you chip, or a bracket shows its tooltip in borrowed height (below the
  //   strip at the top edge, above it at the bottom edge); "+N projects" and "N need you" drop down
  //   their rows the same way, and a click pins the drop-down until the next click elsewhere.
  // - Clicks: a pill `openJob`, a needs-you chip `openThread`, a project's name `openProject`, a
  //   double-click on empty glass `showAndon`; right-click arms the board's job or epic menu, or
  //   disarms (the Ribbon menu). In a browser it renders with the defaults, and clicks do nothing.
  // - Hover while Andon is inactive (brief ribbon-polish): macOS sends an inactive app's web views no
  //   mouse-moved events, so while the Ribbon shows and the page doesn't have focus, the cursor poll
  //   (ribbon.ts `cursorPoll`) reads the cursor every CURSOR_POLL_MS, finds the element under it, and
  //   drives the same tooltip, drop-down, and right-click handling as the real events, with an
  //   `rb-hover` class standing in for `:hover`. Once the page has focus, real mouse events take over.
  // - The window keeps room for the capsules' shadow (SHADOW_MARGIN): the strip sits inside it.
  import { flushSync, onMount, tick } from 'svelte';
  import type { TransitionConfig } from 'svelte/transition';
  import type { Fetcher } from './api';
  import { startLive } from './live';
  import { motionMs } from './motion';
  import { ALL, boardJobs } from './projects';
  import { pushSubscriber, shellMode } from './sidebar';
  import { emptyState } from './state';
  import type { UiState } from './state';
  import {
    BATCH_MS,
    MOTION_MS,
    NO_SIZE,
    RIBBON_EVENT,
    SHADOW_MARGIN,
    STRIP_HEIGHT,
    batcher,
    chipPills,
    cursorPoll,
    cursorReader,
    formKey,
    forms,
    layout,
    overflowPlan,
    overlayPlace,
    ribbonCaller,
    ribbonModel,
    ribbonPush,
    ribbonSettings,
    shortMachine,
    shortName,
    sizer,
    stripAllowed,
    stripWidth,
    windowSize,
  } from './ribbon';
  import type { Item, Measure, RowItem, Size, Timers } from './ribbon';
  import { menuArmer, pillLabel, pillOpens, watchMerges, watchStart } from './widget';
  import type { Pill } from './widget';

  const search = window.location.search;
  const mode = shellMode(search);
  const host: unknown = Reflect.get(window, 'tiny');
  const mac = ribbonCaller(mode, host);
  const subscribe = pushSubscriber(mode, host);
  const widthGiven = new URLSearchParams(search).has('width');
  const fetcher: Fetcher = (path) => fetch(path, { cache: 'no-store' });
  const timers: Timers = {
    set: (fn, ms) => setTimeout(fn, ms),
    clear: (h) => {
      if (typeof h === 'number') clearTimeout(h);
    },
  };

  let settings = $state.raw(ribbonSettings(search, window.innerWidth));
  let ui = $state.raw<UiState>(emptyState());
  let watch = $state.raw(watchStart());
  let online = $state(true);
  let now = $state(Date.now());
  const model = $derived(ribbonModel(ui, watch, { online, now }));
  // Only a change in what shows starts a batch (the clock ticks every second; the wait text, by the minute).
  const shownSig = $derived(JSON.stringify(model));

  const step = (s: UiState): void => {
    watch = watchMerges(watch, boardJobs(s, ALL), Date.now());
  };

  // ---- the layout: measured, planned, sized, then shown ----
  let shown = $state.raw<Array<{ item: Item; width: number }>>([]);
  let probe = $state.raw<Item[]>([]);
  let probeEl = $state<HTMLElement>();
  let content = 0; // the strip's width as laid out
  let motionUntil = 0;
  let size = $state.raw<Size>(NO_SIZE);
  const sizes = sizer((s) => {
    size = s;
    mac?.fit(s.width, s.height);
  }, timers);
  const remaining = (): number => Math.max(0, motionUntil - performance.now());

  /** Every form the chips can take, measured once in the offscreen probe. */
  function measureForms(): Measure {
    probe = forms(model);
    flushSync();
    const widths = new Map<string, number>();
    for (const el of probeEl?.querySelectorAll<HTMLElement>('[data-form]') ?? []) widths.set(el.dataset.form ?? '', Math.ceil(el.getBoundingClientRect().width));
    probe = [];
    return (i) => widths.get(formKey(i)) ?? 0;
  }

  function relayout(): void {
    const measure = measureForms();
    const plan = overflowPlan(model, stripAllowed(settings.width), measure);
    const next = layout(model, plan);
    content = stripWidth(next, measure);
    const ms = motionMs(MOTION_MS);
    motionUntil = performance.now() + ms;
    sizes.update(windowSize(content, overlaySize(), settings.width), ms); // grow first …
    shown = next.map((item) => ({ item, width: measure(item) })); // … then lay the chips out
    void tick().then(dropStale);
  }
  const batch = batcher(BATCH_MS, timers, relayout);
  $effect(() => {
    void shownSig;
    void settings;
    batch.push();
  });

  // ---- the chips' motion: width from zero, and back to zero ----
  function slotIn(node: Element, p: { width: number; duration: number }): TransitionConfig {
    const w = p.width > 0 ? p.width : node.getBoundingClientRect().width;
    return { duration: p.duration, easing: (t) => 1 - Math.pow(1 - t, 3), css: (t) => `width: ${t * w}px; opacity: ${t};` };
  }
  function slotOut(node: Element, p: { duration: number }): TransitionConfig {
    const w = node.getBoundingClientRect().width;
    return { duration: p.duration, easing: (t) => 1 - Math.pow(1 - t, 3), css: (t) => `width: ${t * w}px; opacity: ${t};` };
  }
  const dur = (): number => motionMs(MOTION_MS);

  // ---- tooltips and drop-downs, in borrowed height ----
  let root = $state<HTMLElement>();
  let tip = $state.raw<{ text: string; el: HTMLElement; anchor: { x: number; width: number } } | null>(null);
  let drop = $state.raw<{ kind: 'more' | 'needs'; el: HTMLElement; anchor: { x: number; width: number } } | null>(null);
  let pinned = false;
  let ow = $state(0);
  let oh = $state(0);
  const overlayOpen = $derived(tip !== null || drop !== null);
  const overlaySize = (): Size | null => (overlayOpen && ow > 0 ? { width: ow, height: oh } : null);
  const at = $derived(tip === null && drop === null ? null : overlayPlace((drop ?? tip)?.anchor ?? { x: 0, width: 0 }, { width: ow, height: oh }, size, settings.edge));
  const dropItem = $derived(drop === null ? null : (shown.find((s) => s.item.kind === drop?.kind)?.item ?? null));
  // The overlay borrows height while it shows, and gives it back when it hides.
  $effect(() => {
    const o = overlayOpen && ow > 0 ? { width: ow, height: oh } : null;
    if (overlayOpen && o === null) return; // not measured yet
    sizes.update(windowSize(content, o, settings.width), remaining());
  });

  function anchorOf(el: HTMLElement): { x: number; width: number } {
    const r = el.getBoundingClientRect();
    const box = root?.getBoundingClientRect();
    return { x: r.left - (box?.left ?? 0), width: r.width };
  }
  function showTip(el: HTMLElement): void {
    if (drop !== null) return;
    const text = el.dataset.tip ?? '';
    if (text === '' || tip?.el === el) return;
    unmeasure();
    tip = { text, el, anchor: anchorOf(el) };
  }
  /** The overlay is gone: its size is measured afresh when the next one shows. */
  function unmeasure(): void {
    ow = 0;
    oh = 0;
  }
  function hideTip(): void {
    if (tip === null) return;
    tip = null;
    if (drop === null) unmeasure();
  }
  function openDrop(el: HTMLElement): void {
    const kind = el.dataset.drop;
    if (kind !== 'more' && kind !== 'needs') return;
    if (drop?.el === el) return;
    tip = null;
    unmeasure();
    drop = { kind, el, anchor: anchorOf(el) };
  }
  function closeDrop(): void {
    pinned = false;
    if (drop === null) return;
    drop = null;
    unmeasure();
  }
  function toggleDrop(el: HTMLElement): void {
    if (pinned && drop?.el === el) return closeDrop();
    openDrop(el);
    pinned = true;
  }
  /** After a layout change: an overlay whose anchor left the strip goes. */
  function dropStale(): void {
    if (tip !== null && !tip.el.isConnected) hideTip();
    if (drop !== null && (dropItem === null || !drop.el.isConnected)) closeDrop();
  }
  const closestIn = (t: EventTarget | null, sel: string): HTMLElement | null => (t instanceof Element ? t.closest<HTMLElement>(sel) : null);

  /** The pointer moved onto `target` (a mouseover, or the cursor poll's enter). */
  function hoverIn(target: EventTarget | null): void {
    const d = closestIn(target, '[data-drop]');
    if (d !== null) {
      if (!pinned) openDrop(d);
      return;
    }
    const t = closestIn(target, '[data-tip]');
    if (t !== null) showTip(t);
  }
  /** The pointer moved off `target` onto `next` (a mouseout, or the cursor poll's leave, `next` unknown). */
  function hoverOut(target: EventTarget | null, next: EventTarget | null): void {
    const t = closestIn(target, '[data-tip]');
    if (t !== null && !(next instanceof Node && t.contains(next))) hideTip();
  }
  const onmouseover = (e: MouseEvent): void => hoverIn(e.target);
  const onmouseout = (e: MouseEvent): void => hoverOut(e.target, e.relatedTarget);
  function onmouseleave(): void {
    hideTip();
    if (!pinned) closeDrop();
  }
  function ondblclick(e: MouseEvent): void {
    if (closestIn(e.target, 'button, .rb-drop') === null) mac?.showAndon();
  }

  // ---- hover while Andon is inactive: the cursor poll ----
  // The right-click menus: armed for the pill, needs-you chip, or bracket under the pointer (widget.ts `menuArmer`).
  const arm = mac === null ? null : menuArmer((m) => mac.menu(m));
  /** What `:hover` styles: a tooltip's or drop-down's anchor, a project's name, a drop-down row. */
  const HOVERS = '[data-tip], [data-drop], .rb-name, .rb-row';
  /** The `rb-hover` class on `el` and every hoverable ancestor, as `:hover` would match them. */
  function hover(el: HTMLElement, on: boolean): void {
    for (let n: HTMLElement | null = el; n !== null && n !== root; n = n.parentElement?.closest<HTMLElement>(HOVERS) ?? null) n.classList.toggle('rb-hover', on);
  }
  const poll = cursorPoll<HTMLElement>({
    timers,
    read: cursorReader(mode, host),
    shown: () => sizes.asked().width > 0 && sizes.asked().height > 0,
    focused: () => document.hasFocus(),
    hit: (x, y) => {
      const at = document.elementFromPoint(x, y);
      return at !== null && root?.contains(at) === true ? at.closest<HTMLElement>(HOVERS) : null;
    },
    enter: (el) => {
      hover(el, true);
      hoverIn(el);
      arm?.point(el);
    },
    leave: (el) => {
      hover(el, false);
      hoverOut(el, null);
      arm?.point(null);
    },
    out: () => {
      onmouseleave();
      arm?.leave();
    },
    // A refused or failing read stops the poll for good: said once, so the missing hover has a cause.
    warn: (reason) => console.warn('Ribbon: the cursor read (tiny.app.mousePosition, wire name app.mouse) was refused or failed; hover while Andon is inactive is off:', reason),
  });
  // The Ribbon shows or hides with the size asked: the poll starts or stops to match.
  $effect(() => {
    void size;
    poll.check();
  });

  onMount(() => {
    const live = startLive({
      connect: (path) => new EventSource(path),
      fetcher,
      onState: (s) => {
        ui = s;
        step(s);
      },
      onStatus: (st) => {
        online = st !== 'down';
      },
    });
    // A just-merged pill leaves on time, and a needs-you chip's wait follows the clock.
    const clock = setInterval(() => {
      now = Date.now();
      step(ui);
    }, 1000);
    const offRibbon = subscribe?.(RIBBON_EVENT, (data) => {
      const next = ribbonPush(data);
      if (next !== null) settings = next;
    });
    // A browser's defaults follow the viewport; the Mac app passes its width.
    const onresize = (): void => {
      if (mac === null && !widthGiven) settings = { ...settings, width: Math.round(window.innerWidth) };
    };
    window.addEventListener('resize', onresize);
    // A pinned drop-down closes on the next click elsewhere.
    const onpress = (e: MouseEvent): void => {
      if (pinned && closestIn(e.target, '.rb-drop, [data-drop]') === null) closeDrop();
    };
    const onblur = (): void => {
      if (pinned) closeDrop();
    };
    document.addEventListener('mousedown', onpress, true);
    window.addEventListener('blur', onblur);
    // The page gains or loses focus: the cursor poll stops (real mouse events take over) or starts.
    const recheck = (): void => poll.check();
    window.addEventListener('focus', recheck);
    window.addEventListener('blur', recheck);
    poll.check();
    const onpointerover = (e: PointerEvent): void => arm?.point(e.target);
    const onpointerout = (e: PointerEvent): void => {
      if (e.relatedTarget === null) arm?.leave();
    };
    const onarm = (e: MouseEvent): void => arm?.press(e.target, e);
    if (arm !== null) {
      window.addEventListener('pointerover', onpointerover);
      window.addEventListener('pointerout', onpointerout);
      window.addEventListener('mousedown', onarm, true);
    }
    return () => {
      if (arm !== null) {
        window.removeEventListener('pointerover', onpointerover);
        window.removeEventListener('pointerout', onpointerout);
        window.removeEventListener('mousedown', onarm, true);
      }
      document.removeEventListener('mousedown', onpress, true);
      window.removeEventListener('blur', onblur);
      window.removeEventListener('focus', recheck);
      window.removeEventListener('blur', recheck);
      poll.stop();
      window.removeEventListener('resize', onresize);
      offRibbon?.();
      live.stop();
      clearInterval(clock);
      batch.stop();
      sizes.stop();
    };
  });

  const itemKey = (it: RowItem): string => (it.kind === 'pill' ? it.pill.key : `epic:${it.epic.key}`);
  // In a browser the box is placed as the Mac app would place the window; in the Mac app it is the window.
  const boxLeft = $derived(mac !== null ? '0px' : settings.align === 'left' ? '10px' : settings.align === 'right' ? `calc(100% - ${size.width + 10}px)` : `calc(50% - ${size.width / 2}px)`);
</script>

<svelte:head><title>Andon Ribbon</title></svelte:head>

{#snippet pill(p: Pill)}
  <button
    type="button"
    class="rb-pill t-{p.tone}"
    aria-label={pillLabel(p)}
    data-tip={p.tip}
    data-job-menu={p.id}
    data-job-menu-project={p.project}
    onclick={(e) => {
      if (pillOpens(e)) mac?.openJob(p.project, p.id);
    }}
  >
    {#each p.fills as f, i (i)}<i class="f-{f}"></i>{/each}
  </button>
{/snippet}

{#snippet row(list: RowItem[], project: string)}
  <span class="rb-pills">
    {#each list as it (itemKey(it))}
      <span class="rb-slot" in:slotIn={{ width: 0, duration: dur() }} out:slotOut={{ duration: dur() }}>
        {#if it.kind === 'pill'}
          {@render pill(it.pill)}
        {:else}
          <span class="rb-epic" role="group" aria-label={pillLabel(it.epic)} data-tip={it.epic.tip} data-epic-menu={it.epic.slug} data-epic-menu-project={project}>
            <span class="rb-pills">
              {#each it.epic.pills as p (p.key)}
                <span class="rb-slot" in:slotIn={{ width: 0, duration: dur() }} out:slotOut={{ duration: dur() }}>{@render pill(p)}</span>
              {/each}
            </span>
            {#if it.epic.progress !== null}<span class="rb-prog">{it.epic.progress}</span>{/if}
          </span>
        {/if}
      </span>
    {/each}
  </span>
{/snippet}

{#snippet chip(item: Item)}
  {#if item.kind === 'need'}
    <button
      type="button"
      class="rb-need"
      aria-label={pillLabel(item.chip)}
      data-tip={item.chip.tip}
      data-job-menu={item.chip.job}
      data-job-menu-project={item.chip.project}
      onclick={(e) => {
        if (pillOpens(e)) mac?.openThread(item.chip.project, item.chip.job);
      }}
    >
      <span class="dot"></span><span class="nm">{item.short ? shortName(item.chip.name) : item.chip.name} {item.chip.job}</span>{#if item.reason}<span class="sep">·</span><span class="why">{item.chip.reason}</span>{/if}{#if item.chip.wait !== ''}<span class="sep">·</span><span class="age">{item.chip.wait}</span>{/if}
    </button>
  {:else if item.kind === 'needs'}
    <button type="button" class="rb-need rb-needs" data-drop="needs" aria-haspopup="true" onclick={(e) => toggleDrop(e.currentTarget)}>
      <span class="dot"></span><span class="nm">{item.list.length} need you</span><span class="chev">▼</span>
    </button>
  {:else if item.kind === 'project'}
    <span class="rb-proj">
      <button type="button" class="rb-name" onclick={() => mac?.openProject(item.chip.key)}
        >{item.short ? shortName(item.chip.name) : item.chip.name}{#if item.chip.remote !== null}<small> · {item.short ? shortMachine(item.chip.remote) : item.chip.remote}</small>{/if}</button
      >
      {@render row(item.chip.items, item.chip.key)}
    </span>
  {:else if item.kind === 'more'}
    <button type="button" class="rb-more" data-drop="more" aria-haspopup="true" onclick={(e) => toggleDrop(e.currentTarget)}>
      <span>+{item.hidden.length} project{item.hidden.length === 1 ? '' : 's'}</span><span class="chev">▼</span>
    </button>
  {:else}
    <span class="rb-off"><span class="dot"></span><span>{item.chip.text}</span></span>
  {/if}
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="rb st-{settings.style} edge-{settings.edge} al-{settings.align}"
  class:hidden={size.width === 0}
  style:width="{size.width}px"
  style:height="{size.height}px"
  style:left={boxLeft}
  style:--rb-ends="{SHADOW_MARGIN.ends}px"
  style:--rb-below="{SHADOW_MARGIN.below}px"
  style:top={settings.edge === 'top' || mac !== null ? '0px' : null}
  style:bottom={settings.edge === 'bottom' && mac === null ? '0px' : null}
  bind:this={root}
  {onmouseover}
  {onmouseout}
  {onmouseleave}
  {ondblclick}
  onfocusin={(e) => {
    const t = closestIn(e.target, '[data-tip]');
    if (t !== null) showTip(t);
  }}
  onfocusout={hideTip}
>
  <div class="rb-strip" style:height="{STRIP_HEIGHT}px">
    <div class="rb-chips rb-glass">
      {#each shown as s (s.item.key)}
        <div class="rb-slot" style:width="{s.width}px" in:slotIn={{ width: s.width, duration: dur() }} out:slotOut={{ duration: dur() }}>{@render chip(s.item)}</div>
      {/each}
    </div>
  </div>

  {#if tip !== null && drop === null}
    <div class="rb-tip" class:pending={ow === 0} role="tooltip" style:left="{at?.x ?? 0}px" style:top="{at?.y ?? 0}px" bind:offsetWidth={ow} bind:offsetHeight={oh}>{tip.text}</div>
  {/if}
  {#if drop !== null && dropItem !== null}
    <div class="rb-drop" class:pending={ow === 0} style:left="{at?.x ?? 0}px" style:top="{at?.y ?? 0}px" bind:offsetWidth={ow} bind:offsetHeight={oh}>
      {#if dropItem.kind === 'more'}
        <div class="rb-hd">{dropItem.hidden.length} more project{dropItem.hidden.length === 1 ? '' : 's'}</div>
        {#each dropItem.hidden as c (c.key)}
          <div class="rb-row">
            <button type="button" class="rb-name" onclick={() => mac?.openProject(c.key)}>{c.name}{#if c.remote !== null}<small> · {c.remote}</small>{/if}</button>
            <span class="rb-pills">{#each chipPills(c) as p (p.key)}{@render pill(p)}{/each}</span>
          </div>
        {/each}
      {:else if dropItem.kind === 'needs'}
        <div class="rb-hd">{dropItem.list.length} need you</div>
        {#each dropItem.list as n (n.key)}
          <button
            type="button"
            class="rb-row rb-need-row"
            aria-label={pillLabel(n)}
            data-job-menu={n.job}
            data-job-menu-project={n.project}
            onclick={(e) => {
              if (pillOpens(e)) mac?.openThread(n.project, n.job);
            }}
          >
            <span class="dot"></span><span>{n.name} {n.job}</span><span class="why">{n.reason}</span><span class="age">{n.wait}</span>
          </button>
        {/each}
      {/if}
    </div>
  {/if}

  <div class="rb-chips rb-probe" aria-hidden="true" inert bind:this={probeEl}>
    {#each probe as item (formKey(item))}
      <div class="rb-slot" data-form={formKey(item)}>{@render chip(item)}</div>
    {/each}
  </div>
</div>
