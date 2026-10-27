/**
 * e-bookBd - Book Cover Photo Mini Editor & Pixel Resizer
 * Interactive image cropper, pixel resizer, and 3D previewer.
 * High performance, HTML5 Canvas-based, mobile-friendly touch & drag controls.
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Crop,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Maximize2,
  Check,
  X,
  Upload,
  BookOpen,
  Sliders,
  Sparkles,
  Lock,
  Unlock,
  RefreshCw,
  Eye,
} from 'lucide-react';
import { useI18n } from '../../context/I18nContext';

export interface CroppedCoverResult {
  file: File;
  blob: Blob;
  dataUrl: string;
  width: number;
  height: number;
}

interface CoverEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialImageFile?: File | null;
  initialImageUrl?: string | null;
  bookTitle?: string;
  bookAuthor?: string;
  onApply: (result: CroppedCoverResult) => void;
}

type AspectRatioOption = '2:3' | '3:4' | '1:1' | 'free';

interface PixelPreset {
  id: string;
  labelBn: string;
  labelEn: string;
  width: number;
  height: number;
  badge: string;
}

const PIXEL_PRESETS: PixelPreset[] = [
  {
    id: 'hd',
    labelBn: 'আদর্শ এইচডি (৬০০ × ৯০০)',
    labelEn: 'Standard HD (600 × 900)',
    width: 600,
    height: 900,
    badge: 'সেরা মান',
  },
  {
    id: 'ultra',
    labelBn: 'আল্ট্রা এইচডি (৮০০ × ১২০০)',
    labelEn: 'Ultra HD (800 × 1200)',
    width: 800,
    height: 1200,
    badge: 'হাই-রেজ',
  },
  {
    id: 'compact',
    labelBn: 'কমপ্যাক্ট (৪০০ × ৬০০)',
    labelEn: 'Compact (400 × 600)',
    width: 400,
    height: 600,
    badge: 'দ্রুত লোড',
  },
];

export const CoverEditorModal: React.FC<CoverEditorModalProps> = ({
  isOpen,
  onClose,
  initialImageFile,
  initialImageUrl,
  bookTitle,
  bookAuthor,
  onApply,
}) => {
  const { lang } = useI18n();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Image source state
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [imageElement, setImageElement] = useState<HTMLImageElement | null>(null);
  const [naturalDimensions, setNaturalDimensions] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

  // Crop / Transform state
  const [zoom, setZoom] = useState<number>(1);
  const [rotation, setRotation] = useState<number>(0); // 0, 90, 180, 270
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const dragStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const panStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  // Pixel sizing state
  const [aspectRatio, setAspectRatio] = useState<AspectRatioOption>('2:3');
  const [targetWidth, setTargetWidth] = useState<number>(600);
  const [targetHeight, setTargetHeight] = useState<number>(900);
  const [lockRatio, setLockRatio] = useState<boolean>(true);
  const [format, setFormat] = useState<'image/webp' | 'image/jpeg'>('image/webp');
  const [quality, setQuality] = useState<number>(0.88);

  // Active view tab in modal
  const [activeTab, setActiveTab] = useState<'editor' | 'preview'>('editor');
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);

  // Load initial image when opened
  useEffect(() => {
    if (!isOpen) return;

    if (initialImageFile) {
      const url = URL.createObjectURL(initialImageFile);
      loadImage(url);
      return () => URL.revokeObjectURL(url);
    } else if (initialImageUrl) {
      loadImage(initialImageUrl);
    } else {
      setImageSrc(null);
      setImageElement(null);
    }
  }, [isOpen, initialImageFile, initialImageUrl]);

  const loadImage = (src: string) => {
    setImageSrc(src);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      setImageElement(img);
      setNaturalDimensions({ width: img.naturalWidth, height: img.naturalHeight });
      // Reset transforms
      setZoom(1);
      setRotation(0);
      setPan({ x: 0, y: 0 });
    };
    img.onerror = () => {
      console.warn('Could not load image into cover editor');
    };
    img.src = src;
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      alert(lang === 'bn' ? 'অনুগ্রহ করে ছবি ফাইল (JPG, PNG, WebP) নির্বাচন করুন।' : 'Please select an image file (JPG, PNG, WebP).');
      return;
    }

    const url = URL.createObjectURL(file);
    loadImage(url);
  };

  // Adjust aspect ratio and calculate target height if locked
  const handleAspectRatioChange = (ratio: AspectRatioOption) => {
    setAspectRatio(ratio);
    if (ratio === '2:3') {
      setTargetWidth(600);
      setTargetHeight(900);
    } else if (ratio === '3:4') {
      setTargetWidth(600);
      setTargetHeight(800);
    } else if (ratio === '1:1') {
      setTargetWidth(600);
      setTargetHeight(600);
    }
  };

  const handleWidthChange = (val: number) => {
    const w = Math.max(100, Math.min(2400, val || 100));
    setTargetWidth(w);
    if (lockRatio) {
      if (aspectRatio === '2:3') setTargetHeight(Math.round((w * 3) / 2));
      else if (aspectRatio === '3:4') setTargetHeight(Math.round((w * 4) / 3));
      else if (aspectRatio === '1:1') setTargetHeight(w);
    }
  };

  const handleHeightChange = (val: number) => {
    const h = Math.max(100, Math.min(3200, val || 100));
    setTargetHeight(h);
    if (lockRatio) {
      if (aspectRatio === '2:3') setTargetWidth(Math.round((h * 2) / 3));
      else if (aspectRatio === '3:4') setTargetWidth(Math.round((h * 3) / 4));
      else if (aspectRatio === '1:1') setTargetWidth(h);
    }
  };

  const handlePresetSelect = (preset: PixelPreset) => {
    setAspectRatio('2:3');
    setTargetWidth(preset.width);
    setTargetHeight(preset.height);
  };

  // Drag pan handlers
  const handlePointerDown = (e: React.PointerEvent) => {
    if (!imageElement) return;
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    panStartRef.current = { ...pan };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setPan({
      x: panStartRef.current.x + dx,
      y: panStartRef.current.y + dy,
    });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (isDragging) {
      setIsDragging(false);
      try {
        (e.target as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {
        // Safe fallback
      }
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.1 : 0.1;
    setZoom((prev) => Math.min(3.5, Math.max(0.8, Number((prev + delta).toFixed(2)))));
  };

  const rotateClockwise = () => {
    setRotation((prev) => (prev + 90) % 360);
  };

  const resetAdjustments = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setRotation(0);
  };

  // Generate cropped preview or final output on an off-screen HTML5 Canvas
  const renderCroppedCanvas = useCallback((): HTMLCanvasElement | null => {
    if (!imageElement) return null;

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return null;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    // Center canvas
    ctx.translate(canvas.width / 2, canvas.height / 2);

    // Apply rotation
    ctx.rotate((rotation * Math.PI) / 180);

    // Aspect ratio of the frame vs image
    const isRotatedSideways = rotation === 90 || rotation === 270;
    const imgW = isRotatedSideways ? imageElement.naturalHeight : imageElement.naturalWidth;
    const imgH = isRotatedSideways ? imageElement.naturalWidth : imageElement.naturalHeight;

    // Base cover scaling (scale to cover the target frame)
    const scaleX = canvas.width / imgW;
    const scaleY = canvas.height / imgH;
    const baseScale = Math.max(scaleX, scaleY);
    const effectiveScale = baseScale * zoom;

    // Apply pan offset (adjusted for canvas resolution)
    const panFactor = canvas.width / 260; // preview container width approximation
    const adjustedPanX = pan.x * panFactor;
    const adjustedPanY = pan.y * panFactor;

    ctx.translate(adjustedPanX, adjustedPanY);
    ctx.scale(effectiveScale, effectiveScale);

    // Draw image centered
    const rawW = imageElement.naturalWidth;
    const rawH = imageElement.naturalHeight;
    ctx.drawImage(imageElement, -rawW / 2, -rawH / 2, rawW, rawH);

    ctx.restore();
    return canvas;
  }, [imageElement, targetWidth, targetHeight, rotation, zoom, pan]);

  // Update live preview when switching to preview tab
  useEffect(() => {
    if (activeTab === 'preview' && imageElement) {
      const canvas = renderCroppedCanvas();
      if (canvas) {
        setPreviewDataUrl(canvas.toDataURL(format, quality));
      }
    }
  }, [activeTab, renderCroppedCanvas, format, quality, imageElement]);

  const handleApply = async () => {
    if (!imageElement) return;

    setIsProcessing(true);
    try {
      const canvas = renderCroppedCanvas();
      if (!canvas) throw new Error('Canvas render failed');

      const dataUrl = canvas.toDataURL(format, quality);

      canvas.toBlob(
        (blob) => {
          if (!blob) {
            setIsProcessing(false);
            return;
          }
          const ext = format === 'image/webp' ? 'webp' : 'jpg';
          const fileName = `cover_${targetWidth}x${targetHeight}_${Date.now()}.${ext}`;
          const file = new File([blob], fileName, { type: format });

          onApply({
            file,
            blob,
            dataUrl,
            width: targetWidth,
            height: targetHeight,
          });
          setIsProcessing(false);
          onClose();
        },
        format,
        quality
      );
    } catch (err) {
      console.error('Failed to crop and export cover:', err);
      setIsProcessing(false);
      alert(lang === 'bn' ? 'কভার ছবি তৈরি করতে সমস্যা হয়েছে।' : 'Failed to crop cover photo.');
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150"
    >
      <div
        className="w-full max-w-4xl bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] rounded-2xl shadow-2xl flex flex-col max-h-[94vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-[var(--line)] bg-[var(--surface)] shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[var(--brand)]/10 text-[var(--brand)] flex items-center justify-center font-bold">
              <Crop className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-[var(--ink)] leading-snug">
                {lang === 'bn' ? 'বইয়ের কভার ফটো এডিটর ও রিসাইজার' : 'Book Cover Editor & Resizer'}
              </h2>
              <p className="text-xs text-[var(--muted)]">
                {lang === 'bn'
                  ? 'কাঙ্ক্ষিত অংশে ক্রপ করুন, পিক্সেল সাইজ নির্ধারণ করুন এবং লাইভ ৩ডি প্রিভিউ দেখুন'
                  : 'Crop image, resize pixels & inspect real-time 3D bookshelf preview'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Tab switch */}
            {imageElement && (
              <div className="hidden sm:flex items-center p-0.5 bg-[var(--bg)] border border-[var(--line)] rounded-xl text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setActiveTab('editor')}
                  className={`px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 ${
                    activeTab === 'editor'
                      ? 'bg-[var(--surface)] text-[var(--brand)] shadow-xs font-semibold'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Crop className="w-3.5 h-3.5" />
                  {lang === 'bn' ? 'এডিটর' : 'Editor'}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('preview')}
                  className={`px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 ${
                    activeTab === 'preview'
                      ? 'bg-[var(--surface)] text-[var(--brand)] shadow-xs font-semibold'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  {lang === 'bn' ? '৩ডি শেলফ প্রিভিউ' : '3D Shelf Preview'}
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--bg)] transition-colors"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {!imageElement ? (
            /* Empty State: Select photo */
            <div className="py-12 sm:py-16 flex flex-col items-center justify-center text-center px-4 border-2 border-dashed border-[var(--line)] rounded-2xl bg-[var(--bg)]/50">
              <div className="w-16 h-16 rounded-2xl bg-[var(--brand)]/10 text-[var(--brand)] flex items-center justify-center mb-4 shadow-sm">
                <Upload className="w-8 h-8" />
              </div>
              <h3 className="text-lg font-bold text-[var(--ink)] mb-1">
                {lang === 'bn' ? 'বইয়ের কভার ছবি নির্বাচন করুন' : 'Select a Book Cover Image'}
              </h3>
              <p className="text-sm text-[var(--muted)] max-w-md mb-6">
                {lang === 'bn'
                  ? 'আপনার ডিভাইস থেকে যেকোনো ছবি (JPG, PNG, WebP) বেছে নিন। এরপর সহজেই ২:৩ অনুপাতে ক্রপ ও নির্দিষ্ট পিক্সেল রিসাইজ করতে পারবেন।'
                  : 'Choose any image (JPG, PNG, WebP) to crop into a pristine 2:3 book aspect ratio and resize to crisp resolution.'}
              </p>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif"
                onChange={handleFileChange}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-6 py-2.5 bg-[var(--brand)] text-[var(--brand-ink)] font-semibold rounded-xl shadow-sm hover:opacity-95 transition-transform active:scale-95 flex items-center gap-2 cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                {lang === 'bn' ? 'গ্যালারি বা ফাইল থেকে ছবি নিন' : 'Choose Image File'}
              </button>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-2 text-xs text-[var(--muted)]">
                <span className="px-2.5 py-1 bg-[var(--surface)] border border-[var(--line)] rounded-md">
                  {lang === 'bn' ? 'প্রস্তাবিত: ৬০০ × ৯০০ px' : 'Recommended: 600 × 900 px'}
                </span>
                <span className="px-2.5 py-1 bg-[var(--surface)] border border-[var(--line)] rounded-md">
                  {lang === 'bn' ? '২:৩ অনুপাত' : '2:3 Aspect Ratio'}
                </span>
                <span className="px-2.5 py-1 bg-[var(--surface)] border border-[var(--line)] rounded-md">
                  {lang === 'bn' ? 'সর্বোচ্চ ৫ MB' : 'Max 5 MB'}
                </span>
              </div>
            </div>
          ) : activeTab === 'editor' ? (
            /* Interactive Editor Workspace */
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left Column: Interactive Canvas & Viewport */}
              <div className="lg:col-span-7 flex flex-col items-center">
                {/* Crop Viewport with rule-of-thirds grid */}
                <div
                  ref={containerRef}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onWheel={handleWheel}
                  style={{
                    aspectRatio:
                      aspectRatio === '2:3'
                        ? '2 / 3'
                        : aspectRatio === '3:4'
                        ? '3 / 4'
                        : aspectRatio === '1:1'
                        ? '1 / 1'
                        : `${targetWidth} / ${targetHeight}`,
                  }}
                  className="relative w-full max-w-[280px] sm:max-w-[320px] rounded-xl overflow-hidden bg-neutral-900 border-2 border-[var(--brand)] shadow-xl cursor-grab active:cursor-grabbing select-none touch-none flex items-center justify-center group"
                >
                  {/* The Image inside */}
                  <img
                    src={imageSrc || ''}
                    alt="Cover preview"
                    draggable={false}
                    style={{
                      transform: `translate(${pan.x}px, ${pan.y}px) rotate(${rotation}deg) scale(${zoom})`,
                      transition: isDragging ? 'none' : 'transform 0.1s ease-out',
                    }}
                    className="max-w-none pointer-events-none select-none max-h-none object-cover"
                  />

                  {/* Rule-of-Thirds Grid Overlay */}
                  <div className="absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3 border border-white/25">
                    <div className="border-r border-b border-white/20" />
                    <div className="border-r border-b border-white/20" />
                    <div className="border-b border-white/20" />
                    <div className="border-r border-b border-white/20" />
                    <div className="border-r border-b border-white/20" />
                    <div className="border-b border-white/20" />
                    <div className="border-r border-white/20" />
                    <div className="border-r border-white/20" />
                    <div />
                  </div>

                  {/* Corner Guides */}
                  <div className="absolute top-2 left-2 w-4 h-4 border-t-2 border-l-2 border-white pointer-events-none shadow-xs" />
                  <div className="absolute top-2 right-2 w-4 h-4 border-t-2 border-r-2 border-white pointer-events-none shadow-xs" />
                  <div className="absolute bottom-2 left-2 w-4 h-4 border-b-2 border-l-2 border-white pointer-events-none shadow-xs" />
                  <div className="absolute bottom-2 right-2 w-4 h-4 border-b-2 border-r-2 border-white pointer-events-none shadow-xs" />

                  {/* Hint overlay on hover */}
                  <div className="absolute bottom-2 inset-x-2 text-center pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity bg-black/60 backdrop-blur-xs py-1 px-2 rounded-lg text-[10px] text-white/90">
                    {lang === 'bn' ? 'ড্র্যাগ করে পজিশন করুন • হুইল বা স্লাইডারে জুম করুন' : 'Drag to reposition • Scroll or slide to zoom'}
                  </div>
                </div>

                {/* Canvas Fast Controls (Zoom slider, Rotate, Reset) */}
                <div className="w-full max-w-[340px] mt-4 flex flex-col gap-2.5">
                  <div className="flex items-center gap-3 bg-[var(--bg)] p-2 rounded-xl border border-[var(--line)]">
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.max(0.8, Number((z - 0.15).toFixed(2))))}
                      className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
                      title="Zoom Out"
                    >
                      <ZoomOut className="w-4 h-4" />
                    </button>
                    <input
                      type="range"
                      min="0.8"
                      max="3.0"
                      step="0.05"
                      value={zoom}
                      onChange={(e) => setZoom(parseFloat(e.target.value))}
                      className="flex-1 accent-[var(--brand)] cursor-pointer h-1.5 bg-[var(--line)] rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.min(3.0, Number((z + 0.15).toFixed(2))))}
                      className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
                      title="Zoom In"
                    >
                      <ZoomIn className="w-4 h-4" />
                    </button>
                    <span className="text-xs font-mono font-medium text-[var(--muted)] w-10 text-right">
                      {Math.round(zoom * 100)}%
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={rotateClockwise}
                      className="flex-1 py-1.5 px-3 bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--brand)] text-[var(--ink)] text-xs font-medium rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <RotateCw className="w-3.5 h-3.5 text-[var(--brand)]" />
                      {lang === 'bn' ? '৯০° ঘোরান' : 'Rotate 90°'}
                    </button>

                    <button
                      type="button"
                      onClick={resetAdjustments}
                      className="py-1.5 px-3 bg-[var(--surface)] border border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)] text-xs font-medium rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      {lang === 'bn' ? 'রিসেট' : 'Reset'}
                    </button>

                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="py-1.5 px-3 bg-[var(--surface)] border border-[var(--line)] text-[var(--brand)] text-xs font-medium rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer hover:bg-[var(--brand)]/5"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {lang === 'bn' ? 'অন্য ছবি' : 'Change'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Right Column: Pixel Resizer, Aspect Ratio, & Quality */}
              <div className="lg:col-span-5 flex flex-col gap-5 bg-[var(--bg)]/50 p-4 sm:p-5 rounded-2xl border border-[var(--line)]">
                {/* 1. Aspect Ratio */}
                <div>
                  <label className="block text-xs font-bold text-[var(--ink)] uppercase tracking-wider mb-2 flex items-center gap-1.5">
                    <Crop className="w-3.5 h-3.5 text-[var(--brand)]" />
                    {lang === 'bn' ? 'কভার অনুপাত (Aspect Ratio)' : 'Cover Aspect Ratio'}
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(['2:3', '3:4', '1:1', 'free'] as AspectRatioOption[]).map((ratio) => (
                      <button
                        key={ratio}
                        type="button"
                        onClick={() => handleAspectRatioChange(ratio)}
                        className={`py-2 px-1 text-center rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                          aspectRatio === ratio
                            ? 'bg-[var(--brand)] text-[var(--brand-ink)] border-[var(--brand)] shadow-xs'
                            : 'bg-[var(--surface)] text-[var(--muted)] border-[var(--line)] hover:border-[var(--brand)]/50 hover:text-[var(--ink)]'
                        }`}
                      >
                        {ratio === '2:3'
                          ? '২:৩ (বই)'
                          : ratio === '3:4'
                          ? '৩:৪'
                          : ratio === '1:1'
                          ? '১:১'
                          : 'মুক্ত'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 2. Pixel Presets */}
                <div>
                  <label className="block text-xs font-bold text-[var(--ink)] uppercase tracking-wider mb-2 flex items-center gap-1.5">
                    <Maximize2 className="w-3.5 h-3.5 text-[var(--brand)]" />
                    {lang === 'bn' ? 'পিক্সেল সাইজ প্রিসেট' : 'Target Pixel Resolution'}
                  </label>
                  <div className="flex flex-col gap-1.5">
                    {PIXEL_PRESETS.map((preset) => {
                      const isSelected =
                        targetWidth === preset.width && targetHeight === preset.height;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handlePresetSelect(preset)}
                          className={`p-2.5 rounded-xl text-left border flex items-center justify-between transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-[var(--surface)] border-[var(--brand)] ring-2 ring-[var(--brand)]/15 shadow-xs'
                              : 'bg-[var(--surface)] border-[var(--line)] hover:border-[var(--line)]/80 text-[var(--muted)]'
                          }`}
                        >
                          <div>
                            <p className="text-xs font-bold text-[var(--ink)]">
                              {lang === 'bn' ? preset.labelBn : preset.labelEn}
                            </p>
                            <p className="text-[11px] font-mono text-[var(--muted)]">
                              {preset.width} × {preset.height} px
                            </p>
                          </div>
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded-md font-semibold ${
                              isSelected
                                ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                                : 'bg-[var(--bg)] text-[var(--muted)]'
                            }`}
                          >
                            {preset.badge}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Custom Pixel Dimensions */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-xs font-bold text-[var(--ink)] uppercase tracking-wider flex items-center gap-1.5">
                      <Sliders className="w-3.5 h-3.5 text-[var(--brand)]" />
                      {lang === 'bn' ? 'কাস্টম পিক্সেল সাইজ' : 'Custom Pixel Size'}
                    </label>
                    <button
                      type="button"
                      onClick={() => setLockRatio(!lockRatio)}
                      className={`text-xs flex items-center gap-1 px-2 py-0.5 rounded-md transition-colors cursor-pointer ${
                        lockRatio
                          ? 'bg-[var(--brand)]/10 text-[var(--brand)] font-semibold'
                          : 'bg-[var(--line)]/50 text-[var(--muted)]'
                      }`}
                    >
                      {lockRatio ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                      {lang === 'bn' ? 'অনুপাত লক' : 'Lock Ratio'}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-[11px] text-[var(--muted)] mb-1 block">
                        {lang === 'bn' ? 'প্রস্থ (Width px)' : 'Width (px)'}
                      </span>
                      <input
                        type="number"
                        min="100"
                        max="2400"
                        step="10"
                        value={targetWidth}
                        onChange={(e) => handleWidthChange(parseInt(e.target.value))}
                        className="w-full px-3 py-1.5 bg-[var(--surface)] border border-[var(--line)] rounded-xl text-xs font-mono font-bold text-[var(--ink)] focus:outline-hidden focus:ring-2 focus:ring-[var(--brand)]/20 focus:border-[var(--brand)]"
                      />
                    </div>
                    <div>
                      <span className="text-[11px] text-[var(--muted)] mb-1 block">
                        {lang === 'bn' ? 'উচ্চতা (Height px)' : 'Height (px)'}
                      </span>
                      <input
                        type="number"
                        min="100"
                        max="3200"
                        step="10"
                        value={targetHeight}
                        onChange={(e) => handleHeightChange(parseInt(e.target.value))}
                        className="w-full px-3 py-1.5 bg-[var(--surface)] border border-[var(--line)] rounded-xl text-xs font-mono font-bold text-[var(--ink)] focus:outline-hidden focus:ring-2 focus:ring-[var(--brand)]/20 focus:border-[var(--brand)]"
                      />
                    </div>
                  </div>
                </div>

                {/* 4. Format & Optimization */}
                <div className="pt-2 border-t border-[var(--line)] flex items-center justify-between text-xs">
                  <div>
                    <span className="text-[var(--muted)] block text-[11px]">
                      {lang === 'bn' ? 'আউটপুট ফরম্যাট' : 'Output Format'}
                    </span>
                    <div className="flex items-center gap-2 mt-1">
                      <button
                        type="button"
                        onClick={() => setFormat('image/webp')}
                        className={`px-2 py-0.5 rounded font-mono text-[11px] font-bold cursor-pointer transition-colors ${
                          format === 'image/webp'
                            ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                            : 'bg-[var(--surface)] border border-[var(--line)] text-[var(--muted)]'
                        }`}
                      >
                        WebP (সেরা)
                      </button>
                      <button
                        type="button"
                        onClick={() => setFormat('image/jpeg')}
                        className={`px-2 py-0.5 rounded font-mono text-[11px] font-bold cursor-pointer transition-colors ${
                          format === 'image/jpeg'
                            ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                            : 'bg-[var(--surface)] border border-[var(--line)] text-[var(--muted)]'
                        }`}
                      >
                        JPEG
                      </button>
                    </div>
                  </div>

                  <div className="text-right">
                    <span className="text-[var(--muted)] block text-[11px]">
                      {lang === 'bn' ? 'আনুমানিক সাইজ' : 'Estimated Size'}
                    </span>
                    <span className="font-mono text-xs font-semibold text-[var(--ink)] mt-1 block">
                      ~{Math.round((targetWidth * targetHeight * 0.16) / 1024)} KB
                    </span>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* 3D Realistic Shelf Preview Mode */
            <div className="py-8 flex flex-col items-center justify-center">
              <div className="mb-4 text-center">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[var(--brand)]/10 text-[var(--brand)]">
                  <Sparkles className="w-3.5 h-3.5" />
                  {lang === 'bn' ? '৩ডি লাইব্রেরি তাক ও স্পাইন প্রিভিউ' : '3D Bookshelf & Spine Perspective'}
                </span>
                <p className="text-xs text-[var(--muted)] mt-1">
                  {lang === 'bn'
                    ? 'পাঠকরা হোমপেজ ও বুক ডিটেইলে ঠিক যেমনটা দেখবে'
                    : 'Exactly how readers will see this book on the digital shelf'}
                </p>
              </div>

              {/* Realistic 3D Book Graphic */}
              <div className="relative perspective-[1200px] my-6">
                <div
                  className="relative w-[200px] sm:w-[240px] aspect-[2/3] rounded-r-lg shadow-2xl transition-transform duration-300 hover:rotate-y-[-10deg] transform-style-preserve-3d"
                  style={{
                    boxShadow:
                      '-8px 12px 28px -6px rgba(0,0,0,0.45), 0 0 0 1px rgba(0,0,0,0.1)',
                  }}
                >
                  {/* Spine effect on left edge */}
                  <div className="absolute top-0 bottom-0 left-0 w-3 bg-gradient-to-r from-black/50 via-white/20 to-transparent z-10 pointer-events-none rounded-l-xs" />

                  {/* Surface Book Cover */}
                  {previewDataUrl ? (
                    <img
                      src={previewDataUrl}
                      alt="3D Cover Preview"
                      className="w-full h-full object-cover rounded-r-lg"
                    />
                  ) : (
                    <div className="w-full h-full bg-neutral-800 flex items-center justify-center text-white/50 text-xs">
                      Loading...
                    </div>
                  )}

                  {/* Subtle Book Page Edge Rim on right */}
                  <div className="absolute top-1 bottom-1 right-[-4px] w-[5px] bg-gradient-to-r from-amber-50 to-neutral-200 border-r border-neutral-300 rounded-r-xs -z-10 shadow-xs" />
                </div>
              </div>

              {/* Meta information summary */}
              <div className="mt-4 text-center max-w-sm">
                <h4 className="font-bold text-[var(--ink)] text-sm sm:text-base line-clamp-1">
                  {bookTitle || (lang === 'bn' ? 'বইয়ের শিরোনাম' : 'Book Title')}
                </h4>
                <p className="text-xs text-[var(--muted)]">
                  {bookAuthor || (lang === 'bn' ? 'লেখকের নাম' : 'Author Name')}
                </p>
                <div className="mt-2 inline-flex items-center gap-2 font-mono text-[11px] text-[var(--brand)] bg-[var(--brand)]/10 px-2.5 py-1 rounded-md font-semibold">
                  <span>{targetWidth} × {targetHeight} px</span>
                  <span>•</span>
                  <span>{format === 'image/webp' ? 'WebP' : 'JPEG'}</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-[var(--line)] bg-[var(--surface)] flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs sm:text-sm font-semibold text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--bg)] rounded-xl transition-colors cursor-pointer"
          >
            {lang === 'bn' ? 'বাতিল' : 'Cancel'}
          </button>

          <div className="flex items-center gap-2">
            {imageElement && (
              <button
                type="button"
                onClick={() => setActiveTab(activeTab === 'editor' ? 'preview' : 'editor')}
                className="sm:hidden px-3 py-2 text-xs font-semibold bg-[var(--bg)] text-[var(--ink)] border border-[var(--line)] rounded-xl flex items-center gap-1.5 cursor-pointer"
              >
                {activeTab === 'editor' ? (
                  <>
                    <Eye className="w-3.5 h-3.5" />
                    {lang === 'bn' ? '৩ডি প্রিভিউ' : '3D Preview'}
                  </>
                ) : (
                  <>
                    <Crop className="w-3.5 h-3.5" />
                    {lang === 'bn' ? 'এডিট' : 'Edit'}
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              disabled={!imageElement || isProcessing}
              onClick={handleApply}
              className="px-5 py-2 text-xs sm:text-sm font-bold bg-[var(--brand)] text-[var(--brand-ink)] rounded-xl shadow-sm hover:opacity-95 transition-transform active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 cursor-pointer"
            >
              {isProcessing ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  {lang === 'bn' ? 'প্রক্রিয়াকরণ হচ্ছে...' : 'Processing...'}
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  {lang === 'bn' ? 'ক্রপ ও প্রয়োগ করুন' : 'Apply Cropped Cover'}
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
