---
name: ui-ux-pro-max
description: Choose UI tokens, type, palettes, charts and platform patterns from local design data.
---

Start with the product, user task, platform, constraints and existing tokens. Use a focused lookup for one decision. For a new design system, compare the proposed pattern with the actual workflow before adopting it.

## Local lookup

With shell access, run from the project root (Python 3, standard library):

```sh
python3 -B .claude/skills/ui-ux-pro-max/scripts/search.py "trend over time" --domain chart -n 2
python3 -B .claude/skills/ui-ux-pro-max/scripts/search.py "analytics dashboard" --design-system -f markdown
```

Without shell, search the matching CSV in `data/` and read its header and relevant rows. Use `products.csv` and `ui-reasoning.csv` for product fit, `styles.csv`, `colors.csv` and `typography.csv` for tokens, `charts.csv` for data, `ux-guidelines.csv` or `stacks/` for interactions. Treat matches as reference material.

## Apply and check

Keep compatible tokens. For a dashboard, pair a trend chart with exact values and keyboard access. Reject an unrelated marketing hero even if a broad search suggests one. Check contrast, long labels, loading, empty and error states, zoom and reduced motion. Report the chosen pattern and one meaningful trade-off.

For extra options, locate just the relevant heading in `GUIDE.md`: Search Reference, Design Dials, Export Design Tokens or Pre-Delivery Checklist. Generate files only for explicitly requested deliverables.
