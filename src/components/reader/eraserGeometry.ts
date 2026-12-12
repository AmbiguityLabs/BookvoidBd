/**
 * True precision partial eraser geometry engine for PDF vector annotations.
 *
 * Unlike destructive whole-object erasers, this engine:
 *  - Sweeps a circular eraser capsule in isotropic screen pixel space (accounting for aspect ratio).
 *  - Adaptively subdivides intersected polyline segments and binary-searches exact circle boundary cuts.
 *  - Trims, shortens, or splits freehand strokes, signatures, and outline shapes cleanly into surviving sub-strokes.
 *  - Produces an atomic batch diff (deleted / updated / created) for single-step Undo/Redo and batched DB persistence.
 */

import type {
  NormalizedPoint,
  NormalizedRect,
  PageMark,
  PageMarkColor,
  ShapeKind,
} from '../../types';
import {
  fromBasePoint,
  fromBaseRect,
  simplifyPoints,
  toBasePoint,
  toBaseRect,
  type PageRotation,
} from './types';

export interface EraseBatchDiff {
  deleted: PageMark[];
  updated: Array<{ before: PageMark; after: PageMark }>;
  created: Array<{ pageNum: number; rect: NormalizedRect; color: PageMarkColor }>;
}

let splitNonce = 1;

function distPtSegSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) {
    const ex = px - ax;
    const ey = py - ay;
    return ex * ex + ey * ey;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  const ex = px - cx;
  const ey = py - cy;
  return ex * ex + ey * ey;
}

function orientation(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number
): number {
  const v = (by - ay) * (cx - bx) - (bx - ax) * (cy - by);
  if (Math.abs(v) < 1e-9) return 0;
  return v > 0 ? 1 : 2;
}

function onSegment(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  px: number,
  py: number
): boolean {
  return (
    px <= Math.max(ax, bx) + 1e-9 &&
    px >= Math.min(ax, bx) - 1e-9 &&
    py <= Math.max(ay, by) + 1e-9 &&
    py >= Math.min(ay, by) - 1e-9
  );
}

function segmentsIntersect(
  a1x: number,
  a1y: number,
  a2x: number,
  a2y: number,
  b1x: number,
  b1y: number,
  b2x: number,
  b2y: number
): boolean {
  const o1 = orientation(a1x, a1y, a2x, a2y, b1x, b1y);
  const o2 = orientation(a1x, a1y, a2x, a2y, b2x, b2y);
  const o3 = orientation(b1x, b1y, b2x, b2y, a1x, a1y);
  const o4 = orientation(b1x, b1y, b2x, b2y, a2x, a2y);

  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(a1x, a1y, a2x, a2y, b1x, b1y)) return true;
  if (o2 === 0 && onSegment(a1x, a1y, a2x, a2y, b2x, b2y)) return true;
  if (o3 === 0 && onSegment(b1x, b1y, b2x, b2y, a1x, a1y)) return true;
  if (o4 === 0 && onSegment(b1x, b1y, b2x, b2y, a2x, a2y)) return true;
  return false;
}

function distSegSegSq(
  a1x: number,
  a1y: number,
  a2x: number,
  a2y: number,
  b1x: number,
  b1y: number,
  b2x: number,
  b2y: number
): number {
  if (segmentsIntersect(a1x, a1y, a2x, a2y, b1x, b1y, b2x, b2y)) return 0;
  return Math.min(
    distPtSegSq(a1x, a1y, b1x, b1y, b2x, b2y),
    distPtSegSq(a2x, a2y, b1x, b1y, b2x, b2y),
    distPtSegSq(b1x, b1y, a1x, a1y, a2x, a2y),
    distPtSegSq(b2x, b2y, a1x, a1y, a2x, a2y)
  );
}

function segmentTouchesRect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): boolean {
  const x2 = rx + rw;
  const y2 = ry + rh;
  if (Math.max(ax, bx) < rx || Math.min(ax, bx) > x2) return false;
  if (Math.max(ay, by) < ry || Math.min(ay, by) > y2) return false;
  if (ax >= rx && ax <= x2 && ay >= ry && ay <= y2) return true;
  if (bx >= rx && bx <= x2 && by >= ry && by <= y2) return true;
  return (
    segmentsIntersect(ax, ay, bx, by, rx, ry, x2, ry) ||
    segmentsIntersect(ax, ay, bx, by, x2, ry, x2, y2) ||
    segmentsIntersect(ax, ay, bx, by, x2, y2, rx, y2) ||
    segmentsIntersect(ax, ay, bx, by, rx, y2, rx, ry)
  );
}

