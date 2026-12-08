---
name: WeLinc VMMS Web
description: A clear, role-aware workspace for fleet maintenance operations.
colors:
  primary-indigo: "#1a1f6e"
  primary-indigo-dark: "#151b4f"
  action-navy: "#070b45"
  sidebar-navy: "#0f1445"
  accent-gold: "#f4c400"
  page-background: "#f1f5f9"
  card-surface: "#ffffff"
  text-primary: "#0d0d0d"
  text-secondary: "#64748b"
  border: "#e2e8f0"
  input-border: "#cbd5e1"
  status-success: "#10b981"
  status-warning: "#f59e0b"
  status-danger: "#ef4444"
  status-info: "#3b82f6"
typography:
  body:
    fontFamily: "Inter Variable, Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
  title:
    fontFamily: "Inter Variable, Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.4
  label:
    fontFamily: "Inter Variable, Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 700
    lineHeight: 1.33
  control:
    fontFamily: "Inter Variable, Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 600
    lineHeight: 1.43
  field:
    fontFamily: "Inter Variable, Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.43
  data:
    fontFamily: "IBM Plex Mono, ui-monospace, SFMono-Regular, monospace"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: 1.5
rounded:
  compact: "8px"
  control: "12px"
  pill: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.action-navy}"
    textColor: "{colors.card-surface}"
    typography: "{typography.control}"
    rounded: "{rounded.control}"
    padding: "12px 16px"
    height: "44px"
  button-secondary:
    backgroundColor: "{colors.card-surface}"
    textColor: "{colors.text-primary}"
    typography: "{typography.control}"
    rounded: "{rounded.control}"
    padding: "12px 16px"
    height: "44px"
  search-field:
    backgroundColor: "{colors.card-surface}"
    textColor: "{colors.text-primary}"
    typography: "{typography.field}"
    rounded: "{rounded.control}"
    height: "44px"
  table-shell:
    backgroundColor: "{colors.card-surface}"
    rounded: "{rounded.control}"
  status-badge:
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
  navigation-sidebar:
    backgroundColor: "{colors.sidebar-navy}"
    textColor: "{colors.card-surface}"
    typography: "{typography.control}"
    rounded: "{rounded.compact}"
    padding: "12px"
    width: "240px"
---

# Design System: WeLinc VMMS Web

## Overview

**Creative North Star: "Fleet Operations Console"**

The interface is a working console for people coordinating a live vehicle fleet. It favors clear labels, compact information, dependable contrast, and visible next actions. Inter and the deep navy palette keep the application familiar across management pages, while the WeLinc gold mark anchors the navigation.

Structure comes from alignment, spacing, and full borders. Screens stay calm enough to scan while retaining the detail needed for fleet records, schedules, and operational review. The interface adapts its navigation and tables to narrower screens instead of shrinking desktop columns into unreadable content.

**Key Characteristics:**
- Operational and information-dense
- High-contrast navy actions on cool, light surfaces
- Clear status text and role-aware controls
- Responsive navigation and horizontally scrollable data tables

## Colors

The palette pairs deep indigo and navy actions with cool slate surfaces; green, amber, red, and blue communicate status where those states are used.

