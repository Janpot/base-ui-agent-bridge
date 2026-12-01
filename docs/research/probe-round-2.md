# Probe round 2: native controls, dismissal and the quiet wait

Chromium, React 19.3.1, Base UI 1.9.0. All native cases ran in both controlled and uncontrolled modes. `bun run test` from `probes/` passed all 129 tests across 14 files, including 45 new cases.

Each verification command exited 0 from `probes/`. The probe workspace has no lint configuration.

```sh
bunx vitest run forms/native.test.tsx --reporter=verbose
bunx vitest run forms/select-close.test.tsx --reporter=verbose
bunx vitest run overlays/quiet.test.tsx --reporter=verbose
bun run test
bunx tsc --noEmit --target es2022 --module esnext --moduleResolution bundler --jsx react-jsx --lib es2022,dom,dom.iterable --strict --skipLibCheck forms/native.test.tsx forms/select-close.test.tsx overlays/quiet.test.tsx
```

## A1. Native textarea

The prototype `value` setter plus a bubbling `input` fired React `onChange` once with the new value. The DOM and callback-backed state both held that value. [Textarea probe](../../probes/forms/native.test.tsx#L79)

## A2. Native single select

Both the prototype setter and plain `.value` assignment followed by bubbling `change` selected the requested option and fired React `onChange` once. The prototype setter followed only by bubbling `input` changed the DOM selection while the callback count stayed zero and React state retained its original value. [Single select probe](../../probes/forms/native.test.tsx#L91)

## A3. Native checkbox

`.click()` toggled `.checked` and fired React `onChange` once. An ordinary checkbox kept `.indeterminate === false` and had no `aria-checked` before or after. A mixed checkbox cleared `.indeterminate`, flipped its underlying `.checked` in either direction, and retained an explicitly assigned `aria-checked="mixed"`. [Checkbox readback](../../probes/forms/native.test.tsx#L117) · [Mixed checkbox](../../probes/forms/native.test.tsx#L128)

## A4. Native radio

Clicking the unselected member checked it, unchecked its sibling, and fired `onChange` only for the clicked radio. Equal names in separate forms stayed independent. An external radio with `form="probe-form-a"` displaced the selected member of that form. Both unnamed radios stayed checked after separate clicks. [Radio click](../../probes/forms/native.test.tsx#L140) · [Radio ownership](../../probes/forms/native.test.tsx#L151)

## A5. Disabled and read-only

The textarea write fired `onChange` and changed the value with either `disabled` or `readOnly`. The select write plus `change` did the same with `disabled` and with `readonly` and `aria-readonly="true"` attributes. Chromium exposed no `readOnly` property on the select. Disabled checkboxes and radios kept their state and fired zero callbacks on `.click()`. Their `readOnly` variants changed state and fired `onChange`. The bridge’s own gates are necessary wherever the browser permits the scripted action. [Textarea](../../probes/forms/native.test.tsx#L79) · [Select](../../probes/forms/native.test.tsx#L91) · [Checkbox](../../probes/forms/native.test.tsx#L117) · [Radio](../../probes/forms/native.test.tsx#L140)

## B. Closing Select and Menu

After opening with `.click()`, a second trigger click closed Select and Menu with `trigger-press`. Escape on the Select listbox, Select trigger, or Menu popup closed with `escape-key`. Select behaved the same in both alignment modes, kept the original value, and fired zero value callbacks. Menu detached without invoking its item callback. All five gestures worked. [Select](../../probes/forms/select-close.test.tsx#L12) · [Menu](../../probes/forms/select-close.test.tsx#L55)

## C1. Benchmark handoff

After the row menu’s Remove click, `quiet()` returned after **3 frame pairs** in the verbose run. The menu had detached and the visible alert resolved through `aria-labelledby` to “Remove Tom Becker?” and contained a visible Remove button. [Benchmark probe](../../probes/overlays/quiet.test.tsx#L61)

## C2. Benchmark confirmation

After the confirmation click, `quiet()` returned after **3 frame pairs**. The alert and Tom’s row had detached. Zero elements outside portals retained `data-base-ui-inert` or `aria-hidden="true"`. [Benchmark probe](../../probes/overlays/quiet.test.tsx#L61)

## C3. Benchmark idle

The settled page took **2 frame pairs**, the minimum of four animation-frame callbacks. [Benchmark probe](../../probes/overlays/quiet.test.tsx#L61)

## C4. Timer-delayed alert

With a 150 ms timer, `quiet()` returned after **2 frame pairs** (60.0 ms after click) with the alert absent. Frame-pair polling found it visible at 163.2 ms. [Delayed alert probe](../../probes/overlays/quiet.test.tsx#L112)

## C5. Styled exit

Chromium ran the 300 ms opacity transitions on both the popup and backdrop. `quiet()` returned after **12 frame pairs** (400.9 ms after click), with both detached and the cap clear. The ending-style markers and visible closed alert were observed during the wait. [Styled exit probe](../../probes/overlays/quiet.test.tsx#L153)

## C6. Benchmark blockers

The verbose run showed transient child-list changes and attributes including `aria-hidden`, `data-base-ui-inert`, `inert`, `data-closed`, and the starting/ending style markers. The sampled frames showed zero visible closed popups, the idle wait saw zero blockers, and all benchmark waits cleared before the cap. [Benchmark probe and blocker logs](../../probes/overlays/quiet.test.tsx#L61)

## Where the spec is wrong or needs a change

- §5 lines 274, 277, 279, and 281 can cite verified textarea, native select, checkbox, and radio behavior for the tested cases. Retain `change` for native select. [Native probes](../../probes/forms/native.test.tsx#L78) · [Spec](../../docs/spec.md#L274)
- §5 line 279 needs a mixed-checkbox policy. A single click flips underlying `.checked`, so it gives the opposite boolean if the request matches that underlying bit while the reported state is mixed. [Mixed checkbox](../../probes/forms/native.test.tsx#L128) · [Spec](../../docs/spec.md#L279)
- §5 lines 276 and 285 can cite second-click dismissal for Select and click-opened Menu. Escape also works at the targets tested. [Dismissal probes](../../probes/forms/select-close.test.tsx#L12) · [Select spec](../../docs/spec.md#L276) · [Menu spec](../../docs/spec.md#L285)
- §6.5 lines 360 and 362 should limit the settlement claim to observable DOM activity within the wait window. The benchmark handoff and styled exit settled, while the delayed fixture opened after `quiet()` had returned. [Benchmark](../../probes/overlays/quiet.test.tsx#L61) · [Delayed alert](../../probes/overlays/quiet.test.tsx#L112) · [Styled exit](../../probes/overlays/quiet.test.tsx#L153) · [Spec](../../docs/spec.md#L360)

