/**
 * OpenShelf - Universal Lightweight Image Editor
 * High performance HTML5 Canvas editor with zero heavy dependencies.
 * Serves book covers, profile avatars, and site-wide images.
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Crop,
  ZoomIn,
  ZoomOut,
  RotateCw,
  RefreshCw,
  Check,
  X,
  Eye,
  Upload,
} from 'lucide-react';
import { useI18n } from '../../context/I18nContext';
import {
  decodeImage,
  drawCrop,
  canvasToResult,
  clamp,
  fitFree,
  type ImageEditorResult,
} from '../../utils/image';

export type { ImageEditorResult };

export interface ImageEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApply: (result: ImageEditorResult) => void;
  initialImageFile?: File | null;
  initialImageUrl?: string | null;
  mode?: 'cover' | 'avatar' | 'banner' | 'general';
}

const RATIOS = {
  '2:3': 2 / 3,
  '3:4': 3 / 4,
  '1:1': 1,
  '16:9': 16 / 9,
  '3:1': 3 / 1,
  '2:1': 2 / 1,
  free: 0,
} as const;
type RatioKey = keyof typeof RATIOS;

const OUT = {
  cover:   { w: 400, h: 600, q: 0.85, name: 'cover' },
  avatar:  { w: 384, h: 384, q: 0.85, name: 'avatar' },
  banner:  { w: 1200, h: 400, q: 0.88, name: 'banner' },
  general: { w: 800, h: 800, q: 0.88, name: 'image' },
};

const getDefaultRatio = (m: 'cover' | 'avatar' | 'banner' | 'general'): RatioKey => {
  if (m === 'avatar') return '1:1';
  if (m === 'banner') return '3:1';
  return '2:3';
};

export const ImageEditorModal: React.FC<ImageEditorModalProps> = ({
  isOpen,
  onClose,
  onApply,
  initialImageFile,
  initialImageUrl,
  mode = 'cover',
}) => {
  const { t, lang } = useI18n();

  const [ratio, setRatio] = useState<RatioKey>(getDefaultRatio(mode));
  const [zoom, setZoom] = useState<number>(1);
  const [panX, setPanX] = useState<number>(0);
  const [panY, setPanY] = useState<number>(0);
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const [showCompare, setShowCompare] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [img, setImg] = useState<ImageBitmap | null>(null);
  const [origUrl, setOrigUrl] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const filePickerRef = useRef<HTMLInputElement | null>(null);
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const lastDist = useRef(0);
  const activeObjectUrlRef = useRef<string | null>(null);

  // Enforce default standard ratio
  useEffect(() => {
    setRatio(getDefaultRatio(mode));
    setErrorMsg(null);
  }, [mode, isOpen]);

  // Handle direct file upload from within the modal
  const handleModalFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > 15 * 1024 * 1024) {
      setErrorMsg(lang === 'bn' ? 'ছবির সাইজ সর্বোচ্চ ১৫ MB হতে পারবে।' : 'Image must be under 15 MB.');
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif'].includes(file.type)) {
      setErrorMsg(lang === 'bn' ? 'শুধুমাত্র JPG, PNG, WebP বা AVIF ছবি গ্রহণযোগ্য।' : 'Only JPG, PNG, WebP or AVIF images are allowed.');
      return;
    }
    loadEditorFile(file);
  };

  const loadEditorFile = useCallback((file: Blob) => {
    setErrorMsg(null);
    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
    }

    const newUrl = URL.createObjectURL(file);
    activeObjectUrlRef.current = newUrl;
    setOrigUrl(newUrl);

    decodeImage(file)
      .then((decoded) => {
        setImg((prev) => {
          prev?.close();
          return decoded;
        });
        setZoom(1);
        setPanX(0);
        setPanY(0);
        setRotation(0);
        setRatio(getDefaultRatio(mode));
      })
      .catch((err) => {
        console.warn('Image decode error from pick:', err);
        setErrorMsg(lang === 'bn' ? 'ছবিটি পড়া যায়নি।' : 'Could not decode image.');
      });
  }, [lang, mode]);

  useEffect(() => {
    if (!isOpen) return;
    const onModalPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            loadEditorFile(blob);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onModalPaste);
    return () => window.removeEventListener('paste', onModalPaste);
  }, [isOpen, loadEditorFile]);

  // Load and decode image from props
  useEffect(() => {
    if (!isOpen) return;

    let alive = true;
    let bmp: ImageBitmap | null = null;
    let createdUrl: string | null = null;

    const loadBlob = async (blob: Blob) => {
      try {
        const decoded = await decodeImage(blob);
        if (alive) {
          bmp = decoded;
          setImg(decoded);
          setZoom(1);
          setPanX(0);
          setPanY(0);
          setRotation(0);
          // Definitely enforce standard ratio
          if (mode === 'cover') setRatio('2:3');
          else if (mode === 'avatar') setRatio('1:1');
        } else {
          decoded.close();
        }
      } catch (err) {
        console.warn('Image decode error:', err);
      }
    };

    if (initialImageFile) {
      createdUrl = URL.createObjectURL(initialImageFile);
      activeObjectUrlRef.current = createdUrl;
      setOrigUrl(createdUrl);
      loadBlob(initialImageFile);
    } else if (initialImageUrl) {
      setOrigUrl(initialImageUrl);
      fetch(initialImageUrl)
        .then((res) => res.blob())
        .then((blob) => {
          if (alive) loadBlob(blob);
        })
        .catch((err) => console.warn('Fetch initialImageUrl error:', err));
    }

    return () => {
      alive = false;
      bmp?.close();
      if (createdUrl) URL.revokeObjectURL(createdUrl);
      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
        activeObjectUrlRef.current = null;
      }
      setImg(null);
      setOrigUrl(null);
      pts.current.clear();
      lastDist.current = 0;
    };
  }, [isOpen, initialImageFile, initialImageUrl, mode]);

  // Render preview canvas
  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !img || showCompare) return;

    // Set canvas internal resolution matching container size for crisp rendering
    const container = containerRef.current;
    if (container) {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(rect.width * dpr);
      const h = Math.round(rect.height * dpr);
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
    }

    const id = requestAnimationFrame(() => {
      const ctx = c.getContext('2d');
      if (ctx) {
        drawCrop(ctx, img, c.width, c.height, { zoom, panX, panY, rotation });
      }
    });

    return () => cancelAnimationFrame(id);
  }, [img, zoom, panX, panY, rotation, ratio, showCompare]);

  // Pointer & Gesture Handlers
  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const prev = pts.current.get(e.pointerId);
    if (!prev) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pts.current.size === 1) {
      const r = e.currentTarget.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setPanX((p) => p + (e.clientX - prev.x) / r.width);
        setPanY((p) => p + (e.clientY - prev.y) / r.height);
      }
    } else if (pts.current.size === 2) {
      const [a, b] = [...pts.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (lastDist.current > 0) {
        setZoom((z) => clamp((z * d) / lastDist.current, 1, 3));
      }
      lastDist.current = d;
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pts.current.delete(e.pointerId);
    if (pts.current.size < 2) {
      lastDist.current = 0;
    }
  };

  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    setZoom((z) => clamp(z - e.deltaY * 0.002, 1, 3));
  };

  const rotateClockwise = () => {
    setRotation((prev) => ((prev + 90) % 360) as 0 | 90 | 180 | 270);
  };

  const resetAdjustments = () => {
    setZoom(1);
    setPanX(0);
    setPanY(0);
    setRotation(0);
  };

  const handleApply = async () => {
    if (!img) return;
    setBusy(true);
    try {
      const cfg = OUT[mode];
      const [w, h] =
        ratio === 'free'
          ? fitFree(img, 1200)
          : [cfg.w, Math.round(cfg.w / RATIOS[ratio])];

      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context failed');

      drawCrop(ctx, img, w, h, { zoom, panX, panY, rotation });
      const result = await canvasToResult(c, cfg.name, cfg.q);
      onApply(result);
      onClose();
    } catch (e) {
      console.error(e);
      setErrorMsg(lang === 'bn' ? 'ছবি প্রক্রিয়া করতে সমস্যা হয়েছে।' : 'Failed to process image.');
    } finally {
      setBusy(false);
    }
  };

  if (!isOpen) return null;

  // Viewport aspect ratio style
  const getContainerAspectRatio = () => {
    if (ratio === '2:3') return '2 / 3';
    if (ratio === '3:4') return '3 / 4';
    if (ratio === '1:1') return '1 / 1';
    if (ratio === '16:9') return '16 / 9';
    if (ratio === '3:1') return '3 / 1';
    if (ratio === '2:1') return '2 / 1';
    if (img) return `${img.width} / ${img.height}`;
    return '1 / 1';
  };

  const isWideRatio = ratio === '3:1' || ratio === '16:9' || ratio === '2:1' || mode === 'banner';

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-xs animate-backdrop-in"
    >
      <div
        className="w-full max-w-2xl bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] rounded-xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header - Clean & Minimal */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-[var(--line)] bg-[var(--surface)] shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[var(--brand)]/10 text-[var(--brand)] flex items-center justify-center font-bold">
              <Crop className="w-4 h-4" />
            </div>
            <h2 className="text-base font-display font-bold text-[var(--ink)]">
              {lang === 'bn'
                ? mode === 'avatar'
                  ? 'প্রোফাইল ছবি'
                  : mode === 'banner'
                  ? 'প্রোফাইল ব্যানার / কভার'
                  : 'ছবি ক্রপ ও এডিট'
                : mode === 'avatar'
                ? 'Profile Photo'
                : mode === 'banner'
                ? 'Profile Banner / Cover'
                : 'Image Editor'}
            </h2>
          </div>

          <input
            ref={filePickerRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={handleModalFilePick}
          />

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => filePickerRef.current?.click()}
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)] border border-[var(--line)] transition-colors cursor-pointer"
              title={lang === 'bn' ? 'ছবি আপলোড বা পরিবর্তন করুন' : 'Upload or change photo'}
            >
              <Upload className="w-3.5 h-3.5 text-[var(--brand)]" />
              <span>{img ? (lang === 'bn' ? 'পরিবর্তন' : 'Change') : (lang === 'bn' ? 'আপলোড' : 'Upload')}</span>
            </button>

            {img && origUrl && (
              <button
                type="button"
                onClick={() => setShowCompare((v) => !v)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  showCompare
                    ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                    : 'bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)] border border-[var(--line)]'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>{showCompare ? (lang === 'bn' ? 'ক্রপ দেখুন' : 'View Crop') : (lang === 'bn' ? 'মূল ছবি' : 'Original')}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] min-w-[44px] rounded-lg flex items-center justify-center text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
              aria-label={t.states.close}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Workspace Canvas */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 flex flex-col items-center justify-center gap-4">
          {errorMsg && (
            <div role="alert" className="w-full max-w-md px-4 py-2.5 rounded-lg border border-[var(--danger)]/25 bg-[var(--danger-bg)] text-[var(--danger)] text-xs font-medium text-center">
              {errorMsg}
            </div>
          )}
          <div
            ref={containerRef}
            style={{ aspectRatio: getContainerAspectRatio() }}
            className={`relative w-full ${isWideRatio ? 'max-w-[480px] sm:max-w-[560px] max-h-[46vh]' : 'max-w-[280px] sm:max-w-[340px] max-h-[50vh]'} rounded-lg overflow-hidden bg-neutral-950 border-2 border-[var(--brand)] shadow-lg select-none flex items-center justify-center`}
          >
            {!img && !busy ? (
              <div
                onClick={() => filePickerRef.current?.click()}
                className="w-full h-full flex flex-col items-center justify-center p-6 text-center cursor-pointer hover:bg-neutral-900/80 transition-colors group select-none"
              >
                <div className="w-12 h-12 rounded-xl bg-[var(--brand)]/15 text-[var(--brand)] flex items-center justify-center mb-3">
                  <Upload className="w-6 h-6" />
                </div>
                <p className="text-sm font-semibold text-white">
                  {lang === 'bn'
                    ? mode === 'avatar'
                      ? 'প্রোফাইল ছবি নির্বাচন করুন'
                      : mode === 'banner'
                      ? 'ব্যানার ছবি নির্বাচন করুন'
                      : 'কভার ফটো নির্বাচন করুন'
                    : mode === 'avatar'
                    ? 'Select Profile Photo'
                    : mode === 'banner'
                    ? 'Select Banner Image'
                    : 'Select Cover Photo'}
                </p>
                <p className="text-xs text-neutral-400 mt-1">
                  {lang === 'bn' ? 'ক্লিক করে ছবি আপলোড করুন (সর্বোচ্চ ১৫ MB)' : 'Click to upload image (Max 15 MB)'}
                </p>
              </div>
            ) : showCompare && origUrl ? (
              <img
                src={origUrl}
                alt="Original source"
                className="w-full h-full object-contain"
              />
            ) : (
              <canvas
                ref={canvasRef}
                style={{ touchAction: 'none' }}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                onWheel={onWheel}
                className="w-full h-full cursor-grab active:cursor-grabbing"
              />
            )}

            {/* Avatar Circular Guide Mask */}
            {mode === 'avatar' && !showCompare && (
              <div
                className="absolute inset-[6%] rounded-full pointer-events-none"
                style={{
                  boxShadow: '0 0 0 9999px rgba(0,0,0,0.5)',
                  outline: '2px solid rgba(255,255,255,0.85)',
                }}
              />
            )}
          </div>

          {/* Controls Bar */}
          <div className="w-full max-w-md flex flex-col gap-3">
            {/* Zoom Slider */}
            <div className="flex items-center gap-3 bg-[var(--surface-subtle)] px-3.5 py-1.5 rounded-lg border border-[var(--line)]">
              <button
                type="button"
                onClick={() => setZoom((z) => clamp(z - 0.15, 1, 3))}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
                title="Zoom Out"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <input
                type="range"
                min="1"
                max="3"
                step="0.05"
                value={zoom}
                onChange={(e) => setZoom(parseFloat(e.target.value))}
                className="flex-1 accent-[var(--brand)] cursor-pointer h-1.5 bg-[var(--line)] rounded-lg"
              />
              <button
                type="button"
                onClick={() => setZoom((z) => clamp(z + 0.15, 1, 3))}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
                title="Zoom In"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
            </div>

            {/* Fast Tool Actions: Rotate, Reset, & Ratios */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              {/* Aspect Ratio Buttons */}
              {mode === 'banner' ? (
                <div className="inline-flex items-center gap-1 p-1 bg-[var(--surface-subtle)] rounded-lg border border-[var(--line)]">
                  {(['3:1', '16:9', '2:1', 'free'] as RatioKey[]).map((rKey) => (
                    <button
                      key={rKey}
                      type="button"
                      onClick={() => setRatio(rKey)}
                      className={`min-h-[36px] px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                        ratio === rKey
                          ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                          : 'text-[var(--muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {rKey === '3:1'
                        ? (lang === 'bn' ? '৩:১' : '3:1')
                        : rKey === '16:9'
                        ? '16:9'
                        : rKey === '2:1'
                        ? '2:1'
                        : (lang === 'bn' ? 'মুক্ত' : 'Free')}
                    </button>
                  ))}
                </div>
              ) : mode !== 'avatar' ? (
                <div className="inline-flex items-center gap-1 p-1 bg-[var(--surface-subtle)] rounded-lg border border-[var(--line)]">
                  {(['2:3', '3:4', '1:1', 'free'] as RatioKey[]).map((rKey) => (
                    <button
                      key={rKey}
                      type="button"
                      onClick={() => setRatio(rKey)}
                      className={`min-h-[36px] px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                        ratio === rKey
                          ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                          : 'text-[var(--muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {rKey === '2:3'
                        ? (lang === 'bn' ? '২:৩' : '2:3')
                        : rKey === '3:4'
                        ? '3:4'
                        : rKey === '1:1'
                        ? '1:1'
                        : (lang === 'bn' ? 'মুক্ত' : 'Free')}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="inline-flex items-center gap-1 p-1 bg-[var(--surface-subtle)] rounded-lg border border-[var(--line)]">
                  <span className="min-h-[36px] px-3.5 py-1 text-xs font-semibold rounded-md bg-[var(--brand)] text-[var(--brand-ink)] flex items-center">
                    1:1
                  </span>
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={rotateClockwise}
                  className="min-h-[40px] px-3.5 py-1.5 bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--brand)] text-[var(--ink)] text-xs font-medium rounded-lg flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <RotateCw className="w-3.5 h-3.5 text-[var(--brand)]" />
                  <span>90°</span>
                </button>

                <button
                  type="button"
                  onClick={resetAdjustments}
                  className="min-h-[40px] px-3.5 py-1.5 bg-[var(--surface)] border border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)] text-xs font-medium rounded-lg flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'রিসেট' : 'Reset'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-[var(--line)] bg-[var(--surface)] flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2 text-xs sm:text-sm font-semibold text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] rounded-lg transition-colors cursor-pointer"
          >
            {lang === 'bn' ? 'বাতিল' : 'Cancel'}
          </button>

          <button
            type="button"
            disabled={!img || busy}
            onClick={handleApply}
            aria-busy={busy}
            className="min-h-[44px] px-6 py-2 text-xs sm:text-sm font-bold bg-[var(--brand)] text-[var(--brand-ink)] rounded-lg hover:opacity-95 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 cursor-pointer"
          >
            {busy ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Check className="w-4 h-4" />
            )}
            <span>{lang === 'bn' ? 'প্রয়োগ করুন' : 'Apply'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