function findBoundaryEdgePt(
  outPt: NormalizedPoint,
  inPt: NormalizedPoint,
  axPx: number,
  ayPx: number,
  bxPx: number,
  byPx: number,
  rSq: number,
  pageW: number,
  pageH: number
): NormalizedPoint {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 6; i++) {
    const mid = (lo + hi) * 0.5;
    const mx = (outPt[0] + (inPt[0] - outPt[0]) * mid) * pageW;
    const my = (outPt[1] + (inPt[1] - outPt[1]) * mid) * pageH;
    if (distPtSegSq(mx, my, axPx, ayPx, bxPx, byPx) <= rSq) {
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return [
    outPt[0] + (inPt[0] - outPt[0]) * lo,
    outPt[1] + (inPt[1] - outPt[1]) * lo,
  ];
}

export function eraseViewPolylineByCapsule(
  viewPts: NormalizedPoint[],
  segA: NormalizedPoint,
  segB: NormalizedPoint,
  effectiveRadiusPx: number,
  pageW: number,
  pageH: number
): { touched: boolean; pieces: NormalizedPoint[][] } {
  if (viewPts.length === 0) return { touched: false, pieces: [] };

  const axPx = segA[0] * pageW;
  const ayPx = segA[1] * pageH;
  const bxPx = segB[0] * pageW;
  const byPx = segB[1] * pageH;
  const rSq = effectiveRadiusPx * effectiveRadiusPx;

  if (viewPts.length === 1) {
    const px = viewPts[0][0] * pageW;
    const py = viewPts[0][1] * pageH;
    if (distPtSegSq(px, py, axPx, ayPx, bxPx, byPx) <= rSq) {
      return { touched: true, pieces: [] };
    }
    return { touched: false, pieces: [viewPts] };
  }

  // Fast coarse check before any subdivision
  let anyNear = false;
  const nearLimitSq = (effectiveRadiusPx + 2) * (effectiveRadiusPx + 2);
  for (let i = 0; i < viewPts.length - 1; i++) {
    const p0x = viewPts[i][0] * pageW;
    const p0y = viewPts[i][1] * pageH;
    const p1x = viewPts[i + 1][0] * pageW;
    const p1y = viewPts[i + 1][1] * pageH;
    if (distSegSegSq(p0x, p0y, p1x, p1y, axPx, ayPx, bxPx, byPx) <= nearLimitSq) {
      anyNear = true;
      break;
    }
  }
  if (!anyNear) return { touched: false, pieces: [viewPts] };

  // Adaptively densify ONLY near the eraser capsule
  const stepPx = Math.max(1.5, Math.min(4.5, effectiveRadiusPx * 0.24));
  const checkBandSq = (effectiveRadiusPx + stepPx * 2) * (effectiveRadiusPx + stepPx * 2);
  const dense: NormalizedPoint[] = [viewPts[0]];

  for (let i = 0; i < viewPts.length - 1; i++) {
    const p0 = viewPts[i];
    const p1 = viewPts[i + 1];
    const p0x = p0[0] * pageW;
    const p0y = p0[1] * pageH;
    const p1x = p1[0] * pageW;
    const p1y = p1[1] * pageH;
    const dSq = distSegSegSq(p0x, p0y, p1x, p1y, axPx, ayPx, bxPx, byPx);

    if (dSq <= checkBandSq) {
      const lenPx = Math.hypot(p1x - p0x, p1y - p0y);
      const steps = Math.min(240, Math.max(1, Math.ceil(lenPx / stepPx)));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        dense.push([p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t]);
      }
    } else {
      dense.push(p1);
    }
  }

  let erasedAnyPoint = false;
  const pieces: NormalizedPoint[][] = [];
  let current: NormalizedPoint[] = [];

  const isInside = (pt: NormalizedPoint) =>
    distPtSegSq(pt[0] * pageW, pt[1] * pageH, axPx, ayPx, bxPx, byPx) <= rSq;

  let prevPt = dense[0];
  let prevIn = isInside(prevPt);
  if (prevIn) {
    erasedAnyPoint = true;
  } else {
    current.push(prevPt);
  }

  for (let i = 1; i < dense.length; i++) {
    const pt = dense[i];
    const currIn = isInside(pt);
    if (currIn) erasedAnyPoint = true;

    if (!prevIn && !currIn) {
      current.push(pt);
    } else if (!prevIn && currIn) {
      const edge = findBoundaryEdgePt(prevPt, pt, axPx, ayPx, bxPx, byPx, rSq, pageW, pageH);
      if (Math.hypot(edge[0] - prevPt[0], edge[1] - prevPt[1]) > 1e-5) {
        current.push(edge);
      }
      if (current.length >= 2) {
        pieces.push(simplifyPoints(current, 0.00065));
      }
      current = [];
    } else if (prevIn && !currIn) {
      const edge = findBoundaryEdgePt(pt, prevPt, axPx, ayPx, bxPx, byPx, rSq, pageW, pageH);
      current = [];
      if (Math.hypot(pt[0] - edge[0], pt[1] - edge[1]) > 1e-5) {
        current.push(edge, pt);
      } else {
        current.push(pt);
      }
    }

    prevPt = pt;
    prevIn = currIn;
  }

  if (current.length >= 2) {
    pieces.push(simplifyPoints(current, 0.00065));
  }

  if (!erasedAnyPoint) {
    return { touched: false, pieces: [viewPts] };
  }

  return { touched: true, pieces };
}

