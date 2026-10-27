# Universal Lightweight Image Editor & Optimization Plan

A distraction-free, high-performance HTML5 Canvas image editor for e-bookBd that handles all website image workflows—including book covers and profile avatars—with zero heavy dependencies, context-aware aspect ratios, and an instant before-and-after comparison.

### User Review & Critical Decisions

> [!IMPORTANT]
> The following decisions were clarified and aligned with your performance and UX goals:
> - **Aspect Ratios**: Automatically defaults based on image context (2:3 for book covers, 1:1 for profile avatars), while still allowing the user to select alternative ratios (3:4, 1:1, or Free crop).
> - **Preview Mode**: The heavy, power-draining 3D shelf perspective preview is removed and replaced with a lightweight, clean **Before & After comparison** view.
> - **Clutter Removal**: All verbose subtitles, tutorial paragraphs, and decorative descriptions have been eliminated from the editor modal for a clean, focused editing experience.
> - **Optimization & Export**: Zero heavy image processing libraries. Uses hardware-accelerated HTML5 Canvas with automatic WebP compression tuned per context (high-resolution compact covers and featherweight profile avatars).

---

### 1. Overview & Core Concept

Currently, the website contains a cover-specific modal (`CoverEditorModal`) with heavy 3D perspective animations, lengthy helper text, and no support for profile avatar editing. Profile picture uploads in `ProfileScreen` bypass any cropping or standardization entirely.

This initiative transforms the component into a single **Universal Image Editor** (`ImageEditorModal`):
1. **Universal Usage**: Serves both book cover uploads in `UploadScreen` and profile photo updates in `ProfileScreen`.
2. **Context-Aware Defaults**: Automatically initializes with standard `2:3` book ratio or `1:1` avatar circle mask, while retaining fast ratio adjustment buttons.
3. **Transparent Before & After Preview**: Provides an instant, side-by-side or split visual comparison between the raw uploaded photo and the processed crop, replacing simulated 3D shelf graphics.
4. **Featherweight Footprint**: Pure native HTML5 Canvas API and pointer events with zero external image processing packages, minimizing mobile memory usage and battery consumption.

---

### 2. User Experience & Visual Design

#### Visual Layout & Flow
```
┌─────────────────────────────────────────────────────────────┐
│ [Crop Icon] Image Editor                     [Compare]  [X] │
├──────────────────────────────┬──────────────────────────────┤
│                              │ ASPECT RATIO                 │
│    ┌────────────────────┐    │ [ 2:3 ]  [ 1:1 ]  [ Free ]   │
│    │                    │    ├──────────────────────────────┤
│    │  Interactive Canvas│    │ ZOOM & ROTATE                │
│    │  (Pan / Zoom Grid) │    │ [-] ━━━━●━━━━━ [+]  [Rotate] │
│    │                    │    ├──────────────────────────────┤
│    └────────────────────┘    │ QUICK ADJUSTMENTS            │
│                              │ [Reset Position]             │
├──────────────────────────────┴──────────────────────────────┤
│ [Cancel]                                 [Apply & Save]     │
└─────────────────────────────────────────────────────────────┘
```

#### Key User Workflows
1. **Book Cover Upload Flow (`UploadScreen`)**:
   - User picks a photo for a book.
   - The editor opens automatically with standard `2:3` ratio locked.
   - The user pans and zooms using smooth touch gestures or wheel/sliders.
   - Tapping "Compare" instantly toggles between original and cropped output.
   - Tapping "Apply" compresses the result to WebP (600×900px, ~70–120KB) and attaches it to the book submission.
2. **Profile Avatar Flow (`ProfileScreen`)**:
   - User taps "Change Photo" in their profile.
   - The editor opens with `1:1` square ratio and a circular guide overlay.
   - User centers their face or portrait within the circle.
   - Tapping "Apply" exports an optimized square WebP (384×384px, ~25–40KB) and updates the avatar immediately.

#### Typography & Theme Integration
- Uses the existing e-bookBd design tokens (`var(--brand)`, `var(--surface)`, `var(--ink)`, `var(--line)`).
- Full dark mode and light mode contrast compliance (WCAG AA).
- Touch target hitboxes $\ge 44\times 44\text{px}$ for all mobile controls.

---

### 3. Key Product Decisions & Trade-Offs