### Primary
- **Primary Indigo** (#1a1f6e): Shared brand and focus color in the global theme.
- **Deep Indigo** (#151b4f): Darker brand state for hover and emphasis.
- **Action Navy** (#070b45): Primary action buttons and table headers in the shared table components.
- **Sidebar Navy** (#0f1445): Persistent desktop navigation surface.
- **WeLinc Gold** (#f4c400): The navigation identity mark; keep it concentrated there.

### Neutral
- **Cool Slate Canvas** (#f1f5f9): Page background around working surfaces.
- **White Surface** (#ffffff): Tables, cards, fields, and modal surfaces.
- **Near Black** (#0d0d0d): Primary text.
- **Slate Text** (#64748b): Supporting text and secondary labels.
- **Soft Divider** (#e2e8f0): Table and page boundaries.
- **Field Border** (#cbd5e1): Input outline.

### Status
- **Success Green** (#10b981): Active and completed states.
- **Information Blue** (#3b82f6): Informational states.
- **Warning Amber** (#f59e0b): Warning states.
- **Error Red** (#ef4444): Error and critical states.

**The Named-State Rule.** Status colors support a written status label; color alone does not carry the state.

## Typography

**Display Font:** Inter Variable (with Inter and system sans-serif fallbacks)
**Body Font:** Inter Variable (with Inter and system sans-serif fallbacks)
**Label/Mono Font:** IBM Plex Mono for coded or measurement-style data where the interface already uses it.

**Character:** Neutral, compact sans-serif text makes records easy to scan. Weight and size create hierarchy; uppercase is reserved for short table headers and section labels.

### Hierarchy
- **Headline** (600, 24px, 32px line-height): Global page-heading scale; the shared page header uses a more compact 20px title.
- **Title** (600, 20px, 28px line-height): Page titles, modal titles, and prominent section headings.
- **Body** (400, 16px, 24px line-height): Default reading and form text.
- **Control** (400 or 600, 14px, 20px line-height): Table content, buttons, filters, and secondary navigation.
- **Label** (700, 12px, 16px line-height): Compact table headers and status badges.
- **Data** (500, 13px, 20px line-height): Monospaced values only where numeric or coded alignment is useful.

**The Scan-First Rule.** Use size and weight to separate labels, values, and actions; keep long record names in sentence case and allow them to wrap.

## Layout

The desktop shell pairs a fixed 240px sidebar with a flexible content region. The sidebar can collapse to an icon rail. At narrower widths it becomes a top bar with a mobile navigation drawer. Page content uses responsive horizontal padding and a flexible header that wraps its action below the title when needed.

Use a steady 4px-based spacing rhythm, most visibly 8px, 16px, 24px, and 32px. Keep page headers separated from content by a full-width divider. Tables use fixed column proportions and a rounded outer shell; where the available viewport is narrower than the useful table width, preserve readable columns and show the horizontal-scroll cue.

**The Useful-Width Rule.** Keep data columns readable and horizontally scroll the table on small screens; do not compress every column into the viewport.

## Elevation & Depth

Working surfaces are mostly flat and separated by full borders and the page canvas. Use only a subtle shadow on bordered table shells and stronger lift for overlays such as menus and dialogs. Avoid using shadow as the primary way to distinguish ordinary cards.

**The Border-First Rule.** Define page structure with spacing and a complete border; reserve noticeable elevation for content that floats above the page.

## Shapes

Controls and table shells use gently rounded 12px corners. Smaller 8px corners appear on compact navigation marks and utility controls; status badges and compact tags use pill shapes. Borders remain thin and complete, with clipping used for scrollable table shells and modal content.

## Components

### Buttons
- Primary actions use a deep navy fill, white bold text, a 12px corner, and a 44px minimum height with 16px horizontal padding.
- Secondary actions use a white fill and a neutral outline. Warning and destructive variants use semantic amber and red.
- Hover, disabled, and keyboard-focus states remain visible; controls keep their full text labels.

### Chips
- Status badges are compact, pill-shaped, and use a semantic tint with a readable text label.
- Keep active, inactive, pending, and error states distinguishable by both wording and color.

### Cards / Containers
- Table shells use a white surface, a full light border, 12px corners, and subtle separation from the page canvas.
- Modals use the same white surface and corner language, with stronger elevation because they sit above the page.
- Avoid nesting extra cards around shared table shells.

### Inputs / Fields
- Search and form fields use a white surface, cool gray border, 12px corners, and a 44px control height.
- Focus uses a navy border and a soft navy ring. Keep a persistent accessible name even when a shorter mobile placeholder is shown.

### Navigation
- Desktop navigation uses a deep navy panel with white text, a compact gold WeLinc mark, and clear active and hover states.
- At mobile widths, use the top-bar menu affordance and drawer rather than squeezing the desktop rail beside page content.

### Data Tables
- Use the shared rounded table shell, consistent cell spacing, dark navy header, and visible row dividers.
- Keep the Actions column operable while making its header visually hidden and accessible to assistive technology.
- On narrow screens, retain the minimum useful table width and show the horizontal-scroll cue.

**The Shared-Results Rule.** Use the common table and toolbar patterns for record lists so search, status filters, spacing, and pagination behave consistently.

## Do's and Don'ts

### Do:
- **Do** use the semantic palette and preserve the existing navy, gold, and cool-slate identity.
- **Do** keep table actions accessible when their header is visually hidden.
- **Do** make dense record tables scroll horizontally at small widths and tell users how to reach the remaining columns.
- **Do** pair status colors with text labels.

### Don't:
- **Don't** remove visible action controls or their accessible labels to make a table appear simpler.
- **Don't** use color alone to communicate a status.
- **Don't** add noticeable shadows to ordinary working surfaces; depth belongs to overlays.