function bboxOfPoints(pts: NormalizedPoint[]): { x: number; y: number; w: number; h: number } {
  let minX = 1;
  let minY = 1;
  let maxX = 0;
  let maxY = 0;
  for (const [px, py] of pts) {
    if (px < minX) minX = px;
    if (py < minY) minY = py;
    if (px > maxX) maxX = px;
    if (py > maxY) maxY = py;
  }
  return {
    x: minX,
    y: minY,
    w: Math.max(0.004, maxX - minX),
    h: Math.max(0.004, maxY - minY),
  };
}

function sampleShapeOutlineInView(
  shape: ShapeKind,
  vx: number,
  vy: number,
  vw: number,
  vh: number,
  strokeW: number,
  x1?: number,
  y1?: number,
  x2?: number,
  y2?: number
): NormalizedPoint[][] {
  if (shape === 'line' || shape === 'arrow' || shape === 'double-arrow') {
    const ax1 = x1 ?? vx;
    const ay1 = y1 ?? vy;
    const ax2 = x2 ?? vx + vw;
    const ay2 = y2 ?? vy + vh;
    const paths: NormalizedPoint[][] = [[[ax1, ay1], [ax2, ay2]]];
    const sw = Math.max(0.002, strokeW * 0.0022);
    const headLen = Math.max(0.018, sw * 3.4);
    const angle = Math.atan2(ay2 - ay1, ax2 - ax1);
    const makeArrowHead = (tipX: number, tipY: number, dirAngle: number): NormalizedPoint[] => [
      [tipX - headLen * Math.cos(dirAngle - Math.PI / 6), tipY - headLen * Math.sin(dirAngle - Math.PI / 6)],
      [tipX, tipY],
      [tipX - headLen * Math.cos(dirAngle + Math.PI / 6), tipY - headLen * Math.sin(dirAngle + Math.PI / 6)],
    ];
    if (shape === 'arrow' || shape === 'double-arrow') {
      paths.push(makeArrowHead(ax2, ay2, angle));
    }
    if (shape === 'double-arrow') {
      paths.push(makeArrowHead(ax1, ay1, angle + Math.PI));
    }
    return paths;
  }

  if (shape === 'circle') {
    const cx = vx + vw * 0.5;
    const cy = vy + vh * 0.5;
    const rx = vw * 0.5;
    const ry = vh * 0.5;
    const pts: NormalizedPoint[] = [];
    const segs = 40;
    for (let i = 0; i <= segs; i++) {
      const a = (Math.PI * 2 * i) / segs;
      pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
    }
    return [pts];
  }

  if (shape === 'triangle') {
    return [[
      [vx + vw * 0.5, vy],
      [vx + vw, vy + vh],
      [vx, vy + vh],
      [vx + vw * 0.5, vy],
    ]];
  }

  if (shape === 'star') {
    const cx = vx + vw * 0.5;
    const cy = vy + vh * 0.5;
    const pts: NormalizedPoint[] = [];
    for (let i = 0; i <= 10; i++) {
      const idx = i % 10;
      const rScale = idx % 2 === 0 ? 0.5 : 0.21;
      const ang = (Math.PI / 5) * idx - Math.PI / 2;
      pts.push([cx + vw * rScale * Math.cos(ang), cy + vh * rScale * Math.sin(ang)]);
    }
    return [pts];
  }

  if (shape === 'callout') {
    const tailY = vy + vh * 0.82;
    return [[
      [vx, vy],
      [vx + vw, vy],
      [vx + vw, tailY],
      [vx + vw * 0.38, tailY],
      [vx + vw * 0.2, vy + vh],
      [vx + vw * 0.24, tailY],
      [vx, tailY],
      [vx, vy],
    ]];
  }

  // rect / rounded-rect
  return [[
    [vx, vy],
    [vx + vw, vy],
    [vx + vw, vy + vh],
    [vx, vy + vh],
    [vx, vy],
  ]];
}

