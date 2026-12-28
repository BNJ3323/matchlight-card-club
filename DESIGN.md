---
name: Matchlight
description: A theatrical, original football-card collecting game.
colors:
  cyclorama-black: "#050811"
  surface-soft: "#0c101b"
  surface-raised: "#111724"
  cobalt: "#3156ff"
  rose: "#ff6aae"
  dawn: "#ffc1d6"
  day-white: "#f7f5ff"
  muted-ink: "#b2b8ca"
  dim-ink: "#727d92"
typography:
  display:
    fontFamily: "Stencil, Impact, sans-serif"
    fontSize: "clamp(45px, 4.7vw, 68px)"
    fontWeight: 400
    lineHeight: 0.96
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Impact, 'Arial Narrow', sans-serif"
    fontSize: "clamp(27px, 3vw, 41px)"
    fontWeight: 400
    lineHeight: 1
  body:
    fontFamily: "Bahnschrift, 'DIN Alternate', sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "Bahnschrift, 'DIN Alternate', sans-serif"
    fontSize: "10px"
    fontWeight: 700
    letterSpacing: "0.15em"
  action:
    fontFamily: "Bahnschrift, 'DIN Alternate', sans-serif"
    fontSize: "12px"
    fontWeight: 800
    letterSpacing: "0.08em"
  compact-action:
    fontFamily: "Bahnschrift, 'DIN Alternate', sans-serif"
    fontSize: "10px"
    fontWeight: 700
    letterSpacing: "0.08em"
spacing:
  tight: "4px"
  compact: "8px"
  standard: "12px"
  section: "20px"
components:
  button-primary:
    backgroundColor: "linear-gradient(105deg, #1545ee 0%, #a441c9 55%, #ef5c9d 100%)"
    textColor: "{colors.day-white}"
    typography: "{typography.action}"
    padding: "0 15px"
    height: "49px"
  button-secondary:
    backgroundColor: "rgba(5, 8, 17, 0.4)"
    textColor: "{colors.day-white}"
    typography: "{typography.compact-action}"
    padding: "0 13px"
    height: "40px"
  nav-active:
    backgroundColor: "transparent"
    textColor: "{colors.day-white}"
    height: "46px"
    padding: "0 11px 0 0"
  search-field:
    backgroundColor: "#0b0f19"
    textColor: "{colors.day-white}"
    padding: "0 12px"
    height: "42px"
  player-card:
    backgroundColor: "linear-gradient(170deg, rgba(60, 75, 135, 0.38), transparent 48%), #101522"
    textColor: "{colors.day-white}"
    padding: "20px 18px 15px"
---

# Design System: Matchlight

## Overview

**Creative North Star: "Projecteurs de stade"**

Matchlight stages a card opening as a lighting cue: a sealed pack sits against a dark cyclorama, then cobalt, rose, dawn, and day mark the reveal. The interface borrows the vocabulary of a small theatrical production—cue rails, a live status, deliberate typography, and matte stage surfaces—without imitating a licensed football game.

The interface stays focused on the playable loop: open a pack, inspect real Ligue 1, Premier League, La Liga, Bundesliga, or Serie A player identities with fictional gameplay values, and keep each pull in a persistent collection. The pack's light and foil split respond to its rarest pull; cards reveal from common to elite. The same visual language carries through the importable, searchable catalog.

**Key Characteristics:**
- Stadium darkness with a cobalt-to-rose-to-day light sequence.
- Stencil headlines against a clear, compact sans-serif interface.
- Square, bordered surfaces with depth created mainly by light and tonal layers.
- Real, attributed Ligue 1, Premier League, La Liga, Bundesliga, and Serie A player and club identities; generated gameplay values and original artwork only.

## Colors

The palette moves from near-black stage surfaces to a small, purposeful lighting sequence; muted blue-grays keep working text legible.

