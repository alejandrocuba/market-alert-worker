# Design System Specification

> [!IMPORTANT]
> This document inherits and extends the global design and accessibility standards defined in the central [Core Design Specification (DESIGN-SYSTEM.core.md)](DESIGN-SYSTEM.core.md).
> It serves as the **single source of truth** for all visual tokens, custom components, and animation settings specific to this UI. **Strict adherence is mandatory.**

# Design System Specification

The `web/` application (**MarketAlerts**) aligns with the Zelenia Labs **MarketWaves** visual identity:

- **Color Schemes:** Obsidian Editorial Dark (`#090a0c`) default and Alabaster Editorial Paper (`#f6f5f0`) light mode, controlled via `web/src/styles/tokens.css` (`light-dark()` + `[data-theme="light"]`). Zero hex literals are permitted outside `tokens.css`.
- **Brand Mark:** Threshold Dip & Trigger Dot SVG mark (distinct from MarketWaves) paired with a minimal theme-toggle-only masthead.
- **Accent & Semantic Tokens:** Emerald primary (`#10b981` dark / `#047857` light) paired with semantic regime tokens (`--regime-normal`, `--regime-warn`, `--regime-extreme`) and text labels so color is never the sole indicator.
- **Typography:** `'Inter', ui-sans-serif, system-ui, sans-serif` with `font-variant-numeric: tabular-nums` on all prices, percentages, chart axes, and timestamps.
- **Accessibility:** Semantic tablist/tabpanel landmarks for selectable `VOO`/`VEU` cards, skip link, `aria-live="polite"` announcements, keyboard-navigable 2-pane SVG chart (`ArrowLeft`/`ArrowRight`), native `popover="hint"` methodology info, `>=44px` touch targets, and `prefers-reduced-motion: reduce`.