export function computeEraseStep(
  marks: PageMark[],
  segA: NormalizedPoint,
  segB: NormalizedPoint,
  radiusPx: number,
  pageW: number,
  pageH: number,
  rotation: PageRotation
): { nextMarks: PageMark[]; changed: boolean } {
  let changed = false;
  const nextMarks: PageMark[] = [];
  const rx = radiusPx / Math.max(64, pageW);
  const ry = radiusPx / Math.max(64, pageH);

  for (const mark of marks) {
    const r = mark.rect;
    if (!r) {
      nextMarks.push(mark);
      continue;
    }

    if (r.kind === 'stroke' && r.points && r.points.length > 0) {
      const viewPts = r.points.map((pt) => fromBasePoint(pt, rotation));
      const strokeHalfPx = Math.max(
        1,
        (((r.strokeW ?? 4) * (r.pen === 'marker' ? 4.4 : 2.1)) * pageW) / 2000
      );
      const res = eraseViewPolylineByCapsule(
        viewPts,
        segA,
        segB,
        radiusPx + strokeHalfPx * 0.45,
        pageW,
        pageH
      );

      if (!res.touched) {
        nextMarks.push(mark);
        continue;
      }

      changed = true;
      res.pieces.forEach((piece, idx) => {
        const basePts = piece.map((pt) => toBasePoint(pt, rotation));
        const box = bboxOfPoints(basePts);
        const nextRect: NormalizedRect = {
          ...r,
          x: box.x,
          y: box.y,
          w: box.w,
          h: box.h,
          points: basePts,
        };
        if (idx === 0) {
          nextMarks.push({ ...mark, rect: nextRect });
        } else {
          nextMarks.push({
            ...mark,
            id: `split-${mark.id}-${splitNonce++}`,
            rect: nextRect,
          });
        }
      });
      continue;
    }

    if (r.kind === 'signature' && r.paths && r.paths.length > 0) {
      const vr = fromBaseRect(r, rotation);
      let anyTouched = false;
      const survivingViewPaths: NormalizedPoint[][] = [];

      for (const path of r.paths) {
        const viewPath: NormalizedPoint[] = path.map(([px, py]) => [
          vr.x + px * vr.w,
          vr.y + py * vr.h,
        ]);
        const strokeHalfPx = Math.max(1, (((r.strokeW ?? 4) * 2.2) * pageW) / 2000);
        const res = eraseViewPolylineByCapsule(
          viewPath,
          segA,
          segB,
          radiusPx + strokeHalfPx * 0.45,
          pageW,
          pageH
        );
        if (res.touched) anyTouched = true;
        survivingViewPaths.push(...res.pieces);
      }

      if (!anyTouched) {
        nextMarks.push(mark);
        continue;
      }

      changed = true;
      if (survivingViewPaths.length === 0) {
        continue;
      }

      const allPts = survivingViewPaths.flat();
      const viewBox = bboxOfPoints(allPts);
      const relPaths: NormalizedPoint[][] = survivingViewPaths.map((vp) =>
        vp.map(([px, py]) => [
          Math.max(0, Math.min(1, (px - viewBox.x) / Math.max(1e-4, viewBox.w))),
          Math.max(0, Math.min(1, (py - viewBox.y) / Math.max(1e-4, viewBox.h))),
        ])
      );
      const baseBox = toBaseRect(viewBox, rotation);
      nextMarks.push({
        ...mark,
        rect: {
          ...r,
          ...baseBox,
          paths: relPaths,
        },
      });
      continue;
    }

    if (r.kind === 'shape' && r.shape && !r.filled) {
      const vr = fromBaseRect(r, rotation);
      const vp1 =
        r.x1 !== undefined && r.y1 !== undefined ? fromBasePoint([r.x1, r.y1], rotation) : undefined;
      const vp2 =
        r.x2 !== undefined && r.y2 !== undefined ? fromBasePoint([r.x2, r.y2], rotation) : undefined;
      const shapePaths = sampleShapeOutlineInView(
        r.shape,
        vr.x,
        vr.y,
        vr.w,
        vr.h,
        r.strokeW ?? 4,
        vp1?.[0],
        vp1?.[1],
        vp2?.[0],
        vp2?.[1]
      );
      const strokeHalfPx = Math.max(1, (((r.strokeW ?? 4) * 2.2) * pageW) / 2000);
      let anyTouched = false;
      const survivingPieces: NormalizedPoint[][] = [];

      for (const sp of shapePaths) {
        const res = eraseViewPolylineByCapsule(
          sp,
          segA,
          segB,
          radiusPx + strokeHalfPx * 0.45,
          pageW,
          pageH
        );
        if (res.touched) anyTouched = true;
        survivingPieces.push(...res.pieces);
      }

      if (!anyTouched) {
        nextMarks.push(mark);
        continue;
      }

      changed = true;
      survivingPieces.forEach((piece, idx) => {
        const basePts = piece.map((pt) => toBasePoint(pt, rotation));
        const box = bboxOfPoints(basePts);
        const strokeRect: NormalizedRect = {
          x: box.x,
          y: box.y,
          w: box.w,
          h: box.h,
          v: 2,
          kind: 'stroke',
          pen: 'pen',
          hex: r.hex,
          opacity: r.opacity ?? 1,
          strokeW: r.strokeW ?? 4,
          points: basePts,
        };
        if (idx === 0) {
          nextMarks.push({ ...mark, rect: strokeRect });
        } else {
          nextMarks.push({
            ...mark,
            id: `split-${mark.id}-${splitNonce++}`,
            rect: strokeRect,
          });
        }
      });
      continue;
    }

    // Highlight, Text Box, Sticky Note, or Filled Shape: erase when eraser touches its bounds
    const vr = fromBaseRect(r, rotation);
    const minW = r.kind === 'sticky' ? Math.max(0.18, vr.w) : vr.w;
    const minH = r.kind === 'sticky' ? Math.max(0.1, vr.h) : vr.h;
    if (
      segmentTouchesRect(
        segA[0],
        segA[1],
        segB[0],
        segB[1],
        vr.x - rx,
        vr.y - ry,
        minW + rx * 2,
        minH + ry * 2
      )
    ) {
      changed = true;
      continue;
    }

    nextMarks.push(mark);
  }

  return { nextMarks, changed };
}

export function diffMarksForCommit(
  pageNum: number,
  originalMarks: PageMark[],
  finalMarks: PageMark[]
): EraseBatchDiff {
  const origById = new Map<string, PageMark>();
  for (const m of originalMarks) origById.set(m.id, m);

  const finalById = new Map<string, PageMark>();
  const created: Array<{ pageNum: number; rect: NormalizedRect; color: PageMarkColor }> = [];
  const updated: Array<{ before: PageMark; after: PageMark }> = [];

  for (const m of finalMarks) {
    finalById.set(m.id, m);
    const orig = origById.get(m.id);
    if (!orig) {
      if (m.rect) {
        created.push({ pageNum, rect: m.rect, color: m.color });
      }
    } else if (JSON.stringify(orig.rect) !== JSON.stringify(m.rect)) {
      updated.push({ before: orig, after: m });
    }
  }

  const deleted: PageMark[] = [];
  for (const orig of originalMarks) {
    if (!finalById.has(orig.id)) {
      deleted.push(orig);
    }
  }

  return { deleted, updated, created };
}
