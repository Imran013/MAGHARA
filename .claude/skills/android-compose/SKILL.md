---
name: android-compose
description: Adaptive Compose layouts, state restoration and frame drops.
---

Adapt to available window width, not device labels. Preserve selection and navigation when switching between single and dual panes. Hoist shared state; save small UI keys with `rememberSaveable` or `SavedStateHandle`, then reload data. Collect flows with lifecycle awareness.

Check rotation, resizing, process recreation and Back. For jank, trace a release-like build. Inspect unstable list keys, repeated work in composition and high-frequency reads; compare the same scroll before and after.

**Example: list and detail.** Store the selected ID rather than a second copy of the record. A wide window can show both panes. On narrowing, keep the detail visible and let Back reveal the list at its prior position. Give lazy items stable IDs so selection does not follow row numbers after a reorder.

A `ViewModel` surviving rotation does not prove restoration after process death. Recreate with saved state and a removed item; specify the fallback. For orientation restrictions check `references/letterboxing.md` against the target SDK.
