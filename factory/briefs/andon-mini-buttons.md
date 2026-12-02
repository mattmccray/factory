# Andon's no-param calls work

- Status: done
- Job: 103-andon-mini-buttons (merged 33b0a56 via epic andon-tinyjs-mini, 2026-12-01)
- Sources: epic `factory/epics/andon-tinyjs-mini.md`; job 100-andon-mini-mode (merged 2d1d70e);
  Matt's report on 2026-12-01 (the title-area shrink button, the mini view's expand button, its
  double-click, and About's Escape do nothing; a pill's click and the Window menu work); Tiny JS's
  bridge, `~/.tinyjs/runtime/bridge.js` (v0.78.0), which calls a backend handler as
  `fn(params ?? {}, app, meta)`
- Date: 2026-12-01

## Intent
Matt can shrink Andon with the title-area button, get back from the mini view with its expand
button or a double-click, and close About with Escape. All four do nothing today because Tiny JS
hands a call with no params to the backend as `{}`, and Andon's `noParams` check accepts only
`null` or `undefined`, so `enterMini`, `showAndon`, and `closeAbout` quietly refuse every real call.

## Decisions
1. How far does the fix go? → **`noParams` also accepts an empty plain object (`{}`, no own
   keys) and still refuses anything with a key; that fixes all three handlers that use it
   (`enterMini`, `showAndon`, `closeAbout`). Every no-param handler's tests call it with `{}`, the
   way the bridge delivers it, and a boundary test pins the rule that a page call with no params
   reaches the handler as `{}` and is answered.** Why: one shared check broke three handlers, so
   it's fixed once; the `{}` tests close the gap that hid it (job 100's tests passed `null`
   straight to the handlers, never through the bridge), and a reviewer can check them without the
   real app.

## Scope
- In: `noParams` in `apps/andon/src/about.ts`; tests for `enterMini`, `showAndon`, and
  `closeAbout` called with `{}` (answered) and with a non-empty object (refused); a boundary test
  for the bridge's `params ?? {}` rule; a manual checklist in build.md.
- Out: any other handler's param checks (each takes a specific shape and already works); new
  ways in or out of mini mode; changes to the Andon UI's callers (they keep sending `null`); the
  mini view's size and layout (`andon-mini-resize`); the service and the `factory/v1` contract.

## Acceptance sketch
- In the Mac app, the title-area shrink button enters mini mode; the mini view's hover expand
  button and a double-click on its background return the full app; Escape on About closes it.
- `enterMini`, `showAndon`, and `closeAbout` answer a call from their own window with `{}`, `null`,
  or no params, and still refuse a call with any key, or from any other window.
- A test records the Tiny JS rule that a page call with no params reaches the handler as `{}`, so
  a later `noParams` change that refuses `{}` fails the gate.
- build.md ends with a manual checklist for Matt: the shrink button, the expand button, the
  double-click, and Escape on About, each in the built app.
- `bun run test && bun run check` pass.

## Contract calls
None.

## Open
None.
