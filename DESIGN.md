---
name: Vibonomics
description: Self-hosted board of LLM prices, sourced benchmark scores and score per dollar.
colors:
  indigo-signal: "#3b5bdb"
  indigo-signal-night: "#748ffc"
  indigo-wash: "#edf2ff"
  paper: "#ffffff"
  ink: "#000000"
  board-night: "#242424"
  panel-night: "#2e2e2e"
  ink-night: "#c9c9c9"
  rule: "#ced4da"
  rule-night: "#424242"
  dimmed: "#6b7280"
  dimmed-night: "#a6a6a6"
  grade-high: "#2b8a3e"
  grade-good: "#087f5b"
  grade-fair: "#e67700"
  grade-low: "#868e96"
  alarm: "#c92a2a"
typography:
  page-title:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, \"Helvetica Neue\", Arial, sans-serif"
    fontSize: "1.625rem"
    fontWeight: 700
    lineHeight: 1.35
  section-title:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, \"Helvetica Neue\", Arial, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 700
    lineHeight: 1.45
  body:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, \"Helvetica Neue\", Arial, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.45
  figure:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, \"Helvetica Neue\", Arial, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.45
  label:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, \"Helvetica Neue\", Arial, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.4
  model-id:
    fontFamily: "ui-monospace, SFMono-Regular, \"SF Mono\", Menlo, Consolas, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.4
rounded:
  sm: "4px"
  md: "8px"
  pill: "32px"
spacing:
  xs: "10px"
  sm: "12px"
  md: "16px"
  lg: "20px"
  xl: "32px"
components:
  button-default:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    height: "36px"
    padding: "0 18px"
  button-light:
    backgroundColor: "{colors.indigo-wash}"
    textColor: "{colors.indigo-signal}"
    rounded: "{rounded.md}"
    height: "30px"
    padding: "0 14px"
  button-subtle:
    textColor: "{colors.indigo-signal}"
    rounded: "{rounded.md}"
    height: "30px"
    padding: "0 14px"
  badge-grade:
    backgroundColor: "#ebfbee"
    textColor: "{colors.grade-high}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    height: "16px"
    padding: "0 6px"
  card:
    backgroundColor: "{colors.paper}"
    rounded: "{rounded.md}"
    padding: "12px"
  input:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    height: "36px"
    padding: "0 12px"
  nav-link-active:
    backgroundColor: "{colors.indigo-wash}"
    textColor: "{colors.indigo-signal}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "8px 12px"
  table-row:
    typography: "{typography.figure}"
    padding: "6px 10px"
---

# Design System: Vibonomics

## Overview

**Creative North Star: "The Price Board"**

Vibonomics is read the way a trading-floor board is read: at a glance, many rows at once, numbers updating
in place. The screen is a dense, flat field of figures on plain paper (or plain night), and the
only things that stand out are the numbers that deserve to. A value of 100 in green with a filled bar, a
free model's price in green, a failed refresh in red. Everything else stays neutral so those signals carry.

The system is stock Mantine 9 with three deliberate departures: a darker indigo primary (shade 8 in both
schemes), contrast overrides so dimmed text, anchors and every `light` variant clear WCAG AA, and the
`tone()` helper that turns any palette hue into readable text in either scheme. Density is high and
intentional: 14px body, 12px meta text, 6px table row padding, sticky headers, monospace model ids ready
to copy. Light and dark follow the OS, with a three-way toggle (system, light, dark).

It is a working tool, not a pitch. No hero sections, illustrations or splash panels inside the app, and none
of the crypto-dashboard gloss (gradients, glow, neon on black) that the category drifts toward.

**Key Characteristics:**
- Flat, bordered surfaces; depth comes from 1px rules, not shadows.
- One brand hue (indigo) for navigation, links, the primary action and the Vibonomics mark.
- Every other colour is data: score grades, price bands, status, provider identity.
- Small type, tight rows, tabular layouts; the table is the signature surface.
- Every figure travels with its source: attribution lines, tooltips and "updated n min ago" footers.

## Colors

A neutral board with one indigo signal and a graded green-to-gray scale for figures.