#### Decision 1: Lightweight Canvas vs. Third-Party Cropping Libraries
- **Chosen Approach**: Native HTML5 Offscreen/DOM Canvas with standard pointer events (`PointerDown`, `PointerMove`, `PointerUp`).
- **Why**: Zero bundle weight added; zero runtime dependencies; direct hardware acceleration on mobile GPUs; avoids heavy external libraries like `cropperjs` or `fabric`.
- **Alternative Considered**: Installing an npm package like `react-image-crop` or `cropperjs`. Rejected because it introduces unnecessary bundle bloat and memory overhead on mid-range Android devices.

#### Decision 2: Before & After Comparison vs. 3D Shelf Simulation
- **Chosen Approach**: A fast, transparent 2D comparison showing original source vs. framed crop.
- **Why**: 3D CSS transforms and simulated shadow layers degrade frame rates on low-power devices. A clean before-and-after view provides immediate clarity without computational lag.

#### Decision 3: Automated Compression Pipeline
- **Chosen Approach**: Canvas `toBlob('image/webp', 0.88)` with fallback to JPEG if WebP is unsupported.
- **Why**: Reduces image payload sizes by up to 60% compared to uncompressed JPEG/PNG, speeding up network transfers and saving user mobile data.

---

### 4. Technical Architecture & Data Strategy

```
┌────────────────────────────────────────────────────────┐
│                   Website Upload Points                │
│   ┌───────────────────────┐    ┌───────────────────┐   │
│   │   UploadScreen.tsx    │    │ ProfileScreen.tsx │   │
│   │  (Book Cover - 2:3)   │    │  (Avatar - 1:1)   │   │
│   └───────────┬───────────┘    └─────────┬─────────┘   │
└───────────────┼──────────────────────────┼─────────────┘
                │                          │
                ▼                          ▼
┌────────────────────────────────────────────────────────┐
│              Universal ImageEditorModal                │
│  ┌──────────────────────────────────────────────────┐  │
│  │ State: pan (x,y), zoom, rotation, aspect ratio   │  │
│  ├──────────────────────────────────────────────────┤  │
│  │ Gesture Handler: Touch/Pointer drag & pinch-zoom │  │
│  ├──────────────────────────────────────────────────┤  │
│  │ Preview Mode: Live Canvas vs. Side-by-Side View  │  │
│  ├──────────────────────────────────────────────────┤  │
│  │ Render Engine: Native 2D Canvas Context          │  │
│  └──────────────────────────┬───────────────────────┘  │
└─────────────────────────────┼──────────────────────────┘
                              │
                              ▼
┌────────────────────────────────────────────────────────┐
│            Export & Optimization Pipeline              │
│  • Off-screen Canvas rendering at target dimensions    │
│  • Canvas.toBlob('image/webp', quality)                │
│  • Returns: { file, blob, dataUrl, width, height }     │
└────────────────────────────────────────────────────────┘
```

#### State & Property Mapping
| Prop / State | Type | Description |
|---|---|---|
| `mode` | `'cover' \| 'avatar' \| 'general'` | Sets default aspect ratio (2:3 for cover, 1:1 for avatar) and circular guide |
| `aspectRatio` | `'2:3' \| '3:4' \| '1:1' \| 'free'` | Currently active cropping aspect ratio |
| `pan` | `{ x: number, y: number }` | Canvas offset in pixel coordinates |
| `zoom` | `number` (0.8 to 3.0) | Pinch/slider scale multiplier |
| `rotation` | `0 \| 90 \| 180 \| 270` | Clockwise rotation angle |
| `showComparison` | `boolean` | Toggles transparent Before/After comparison view |
| `onApply` | `(result: ImageEditorResult) => void` | Emits processed File, Blob, dimensions, and dataUrl |

---

### 5. Implementation Stages & Verification

1. **Step 1: Universal Modal Creation (`src/components/ui/ImageEditorModal.tsx`)**
   - Create the refactored, lightweight image editor component.
   - Implement clean HTML5 Canvas gesture controls without verbose descriptions or 3D elements.
   - Add the Before & After comparison feature.
   - Add context modes (`cover` and `avatar`).
2. **Step 2: Connect Book Upload Screen (`src/components/screens/UploadScreen.tsx`)**
   - Wire the new `ImageEditorModal` into the cover upload flow with `mode="cover"`.
3. **Step 3: Connect Profile Avatar Screen (`src/components/screens/ProfileScreen.tsx`)**
   - Wire `ImageEditorModal` into avatar uploads with `mode="avatar"` and circular mask.
4. **Step 4: Cleanup & Deprecation**
   - Replace or deprecate legacy `CoverEditorModal.tsx` references cleanly to eliminate dead code.
5. **Step 5: Compilation & Verification**
   - Run `compile_applet` to verify TypeScript types, bundle cleanliness, and build success.
