---
name: swiftui-expert-skill
description: SwiftUI ownership, identity and view updates.
---

Trace who owns each value. Use private `@State` for local state, `@Binding` for edits to parent state. On iOS 17+ use `@State` for owned `@Observable` models and `@Bindable` for bindings. For `ObservableObject`, own with `@StateObject`, inject with `@ObservedObject`.

Keep row identity stable and work out of `body`. Check parent updates, reordering, navigation return and Dynamic Type. Avoid API migrations unrelated to the change.

**Example: editing a list item.** `@State` initialized from a parent input keeps its original value across updates. Pass a value for display, bind for immediate edits or use an intentional draft with Save and Cancel. Specify when unsaved changes are discarded. Don't force a refresh with `.id(UUID())`: it also resets focus and state.

Edit the second record, reorder, then cancel. Selection and draft must still belong to the same record. For wrapper selection and observation granularity read the matching heading in `references/state-management.md`.
