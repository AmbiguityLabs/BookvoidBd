/**
 * Client-side PNG Snapshot Exporter for an annotated PDF textbook page.
 * Composites the currently painted PDF <canvas> with saved vector annotations
 * (ink strokes, highlights, shapes, sticky notes, text boxes, signatures).
 */

import type { NormalizedPoint, PageMark } from '../types';
import {
  fromBasePoint,
  fromBaseRect,
  hexToRgba,
  resolveMarkHex,
  type PageRotation,
} from '../components/reader/types';

function drawSmoothStroke(
  ctx: CanvasRenderingContext2D,
  pts: NormalizedPoint[],
  w: number,
  h: number
) {
  if (pts.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(pts[0][0] * w, pts[0][1] * h);
  if (pts.length === 1) {
    ctx.lineTo(pts[0][0] * w + 0.5, pts[0][1] * h + 0.5);
  } else {
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = ((pts[i][0] + pts[i + 1][0]) * 0.5) * w;
      const my = ((pts[i][1] + pts[i + 1][1]) * 0.5) * h;
      ctx.quadraticCurveTo(pts[i][0] * w, pts[i][1] * h, mx, my);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last[0] * w, last[1] * h);
  }
  ctx.stroke();
}

export async function exportAnnotatedPagePng(
  pageNum: number,
  marks: PageMark[],
  bookTitle: string,
  rotation: PageRotation,
  filterCss?: string
): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const slot = document.querySelector(`[data-page-number="${pageNum}"]`);
  const srcCanvas = slot?.querySelector('canvas');
  if (!srcCanvas || srcCanvas.width === 0 || srcCanvas.height === 0) {
    return false;
  }

  const out = document.createElement('canvas');
  out.width = srcCanvas.width;
  out.height = srcCanvas.height;
  const ctx = out.getContext('2d');
  if (!ctx) return false;

  ctx.save();
  if (filterCss) {
    ctx.filter = filterCss;
  }
  ctx.drawImage(srcCanvas, 0, 0);
  ctx.restore();

  const w = out.width;
  const h = out.height;
  const scaleFactor = Math.max(1, w / 1000);

  for (const mark of marks) {
    const r = mark.rect;
    if (!r || r.surface === 'notebook') continue;
    const hex = resolveMarkHex(mark);
    const opacity = r.opacity ?? 1;
    const strokeW = (r.strokeW ?? 4) * scaleFactor;

    ctx.save();
    if (r.kind === 'stroke' && r.points && r.points.length > 0) {
      const viewPts = r.points.map((p) => fromBasePoint(p, rotation));
      const pen = r.pen || 'pen';
      ctx.strokeStyle = hex;
      ctx.lineCap = pen === 'marker' ? 'square' : 'round';
      ctx.lineJoin = 'round';
      ctx.globalAlpha = pen === 'marker' ? Math.min(0.48, opacity * 0.42) : opacity;
      ctx.lineWidth = Math.max(1.5, strokeW * (pen === 'marker' ? 4.4 : 2.1));
      if (pen === 'fountain') ctx.lineWidth *= 1.18;
      drawSmoothStroke(ctx, viewPts, w, h);
    } else if (r.kind === 'signature' && r.paths) {
      const vr = fromBaseRect(r, rotation);
      ctx.strokeStyle = hex;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalAlpha = opacity;
      ctx.lineWidth = Math.max(2, strokeW * 1.8);
      for (const pathPts of r.paths) {
        const mapped = pathPts.map(
          ([px, py]) => [vr.x + px * vr.w, vr.y + py * vr.h] as NormalizedPoint
        );
        drawSmoothStroke(ctx, mapped, w, h);
      }
    } else if (r.kind === 'shape' && r.shape) {
      const vr = fromBaseRect(r, rotation);
      const vx = vr.x * w;
      const vy = vr.y * h;
      const vw = Math.max(4, vr.w * w);
      const vh = Math.max(4, vr.h * h);
      ctx.strokeStyle = hex;
      ctx.globalAlpha = opacity;
      ctx.lineWidth = Math.max(2, strokeW * 2.2);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (r.shape === 'line' || r.shape === 'arrow' || r.shape === 'double-arrow') {
        const p1 = r.x1 !== undefined && r.y1 !== undefined ? fromBasePoint([r.x1, r.y1], rotation) : [vr.x, vr.y];
        const p2 = r.x2 !== undefined && r.y2 !== undefined ? fromBasePoint([r.x2, r.y2], rotation) : [vr.x + vr.w, vr.y + vr.h];
        ctx.beginPath();
        ctx.moveTo(p1[0] * w, p1[1] * h);
        ctx.lineTo(p2[0] * w, p2[1] * h);
        ctx.stroke();
      } else if (r.shape === 'circle') {
        ctx.beginPath();
        ctx.ellipse(vx + vw / 2, vy + vh / 2, vw / 2, vh / 2, 0, 0, Math.PI * 2);
        if (r.filled) {
          ctx.fillStyle = hexToRgba(hex, Math.min(0.32, opacity * 0.45));
          ctx.fill();
        }
        ctx.stroke();
      } else {
        ctx.strokeRect(vx, vy, vw, vh);
        if (r.filled) {
          ctx.fillStyle = hexToRgba(hex, Math.min(0.32, opacity * 0.45));
          ctx.fillRect(vx, vy, vw, vh);
        }
      }
    } else if (r.kind === 'text' || r.kind === 'sticky') {
      const vr = fromBaseRect(r, rotation);
      const vx = vr.x * w;
      const vy = vr.y * h;
      const vw = Math.max(160 * scaleFactor, vr.w * w);
      const vh = Math.max(44 * scaleFactor, vr.h * h);
      if (r.kind === 'sticky') {
        ctx.fillStyle = hexToRgba(hex, 0.92);
        ctx.fillRect(vx, vy, vw, vh);
        ctx.fillStyle = '#18181B';
      } else {
        ctx.fillStyle = hex;
      }
      const fs = Math.round(((r.fontSize || 15) * w) / 560);
      ctx.font = `${r.italic ? 'italic ' : ''}${r.bold ? 'bold ' : '500 '}${fs}px sans-serif`;
      ctx.textBaseline = 'top';
      ctx.fillText(r.text || mark.note || '', vx + 8 * scaleFactor, vy + 6 * scaleFactor, vw - 16 * scaleFactor);
    } else {
      // Box highlight
      const vr = fromBaseRect(r, rotation);
      ctx.fillStyle = hexToRgba(hex, Math.min(0.46, r.opacity ?? 0.34));
      ctx.fillRect(vr.x * w, vr.y * h, vr.w * w, vr.h * h);
    }
    ctx.restore();
  }

  return new Promise<boolean>((resolve) => {
    out.toBlob((blob) => {
      if (!blob) {
        resolve(false);
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const safeTitle = (bookTitle || 'page').replace(/[^a-zA-Z0-9\u0980-\u09FF_-]+/g, '_').slice(0, 40);
      a.href = url;
      a.download = `${safeTitle}_p${pageNum}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      resolve(true);
    }, 'image/png');
  });
}
