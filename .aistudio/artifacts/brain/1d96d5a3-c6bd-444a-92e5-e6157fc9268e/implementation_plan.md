# Book Card & Bookmark UI Refinements Across All Screens

Implementation plan to fix the bookmark button color contrast issue and ensure cover placeholder consistency and row alignment across all screens.

## User Review & Critical Decisions

> [!IMPORTANT]
> - **Bookmark Active State Contrast**: When the bookmark button was toggled active, the icon was styled with `text-[var(--brand)] fill-current` against a `bg-[var(--brand-600)]` button background, causing the icon to be the exact same color as its background. We will fix this by providing clear contrast: when bookmarked, the button renders with a distinct filled amber bookmark icon (`text-amber-500 fill-amber-500`) with an amber-tinted background (`bg-amber-500/15 border-amber-500/30`), or a crisp white icon on brand background, ensuring the bookmark never blends in.
> - **Consistent Cover Placeholder Across All Screens**: Update `BookDetailScreen.tsx` (and any other view) to completely remove the radial-gradient dot pattern and the duplicate title/divider on the cover placeholder, matching `BookCard.tsx`.
> - **Grid Alignment on Library & Related Screens**: Ensure `items-start` is applied to `LibraryScreen.tsx` (bookmarks grid) and `BookDetailScreen.tsx` (related books grid) for uniform card alignment throughout the app.

---

### 1. Overview & Core Concept

- **What It Does**:
  1. Fixes the bookmark button on `BookDetailScreen` so that upon clicking, the bookmark icon remains clearly visible, distinct, and high-contrast in both light and dark themes.
  2. Ensures that the book cover placeholder cleanup (no dotted pattern, no duplicate title on cover) is applied comprehensively everywhere books appear, including the Book Detail view.
  3. Ensures all book grids across Library and Related Books use `items-start` to maintain identical card heights and text baseline alignments.

---

### 2. User Experience & Visual Design

- **Bookmark Action Button**:
  - *Inactive State*: Clean outline bookmark icon with `text-[var(--muted)]` on a neutral secondary button.
  - *Active State (Bookmarked)*: Clear, filled bookmark icon in luminous warm amber (`text-amber-500 fill-amber-500 dark:text-amber-400 dark:fill-amber-400`) on a subtle warm background (`bg-amber-500/15 border-amber-500/30`), completely eliminating any color collision or disappearance.
- **Book Detail Cover Canvas**:
  - Remove radial-gradient dot grid overlay (`bg-[radial-gradient(#fff_1px,transparent_1px)]`).
  - Remove duplicate bottom title snippet and divider line (`border-t border-white/10`).
  - Keep edition / language badge and centered prominent literary glyph.
- **Library & Related Books Grid**:
  - Add `items-start` to `LibraryScreen` bookmark list and `BookDetailScreen` related books grid.

---

### 3. Key Product Decisions & Trade-Offs

- **Decision 1: Bookmark Color Scheme**:
  - *Chosen Approach*: Use the design system's warm amber bookmark color (`--vote` / amber) with filled icon and gentle tinted background.
  - *Why*: The design tokens already assign amber for bookmarks/votes (`--vote`). This creates an immediate visual indicator of a saved item that pops against both the dark (#181B1E) and light (#FFFFFF) surfaces, with zero blending into the teal primary brand color.
- **Decision 2: Comprehensive Cover Cleanup**:
  - *Chosen Approach*: Synchronize `BookDetailScreen` cover placeholder with the rules applied to `BookCard`.
  - *Why*: Solves the "সব জায়গায় হয়নি" issue where navigating into the detail page still showed the old dotted overlay and redundant title text.

---

### 4. Technical Architecture & Component Mapping

```
┌─────────────────────────────────────────────────────────────┐
│ BookDetailScreen                                            │
│ ┌───────────────────────┐   ┌─────────────────────────────┐ │
│ │ Cover Placeholder     │   │ Action Buttons              │ │
│ │ - Subtle gradient     │   │ - Download PDF [Primary]    │ │
│ │ - NO dot pattern      │   │ - Bookmark [Active Amber]   │ │
│ │ - NO duplicate title  │   │   (High contrast, no blend) │ │
│ │ - Language & Initial  │   │ - Favorite / Like           │ │
│ └───────────────────────┘   └─────────────────────────────┘ │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│ LibraryScreen & Related Books (items-start alignment)       │
│ ┌───────────────────────────┐ ┌───────────────────────────┐ │
│ │ BookCard                  │ │ BookCard                  │ │
│ └───────────────────────────┘ └───────────────────────────┘ │
└─────────────────────────────────────────────────────────────┘
```

### Verification Plan

- Verify bookmark button toggles between inactive (muted outline) and active (high-contrast filled amber).
- Verify bookmark icon is clearly visible in both Light and Dark themes with contrast ≥ 4.5:1.
- Verify `BookDetailScreen` placeholder cover has no dot-grid pattern and no duplicate title text.
- Verify compilation with `compile_applet` and `lint_applet`.
