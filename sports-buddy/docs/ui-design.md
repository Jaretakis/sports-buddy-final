# Light sport palettes

Updated October 25, 2026. The local Sports Buddy shell and embedded playbooks
use light surfaces, dark readable text, rounded controls and soft colored depth.
Each sport has a pale background and a deeper action color:

| Sport | Light color | Deep color |
|---|---|---|
| Basketball | Peach | Burnt orange |
| NFL | Sky blue | Deep blue |
| NHL | Ice blue | Teal |
| MLB | Mint | Forest green |
| College football | Lavender | Indigo |

Research references: [Fluent materials](https://fluent2.microsoft.design/material),
[Fluent color](https://fluent2.microsoft.design/color), and
[glass dashboard examples](https://dribbble.com/search/glassmorphism-dashboard-ui).
These informed surface layering, restrained translucency and product-specific
color. No third-party designs, images or source code were copied.

The theme adapter changes presentation only. The basketball import remains
byte-identical; its embedded document receives a local presentation stylesheet.
Existing saves, model scores and schedule refresh behavior are unchanged.
Desktop workspace tabs wrap rather than hiding the final view offscreen.
Visible focus outlines and reduced-motion settings are retained.

October 27 readability correction: search cards and basketball bracket rows use
white backgrounds. Team names use ESPN directory colors from the five source
URLs and retrieval timestamp recorded in `data/team-colors.js`. Prefer a team
color with at least 4.5:1 contrast against white; darken a pale color if neither
primary nor alternate qualifies. Unknown colors use dark neutral text. Winner
rows retain a colored left edge, heavier names and underlined probabilities.