### Primary
- **Cobalt Beam** (#3156ff): Active navigation, stage lighting, and the cool end of the pack-opening gradient.
- **Rose Spill** (#ff6aae): The warm transition in the cyclorama and the active cue marker.

### Secondary
- **Dawn Wash** (#ffc1d6): High-salience labels, current-cue details, ratings, and selected states.

### Neutral
- **Cyclorama Black** (#050811): Main page background.
- **Soft Black** (#0c101b): Recessed navigation and supporting surfaces.
- **Raised Night** (#111724): Raised panels and card surfaces.
- **Day White** (#f7f5ff): Primary text and high-contrast detail.
- **Muted Ink** (#b2b8ca): Supporting copy and secondary labels.
- **Dim Ink** (#727d92): Tertiary labels and quiet metadata.
- **Translucent white rules** (`rgba(235, 239, 255, 0.16)` / `rgba(235, 239, 255, 0.3)`): Borders and dividers; preserve their transparency.

### Named Rules
**The Cue Sequence Rule.** Keep cobalt, rose, dawn, and day as the staged light sequence; do not turn them into unrelated decorative accents.

## Typography

**Display Font:** Stencil, Impact, sans-serif  
**Body Font:** Bahnschrift, "DIN Alternate", sans-serif  
**Label/Mono Font:** Consolas, monospace for data examples and import-format code.

**Character:** Condensed, cut-out display lettering gives the stage its theatrical voice. Bahnschrift/DIN keeps controls, metadata, and explanatory copy crisp and workmanlike.

### Hierarchy
- **Display** (400, `clamp(45px, 4.7vw, 68px)`, 0.96): The pack-stage headline; it reduces to `clamp(34px, 8vw, 40px)` on narrow layouts.
- **Headline** (400, `clamp(42px, 5vw, 68px)`, 0.95): Collection and catalog page titles in Impact with an Arial Narrow fallback.
- **Title** (400, `clamp(27px, 3vw, 41px)`, 1): Reveal headings and section titles.
- **Body** (400, 13–15px, 1.6): Supporting copy, with line lengths constrained by the layout rather than a fixed editorial measure.
- **Label** (700, 8–10px, `.08em`–`.15em`, uppercase when it identifies a cue or system state): Wallet labels, cue names, card rarity, and compact metadata.

### Named Rules
**The Stencil Rule.** Reserve stencil/Impact faces for headlines, ratings, and pack lettering; use the sans-serif stack for controls and prose.

## Layout

The desktop workspace pairs a 252px cue rail with a flexible main stage. At 1080px the rail contracts to 205px and card grids reduce to two columns; at 860px the rail becomes a horizontal three-item navigation, content becomes single-column, and the cue timeline becomes a five-stop grid. The stage maintains a tall, atmospheric canvas while its headline, action, pack, and timeline remain independently positioned.

Use the observed 4px, 8px, 12px, and 20px steps for tight alignment and component gaps. Section padding scales with viewport width; mobile content keeps 20px side gutters. Cards and catalog workbenches use min-width-safe grid tracks to avoid forcing horizontal overflow.

## Elevation & Depth

Depth is primarily tonal: layered navy surfaces, a textured cyclorama, and gradients carry the scene. The sealed pack is the intentional lifted object, with a pronounced shadow and a subtle outer rim; the toast uses a compact shadow for separation. Ordinary cards and controls remain flat.

### Shadow Vocabulary
- **Sealed pack** (`0 24px 54px rgba(0, 0, 0, .38), 0 0 0 8px rgba(8, 13, 30, .32)`): The pack is the one physical object on the stage.
- **Toast** (`0 10px 30px rgba(0,0,0,.4)`): Separate transient feedback from the underlying content.

### Named Rules
**The One Lifted Object Rule.** Keep the pack as the visual hero; do not add competing shadows to ordinary cards or controls.

## Shapes

Surfaces are square-cornered and defined by thin, translucent strokes. The pack uses nested rectangular rims and a diagonal seam; circular forms belong to cue/status lights and the abstract player silhouettes, not generic card corners.

## Components

### Buttons
- **Character:** Direct, compact, and stage-aware.
- **Primary:** A 49px-tall rectangular control with a cobalt-violet-rose gradient, white uppercase label, arrow, and separated credit cost. On narrow screens it keeps the same treatment with a 45px minimum height.
- **Hover / Focus:** Hover brightens and lifts the enabled primary action by 2px. Keyboard focus uses a 2px dawn outline with a 4px offset.
- **Secondary:** A 40px bordered control on a translucent black surface; hover shifts its border to dawn.
- **Pack choices:** The primary control opens one of five free daily packs and shows the remaining count; a secondary 100-credit action remains available as an additional option. Stack both controls on narrow screens.

### Cards / Containers
- **Corner Style:** Square; no radius scale is used.
- **Background:** Matte raised night with an abstract initials portrait; rarity shifts the border and light from cobalt to dawn to rose.
- **Shadow Strategy:** Flat by default; refer to Elevation & Depth for the pack and toast.
- **Border:** Fine translucent white stroke, strengthened for emphasis.
- **Internal Padding:** 20px 18px 15px for revealed cards; collection cards use a tighter 16px inset.
- **Distinctive behavior:** Rating, position, season, club, rarity, six attributes, and the player-detail action sit in a framed, image-free card. The pack tears at its seam; each pull's entrance changes with rarity and the rarest card arrives last.
- **Card access:** Every catalog row opens the same complete, responsive player-card sheet used by the collection; goalkeeper attributes use goalkeeper-specific labels.

### Inputs / Fields
- **Style:** 42px minimum-height dark fields with a thin brighter stroke and compact inset.
- **Focus:** Use the shared dawn focus outline; file drop zones brighten their dashed border and cool wash on hover/focus.
- **Error:** Import feedback uses a distinct pale red text and border treatment.

### Navigation
- **Style:** A vertical cue rail on wide screens, with an active cobalt-to-rose indicator and understated bottom rule.
- **Mobile:** At 860px and below, the rail becomes a horizontal three-item row; preserve the active indicator and readable labels.

### Sealed Pack
The signature pack is a tall, slightly rotated rectangle with layered rims, a sealed seam, restrained diagonal glint, and a cobalt-to-rose print. Opening it tears the foil along its seam with COMMON cobalt, RARE dawn, or ELITE rose light, then reveals three inspectable cards from lowest to highest rarity. Respect reduced-motion preferences.

## Do's and Don'ts

### Do:
- **Do** keep the stage nearly black so the cue sequence has contrast.
- **Do** use the display face for the hero, card rating, and pack title—not long copy.
- **Do** preserve clear borders, readable labels, and the mobile five-stop timeline.
- **Do** preserve real player and club names from all three leagues while clearly labeling generated gameplay ratings and attributes as fictional.

### Don't:
- **Don't** use EA/FUT marks, official card frames or logos, or an unlicensed historical roster.
- **Don't** add rounded, soft consumer-app cards; the implemented surfaces are square and outlined.
- **Don't** introduce extra accent colors that compete with the cobalt-to-rose-to-day sequence.
- **Don't** add depth shadows to ordinary cards or controls.
