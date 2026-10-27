# Book Card UI & Mobile Header Alignment

Implementation plan for refining the book cover presentation, eliminating redundant title and decorative dot patterns, ensuring strict row alignment across cards, and fixing mobile header overflow.

## User Review & Critical Decisions

> [!NOTE]
> All requirements are strictly bound to the requested items (1 through 5). No fonts, theme colors, or extra layouts will be altered.

- **Cover Pattern**: Eliminate radial-gradient dots and spine dash markers. Keep a clean, subtle solid or soft gradient with the centered initial letter and language tag.
- **Card Content Alignment**: Title strictly clamped to 2 lines with min-height of 2 lines, author strictly 1 line truncated, meta line strictly 1 line truncated, and grid container configured with `items-start`.
- **Mobile Header**: Constrain container with `flex-nowrap`, `min-w-0`, `px-4`, and hide secondary actions (theme toggle, palette selector, desktop subtitle) on screens < 640px so Logo, Upload CTA, and User Avatar fit neatly on 360px displays without horizontal overflow.

---

### 1. Overview & Core Concept

- **What It Does**: Streamlines the book card visual display into a clean, physical book cover without visual clutter (no dot pattern, no duplicated title on the cover). Ensures cards across any grid row maintain identical heights and typographic baselines. Eliminates horizontal scrolling and overflow on mobile headers.
- **Target Audience**: Mobile and desktop users browsing the Bengali e-book library.
- **Key Value**: Crisp, legible catalog presentation and seamless mobile usability down to 360px screen widths.

---

### 2. User Experience & Visual Design

- **Book Cover Placeholder**:
  - Remove radial-gradient dot pattern overlay and decorative pill marker.
  - Retain the language badge (e.g., "বাংলা" / "PDF") at the top and the large initial letter centered.
  - Remove the duplicate book title and author text from inside the cover placeholder.
  - Maintain the fixed 2:3 aspect ratio and tactile book spine shadow.
- **Book Metadata Below Cover**:
  - Title: 2 lines reserved (`line-clamp-2` with `min-h-[2.5rem]` / `leading-snug`).
  - Author: 1 line (`truncate`).
  - Meta Line: 1 line (`truncate whitespace-nowrap min-w-0`) displaying Category and Downloads/Rating.
- **Catalog Grid**:
  - `grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5 items-start` ensuring cards do not stretch or stagger unevenly.
- **Header Mobile Viewport (<640px)**:
  - Header row uses `px-4`, `flex-nowrap`, `min-w-0`, and `justify-between`.
  - On mobile screens, secondary actions (palette dropdown, theme toggle button, and small subtitle text) are hidden (`hidden sm:flex`).
  - Essential actions are preserved: Brand Logo + Book Icon, Upload Button, and User Avatar / Sign In button.

---

### 3. Key Product Decisions & Trade-Offs

- **Decision 1: Elimination of Cover Title**:
  - *Chosen Approach*: The book title is rendered only once, below the cover graphic. Inside the cover, only the language marker and large literary initial glyph remain centered.
  - *Why*: Eliminates visual redundancy and prevents text clipping within small mobile cover thumbnails.
- **Decision 2: Strict Row Height Reservation**:
  - *Chosen Approach*: Enforce fixed aspect ratio (`aspect-[2/3]`), explicit 2-line title height reservation, single-line author, and single-line meta text.
  - *Why*: In dynamic catalogs with varying title lengths, single-line titles previously caused adjacent cards to misalign. Reserving exactly two lines ensures consistent baselines across all cards in each row.
- **Decision 3: Mobile Header Item Prioritization**:
  - *Chosen Approach*: Keep the logo, the core Upload action, and user profile avatar visible on mobile, while tucking palette customization and theme switching into desktop view (or profile settings).
  - *Why*: Prevents horizontal layout overflow on narrow 360px phone screens where all 5 header buttons previously caused the profile avatar to clip off the right edge.

---

### 4. Technical Architecture & Component Structure

```
┌─────────────────────────────────────────────────────────────┐
│ Header (sticky top-0, px-4, flex-nowrap, min-w-0)          │
│ ┌──────────────────────┐   ┌──────────────────────────────┐ │
│ │ Logo (e-bookBd)      │   │ [Upload Button] [User Avatar]│ │
│ └──────────────────────┘   └──────────────────────────────┘ │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│ Home / Browse Grid (grid-cols-2 gap-4 items-start)          │
│ ┌───────────────────────────┐ ┌───────────────────────────┐ │
│ │ BookCard                  │ │ BookCard                  │ │
│ │ ┌───────────────────────┐ │ │ ┌───────────────────────┐ │ │
│ │ │ Cover aspect-[2/3]    │ │ │ │ Cover aspect-[2/3]    │ │ │
│ │ │ - Language Badge      │ │ │ │ - Language Badge      │ │ │
│ │ │ - Initial Glyph       │ │ │ │ - Initial Glyph       │ │ │
│ │ └───────────────────────┘ │ │ └───────────────────────┘ │ │
│ │ Title (line-clamp-2)    │ │ │ Title (line-clamp-2)    │ │ │
│ │ Author (truncate, 1-ln) │ │ │ Author (truncate, 1-ln) │ │ │
│ │ Meta (truncate, 1-ln)   │ │ │ Meta (truncate, 1-ln)   │ │ │
│ └───────────────────────────┘ └───────────────────────────┘ │
└─────────────────────────────────────────────────────────────┘
```

### Verification Plan

- Build check using `compile_applet`.
- Validate that the book cover has no dot-grid pattern and no duplicate title.
- Verify identical height and baseline alignment on 2-column mobile grids.
- Verify mobile header elements fit smoothly without overflowing at 360px width.
