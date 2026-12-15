---
name: expo-native-ui
description: Mobile screen layout, gestures and platform controls.
---

Map the primary task to native navigation, controls and back behavior. Reuse semantic colors and scalable text. Specify who handles each safe-area inset; avoid double padding under headers or tabs.

Keep actions reachable with the keyboard open, large text and a narrow window. Offer a visible alternative to gestures. Check touch targets (44 pt iOS, 48 dp Android), focus order, screen-reader labels and reduced motion. Verify loading, empty, retry and success states.

**Example: edit a profile.** Focus the last field, enter a long localized name and submit with the keyboard visible. The first tap should submit once, errors should identify the field and keep the draft, and the action should stay above the keyboard. Check automatic scroll insets before adding padding.

Choose a switch for an immediate binary setting, a picker for a fixed set, and an explicit action when confirmation matters. For implementations see `references/controls.md`; check the installed SDK first.