### Primary
- **Indigo Signal** (light, shade 8): links, the active nav item, focus, checked chips, primary buttons and the
  Vibonomics mark (which uses the anchor colour). In dark mode anchors move to **Indigo Signal Night**
  (shade 4); filled elements keep shade 8.
- **Indigo Wash** (shade 0 territory, Mantine's `light` variant background): the fill behind the active nav
  link and checked filter chips.

### Secondary
- **Data grades** (via `tone()`, never raw palette shades): **Grade High** green for scores of 80 or more and
  free or very cheap prices; **Grade Good** teal for 60 to 79; **Grade Fair** yellow-orange for 40 to 59;
  **Grade Low** gray below 40. Price bands use the green family from lighter to darker as the blended price
  falls.
- **Alarm** red: failed refreshes, errors, destructive actions, blocked plans.
- **Provider hues**: each provider has a fixed palette colour (OpenRouter indigo, OpenCode teal, Anthropic
  orange, OpenAI green, Google blue, and so on in `lib/providerColors.ts`; unknown ones get a stable hash).
  They appear as a filled dot and as the provider's name in `tone()` text.

### Neutral
- **Paper** / **Board Night**: page and table background in light and dark.
- **Panel Night**: card and popover surfaces in dark mode.
- **Ink** / **Ink Night**: primary text.
- **Dimmed** / **Dimmed Night**: secondary text, meta lines, attributions, timestamps. Both values are
  overrides chosen to clear AA (Mantine's stock dimmed does not).
- **Rule** / **Rule Night**: card borders, table dividers, input strokes.

### Named Rules
**The Colour Is Data Rule.** Indigo is the interface's only voice. Every other hue encodes a value, a status
or a provider. A hue that encodes nothing does not ship.

**The tone() Rule.** Coloured text always goes through `tone()` (or a `light` variant, whose text the theme
already darkens). `c="green"` resolves to the filled shade and fails AA on white; it is not used for text.

## Typography

**Body Font:** Inter, then the system UI stack (`-apple-system`, Segoe UI, Roboto, Helvetica Neue, Arial).
Inter is not bundled, so most machines render the system font; that is accepted.
**Mono Font:** `ui-monospace`, SF Mono, Menlo, Consolas.

**Character:** A plain system sans that disappears behind the figures, with monospace reserved for strings a
user copies into another tool.

### Hierarchy
- **Page title** (700, 26px, 1.35): one per page, "Models", "Usage", "Settings" (Mantine `Title order={2}`).
- **Section title** (700, 18px, 1.45): settings cards, modal sections, preview blocks (`order={4}`); 16px
  (`order={5}`) for subsections.
- **Body** (400, 14px, 1.45): almost all running text, inputs, table cells.
- **Figure** (500, 14px): numbers in table cells; scores step to 700 when they are the row's headline (the
  composite).
- **Label** (400, 12px, 1.4): meta lines under a model name, attributions, card footers, badges.
- **Model id** (mono, 12px): model and preset ids, slugs, config snippets.

### Named Rules
**The Copyable Is Mono Rule.** If a user will paste it somewhere (a model id, a preset slug, a snippet), it is
set in monospace. Nothing else is.

## Layout

An app shell: a 56px header (instance name, refresh status, connection badge, scheme toggle), a 220px left
navbar (Models, Usage, Settings, then session control and version at the foot), and the page in a 16px-padded
main area. Below 48em the navbar collapses behind a burger.

Pages run full width. The Models page stacks: title row with actions at the right, a wrapping row of
balance cards, a filter row (labelled selects), a row of quick-filter chips, then the virtualised table
filling the remaining height, with a count line and the attribution text under it.

Spacing follows Mantine's scale (10, 12, 16, 20, 32). `xs` and `sm` dominate inside groups; `md` and `lg`
separate blocks. Tables use 6px vertical and 10px horizontal cell padding, a fixed layout and per-column
widths measured from content.

## Elevation & Depth

Flat. Surfaces are separated by 1px rules (`withBorder` on cards, table dividers, input strokes) and, in dark
mode, by the step from Board Night to Panel Night. Shadows come only from Mantine's own floating layers
(menus, popovers, notifications, modals); one small shadow (`shadow="sm"`) exists in the codebase and is the
exception, not a pattern.

### Named Rules
**The Ruled Board Rule.** Depth is a border, never a lift. A new surface gets `withBorder`, not a shadow.

## Shapes

Gently rounded rectangles (8px) for cards, buttons, inputs and the table frame; 4px for nav links; full
pills for badges and filter chips. Corners are never sharp and never soft enough to look friendly. Icons are
Lucide at 14 to 18px, stroke 2, sitting inline with text.

## Components

### Buttons
- **Shape:** gently rounded (8px).
- **Default** (`variant="default"`, the most common for page actions such as Test runs and Refresh): body
  background, 1px rule border, ink text, leading icon.
- **Light** (`variant="light"`, the most used variant overall): Indigo Wash fill with darkened indigo text, or
  the same in a semantic hue for status actions.
- **Subtle** (`variant="subtle"`): no fill until hover; for secondary actions such as Log out.
- **Filled** is used once. A filled button is a rare, deliberate primary.
- **Disabled:** kept visible for open-read visitors, so they can see what exists without being able to use it.

### Chips
- **Style:** pill quick filters under the filter row; unchecked is a light gray fill, checked adds a check
  icon and the Indigo Wash fill with indigo text.

### Badges
- **Style:** `light` variant, `xs` or `sm`, sentence case (the theme removes Mantine's uppercase). Semantic hue
  per meaning: New (blue), New discount (orange), Price cut (teal), Free (green), OpenCode only (pink), Inactive
  (gray), Error (red).

### Cards / Containers
- **Corner Style:** 8px.
- **Background:** Paper, or Panel Night in dark mode.
- **Shadow Strategy:** none (see Elevation).
- **Border:** always (`withBorder`).
- **Internal Padding:** `sm` (12px) for balance cards; 0 for the table frame.

### Inputs / Fields
- **Style:** 36px, 1px rule stroke, 8px radius, a label above in 14px medium.
- **Focus:** Mantine's indigo focus ring.
- **Secrets:** a key field shows only whether it is set and its hint, never the value.

### Navigation
- **Style:** Mantine NavLinks with a 16px Lucide icon; the active link takes the Indigo Wash fill and indigo
  text. Collapses to a burger drawer below 48em.

### Model Table (signature)
The board itself. A bordered card holding a virtualised table with a sticky header, sortable columns
(arrows beside the label), row hover highlight and a checkbox column. A model cell carries the name in
medium weight, inline badges, and a 12px dimmed meta line (creator, context, tools, reasoning). The provider
cell is a coloured dot plus the provider name in its `tone()`. Prices and scores are coloured by grade; the
value cell pairs the index with a 3px progress bar in the same grade colour. Copy buttons sit beside
monospace ids. Missing figures show an em dash in dimmed text, never a zero.

### Balance Card
One per vendor, in a wrapping row above the filters: provider dot and name, the figures or "not exposed by
the API" with a console link, and a footer with "updated n min ago" and a per-card refresh icon.

## Do's and Don'ts

### Do:
- **Do** route every coloured text through `tone()` or a `light` variant so it clears WCAG AA in both schemes.
- **Do** use the grade scale (green 80+, teal 60+, yellow 40+, gray below) for any new score figure.
- **Do** give every new surface `withBorder` and keep it flat.
- **Do** set copyable ids and snippets in monospace with a copy button beside them.
- **Do** show missing data as a dimmed em dash and failed data as a red badge, with the reason one hover away.
- **Do** keep controls visible but disabled for open-read visitors.

### Don't:
- **Don't** use gradients, glows, neon accents or glossy dark-dashboard effects (the crypto/fintech look).
- **Don't** add hero banners, splash sections or illustrations inside the app.
- **Don't** introduce a second brand hue, or use a palette hue as decoration.
- **Don't** use `c="<colour>"` for text; it fails AA on white.
- **Don't** add ad-hoc CSS files; Mantine props and small inline styles only.
- **Don't** add shadows to cards or panels.
