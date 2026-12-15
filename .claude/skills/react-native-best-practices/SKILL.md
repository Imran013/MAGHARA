---
name: react-native-best-practices
description: Profile React Native startup, scrolling and memory.
---

Reproduce one journey in a release-like build. Fix device, dataset and cache state. Measure cold start, frame drops or retained memory before editing.

Separate JS work (render commits, repeated subscriptions) from native layout, image decoding and drawing. For lists inspect virtualization, keys and row updates. For leaks repeat mount/unmount. Change one measured cause; avoid speculative memoization. Repeat the same trace and report the delta.

**Example: tapping a favorite stalls a feed.** Profile which rows commit. If the entire dataset is recreated, preserve unchanged item references and narrow subscriptions. If JS is idle but frames drop, inspect image size and native layout. Avoid `getItemLayout` for variable-height rows unless offsets are accurate at large text sizes.

Measure scrolling and tap response together: reducing the render window can trade memory for blank rows. Record platform, release configuration, runs and trade-offs. For list choices see `references/lists.md`.
