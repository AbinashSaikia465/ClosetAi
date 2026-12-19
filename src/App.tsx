import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Lightbulb,
  Loader2,
  Palette,
  RefreshCw,
  Shirt,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import {
  analyzeClothingImage,
  compressImage,
  suggestOutfit,
  type ClothingCategory,
  type ClothingItem,
  type OutfitSuggestion,
} from './gemini';

type ActiveTab = 'wardrobe' | 'stylist';
type FilterCategory = 'All' | ClothingCategory;
type ToastVariant = 'success' | 'error' | 'info';

interface ToastMessage {
  id: string;
  variant: ToastVariant;
  message: string;
}

const STORAGE_KEY = 'closetai_items';

const BASE_FILTER_CATEGORIES: readonly FilterCategory[] = [
  'All',
  'Shirt',
  'T-Shirt',
  'Pant',
  'Shoes',
  'Jacket',
  'Ethnic',
];

const OCCASIONS: readonly string[] = [
  'Wedding',
  'Office Meeting',
  'Casual Outing',
  'Date Night',
  'Festival / Party',
];

const TOAST_DURATION_MS = 4500;

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `item_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function isQuotaExceededError(err: unknown): boolean {
  if (err instanceof DOMException) {
    return (
      err.name === 'QuotaExceededError' ||
      err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      err.code === 22 ||
      err.code === 1014
    );
  }
  if (typeof err === 'object' && err !== null) {
    const maybe = err as { name?: string; code?: number };
    return (
      maybe.name === 'QuotaExceededError' ||
      maybe.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      maybe.code === 22 ||
      maybe.code === 1014
    );
  }
  return false;
}

function loadWardrobeFromStorage(): ClothingItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ClothingItem =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as ClothingItem).id === 'string' &&
        typeof (item as ClothingItem).name === 'string' &&
        typeof (item as ClothingItem).image === 'string' &&
        typeof (item as ClothingItem).category === 'string'
    );
  } catch {
    return [];
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('wardrobe');
  const [items, setItems] = useState<ClothingItem[]>(() => loadWardrobeFromStorage());
  const [activeFilter, setActiveFilter] = useState<FilterCategory>('All');

  // Upload & analysis state
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzingPreview, setAnalyzingPreview] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  // Stylist state
  const [selectedOccasion, setSelectedOccasion] = useState<string>(OCCASIONS[2]);
  const [userNote, setUserNote] = useState('');
  const [isStyling, setIsStyling] = useState(false);
  const [suggestion, setSuggestion] = useState<OutfitSuggestion | null>(null);

  // Toast state
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastTimersRef = useRef<Map<string, number>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, variant: ToastVariant = 'info') => {
      const id = createId();
      setToasts((prev) => [...prev.slice(-3), { id, variant, message }]);
      const timer = window.setTimeout(() => {
        toastTimersRef.current.delete(id);
        setToasts((prev) => prev.filter((toast) => toast.id !== id));
      }, TOAST_DURATION_MS);
      toastTimersRef.current.set(id, timer);
    },
    []
  );

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      timers.forEach((timerId) => window.clearTimeout(timerId));
      timers.clear();
    };
  }, []);

  const persistWardrobe = useCallback(
    (nextItems: ClothingItem[]): boolean => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(nextItems));
        return true;
      } catch (err) {
        if (isQuotaExceededError(err)) {
          showToast(
            'Storage is full! Delete a few old items to make space for new uploads.',
            'error'
          );
        } else {
          showToast('Could not save your wardrobe to browser storage.', 'error');
        }
        return false;
      }
    },
    [showToast]
  );

  const filterCategories = useMemo<FilterCategory[]>(() => {
    const hasAccessories = items.some((item) => item.category === 'Accessory');
    return hasAccessories
      ? [...BASE_FILTER_CATEGORIES, 'Accessory']
      : [...BASE_FILTER_CATEGORIES];
  }, [items]);

  const filteredItems = useMemo(() => {
    if (activeFilter === 'All') return items;
    return items.filter((item) => item.category === activeFilter);
  }, [items, activeFilter]);

  const matchedOutfitItems = useMemo(() => {
    if (!suggestion) return [];
    const byId = new Map(items.map((item) => [item.id, item]));
    return suggestion.selectedIds
      .map((id) => byId.get(id))
      .filter((item): item is ClothingItem => Boolean(item));
  }, [suggestion, items]);

  const handleImageFile = useCallback(
    async (file: File | undefined) => {
      if (!file || isAnalyzing) return;

      if (!file.type.startsWith('image/')) {
        showToast('Please upload an image file (JPG, PNG, or WebP).', 'error');
        return;
      }

      setIsAnalyzing(true);
      setAnalyzingPreview(null);

      try {
        const { base64, dataUrl } = await compressImage(file);
        setAnalyzingPreview(dataUrl);

        const metadata = await analyzeClothingImage(base64);
        const newItem: ClothingItem = {
          id: createId(),
          ...metadata,
          image: dataUrl,
        };

        const nextItems = [newItem, ...items];
        if (persistWardrobe(nextItems)) {
          setItems(nextItems);
          setActiveFilter('All');
          showToast(`Added "${newItem.name}" to your wardrobe.`, 'success');
        }
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Something went wrong while analyzing your photo.';
        showToast(message, 'error');
      } finally {
        setIsAnalyzing(false);
        setAnalyzingPreview(null);
      }
    },
    [isAnalyzing, items, persistWardrobe, showToast]
  );

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    void handleImageFile(file);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    void handleImageFile(file);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!isAnalyzing) setIsDragging(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
  };

  const handleDeleteItem = (id: string) => {
    const target = items.find((item) => item.id === id);
    const nextItems = items.filter((item) => item.id !== id);

    if (persistWardrobe(nextItems)) {
      setItems(nextItems);

      if (
        activeFilter === 'Accessory' &&
        !nextItems.some((item) => item.category === 'Accessory')
      ) {
        setActiveFilter('All');
      }

      if (suggestion && suggestion.selectedIds.includes(id)) {
        const remainingIds = suggestion.selectedIds.filter((sid) => sid !== id);
        if (remainingIds.length === 0) {
          setSuggestion(null);
        } else {
          setSuggestion({ ...suggestion, selectedIds: remainingIds });
        }
      }

      if (target) {
        showToast(`Removed "${target.name}".`, 'info');
      }
    }
  };

  const handleGenerateOutfit = async () => {
    if (items.length < 2) {
      showToast('Add at least 2 items to your wardrobe first.', 'error');
      return;
    }
    if (isStyling) return;

    setIsStyling(true);

    try {
      const metadataList: Omit<ClothingItem, 'image'>[] = items.map(
        ({ image: _ignoredImage, ...rest }) => rest
      );
      const result = await suggestOutfit(metadataList, selectedOccasion, userNote);
      setSuggestion(result);
      showToast(`Styled "${result.outfitName}" for you!`, 'success');
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Could not generate an outfit right now. Please try again.';
      showToast(message, 'error');
    } finally {
      setIsStyling(false);
    }
  };

  const canStyle = items.length >= 2;

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden text-slate-100">
      {/* Ambient blurred gradient orbs */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute -left-24 -top-24 h-80 w-80 rounded-full bg-violet-600/30 blur-[110px] sm:h-[28rem] sm:w-[28rem]" />
        <div className="absolute -right-28 top-1/4 h-72 w-72 rounded-full bg-cyan-500/20 blur-[110px] sm:h-[26rem] sm:w-[26rem]" />
        <div className="absolute -bottom-24 left-1/3 h-80 w-80 rounded-full bg-fuchsia-600/20 blur-[120px] sm:h-[30rem] sm:w-[30rem]" />
      </div>

      {/* Dismissible Toast Notifications */}
      <div
        aria-live="polite"
        className="fixed bottom-4 left-4 right-4 z-50 flex flex-col gap-2 sm:bottom-auto sm:left-auto sm:right-6 sm:top-6 sm:w-full sm:max-w-sm"
      >
        {toasts.map((toast) => {
          const isError = toast.variant === 'error';
          const isSuccess = toast.variant === 'success';
          return (
            <div
              key={toast.id}
              role={isError ? 'alert' : 'status'}
              className={`glass flex items-start gap-3 rounded-2xl border p-3.5 text-sm shadow-2xl transition-all ${
                isError
                  ? 'border-rose-400/40 bg-rose-950/50 text-rose-100'
                  : isSuccess
                    ? 'border-emerald-400/35 bg-emerald-950/45 text-emerald-100'
                    : 'border-white/15 text-slate-100'
              }`}
            >
              {isError ? (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
              ) : isSuccess ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
              ) : (
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
              )}
              <p className="flex-1 leading-snug">{toast.message}</p>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="rounded-lg p-1 text-slate-300 transition hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Main Content Container */}
      <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-4 pb-16 pt-6 sm:px-6 sm:pt-8 lg:px-8">
        {/* Header */}
        <header className="mb-6 flex flex-col items-center gap-5 sm:mb-8">
          <div className="flex w-full items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="glass flex h-11 w-11 items-center justify-center rounded-2xl border-white/15 bg-gradient-to-br from-violet-500/30 via-fuchsia-500/20 to-cyan-400/30">
                <Sparkles className="h-5 w-5 text-white" />
              </div>
              <div>
                <h1 className="bg-gradient-to-r from-white via-violet-100 to-cyan-200 bg-clip-text text-xl font-bold tracking-tight text-transparent sm:text-2xl">
                  ClosetAI
                </h1>
                <p className="text-xs text-slate-300/80">
                  Smart glass wardrobe &amp; AI stylist
                </p>
              </div>
            </div>

            <div className="glass hidden items-center gap-2 rounded-2xl border-white/15 px-3.5 py-2 text-xs text-slate-200 sm:flex">
              <Shirt className="h-3.5 w-3.5 text-violet-300" />
              <span>
                {items.length} {items.length === 1 ? 'piece' : 'pieces'} saved
              </span>
            </div>
          </div>

          {/* Floating Pill Tab Switcher */}
          <nav
            aria-label="Primary navigation"
            className="glass sticky top-4 z-30 flex items-center gap-1.5 rounded-full border-white/15 p-1.5 shadow-xl"
          >
            <button
              type="button"
              onClick={() => setActiveTab('wardrobe')}
              className={`flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-medium transition-all hover:scale-[1.02] ${
                activeTab === 'wardrobe'
                  ? 'bg-gradient-to-r from-violet-500 via-fuchsia-500 to-cyan-500 text-white shadow-lg shadow-violet-500/30'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Shirt className="h-4 w-4" />
              <span>My Wardrobe</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  activeTab === 'wardrobe'
                    ? 'bg-white/25 text-white'
                    : 'bg-white/10 text-slate-300'
                }`}
              >
                {items.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('stylist')}
              className={`flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-medium transition-all hover:scale-[1.02] ${
                activeTab === 'stylist'
                  ? 'bg-gradient-to-r from-violet-500 via-fuchsia-500 to-cyan-500 text-white shadow-lg shadow-fuchsia-500/30'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Sparkles className="h-4 w-4" />
              <span>AI Stylist</span>
            </button>
          </nav>
        </header>

        {/* Tab 1: My Wardrobe */}
        {activeTab === 'wardrobe' && (
          <main className="flex flex-col gap-6">
            {/* Hidden file inputs (gallery & mobile camera) */}
            <input
              ref={uploadInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
              disabled={isAnalyzing}
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileChange}
              className="hidden"
              disabled={isAnalyzing}
            />

            {/* Glowing Glass Upload Dropzone */}
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`glass group relative overflow-hidden rounded-2xl border p-6 transition-all sm:p-8 ${
                isDragging
                  ? 'scale-[1.01] border-cyan-300/60 bg-cyan-500/10 shadow-[0_0_40px_rgba(34,211,238,0.28)]'
                  : 'border-white/15 shadow-[0_0_32px_rgba(139,92,246,0.18)] hover:border-violet-300/40'
              }`}
            >
              {/* Soft internal glow gradient */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-r from-violet-500/10 via-fuchsia-500/5 to-cyan-400/10 opacity-80"
              />

              <div className="relative z-10 flex flex-col items-center gap-4 text-center sm:flex-row sm:justify-between sm:text-left">
                <div className="flex flex-col items-center gap-3 sm:flex-row sm:gap-4">
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-white/20 bg-gradient-to-br from-violet-500/35 to-cyan-400/25 shadow-inner transition-transform duration-300 group-hover:scale-105">
                    <Upload className="h-6 w-6 text-white" />
                  </div>
                  <div>
                    <h2 className="text-lg font-semibold text-white">
                      Add a piece to your closet
                    </h2>
                    <p className="mt-0.5 max-w-md text-xs text-slate-300/90 sm:text-sm">
                      Upload or snap a clothing photo. AI automatically tags its
                      category, color, formality, and pattern.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => uploadInputRef.current?.click()}
                    className="glass flex items-center gap-2 rounded-2xl border-white/20 bg-gradient-to-r from-violet-500/80 via-fuchsia-500/80 to-cyan-500/80 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-violet-500/25 transition-all hover:scale-[1.02] hover:from-violet-500 hover:to-cyan-500 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <Upload className="h-4 w-4" />
                    <span>Upload Photo</span>
                  </button>

                  <button
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => cameraInputRef.current?.click()}
                    className="glass flex items-center gap-2 rounded-2xl border-white/15 px-4 py-3 text-sm font-medium text-slate-100 transition-all hover:scale-[1.02] hover:bg-white/12 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <Camera className="h-4 w-4 text-cyan-300" />
                    <span>Camera</span>
                  </button>
                </div>
              </div>

              {/* Analyzing Shimmer / Spinner Overlay */}
              {isAnalyzing && (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-slate-950/75 px-4 backdrop-blur-md">
                  <div className="absolute inset-0 animate-pulse bg-gradient-to-r from-violet-500/15 via-fuchsia-500/15 to-cyan-400/15" />
                  <div className="relative flex items-center gap-4">
                    {analyzingPreview && (
                      <img
                        src={analyzingPreview}
                        alt="Uploading preview"
                        className="h-14 w-14 rounded-2xl border border-white/25 object-cover shadow-lg"
                      />
                    )}
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/20 bg-white/10">
                      <Loader2 className="h-6 w-6 animate-spin text-cyan-300" />
                    </div>
                  </div>
                  <div className="relative text-center">
                    <p className="text-sm font-semibold text-white">
                      Analyzing your item with Gemini AI…
                    </p>
                    <p className="mt-0.5 text-xs text-slate-300">
                      Detecting category, color swatch, formality &amp; pattern
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Category Filter Chips */}
            {items.length > 0 && (
              <div
                className="flex items-center gap-2 overflow-x-auto pb-1"
                role="tablist"
                aria-label="Filter wardrobe by category"
              >
                {filterCategories.map((category) => {
                  const isSelected = activeFilter === category;
                  const count =
                    category === 'All'
                      ? items.length
                      : items.filter((item) => item.category === category).length;

                  return (
                    <button
                      key={category}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      onClick={() => setActiveFilter(category)}
                      className={`glass flex shrink-0 items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-medium transition-all hover:scale-[1.02] sm:text-sm ${
                        isSelected
                          ? 'border-violet-300/60 bg-white/20 text-white shadow-md shadow-violet-500/20'
                          : 'border-white/15 text-slate-300 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <span>{category}</span>
                      <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] text-slate-200">
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Empty State — No Items */}
            {items.length === 0 ? (
              <div className="glass flex flex-col items-center justify-center rounded-2xl border-white/15 px-6 py-16 text-center">
                <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-white/15 bg-gradient-to-br from-violet-500/25 via-fuchsia-500/15 to-cyan-500/25">
                  <Shirt className="h-8 w-8 text-violet-200" />
                </div>
                <h3 className="text-xl font-semibold text-white">
                  Your digital wardrobe is empty
                </h3>
                <p className="mt-2 max-w-md text-sm leading-relaxed text-slate-300">
                  Upload your first shirt, pants, shoes, or ethnic outfit above
                  to get started. Add at least 2 items to unlock AI outfit
                  recommendations.
                </p>
                <button
                  type="button"
                  disabled={isAnalyzing}
                  onClick={() => uploadInputRef.current?.click()}
                  className="glass mt-6 flex items-center gap-2 rounded-2xl border-white/20 bg-gradient-to-r from-violet-500 via-fuchsia-500 to-cyan-500 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-violet-500/30 transition-all hover:scale-[1.02]"
                >
                  <Upload className="h-4 w-4" />
                  <span>Upload Your First Item</span>
                </button>
              </div>
            ) : filteredItems.length === 0 ? (
              /* Empty State — Active Category Filter Has 0 Items */
              <div className="glass flex flex-col items-center justify-center rounded-2xl border-white/15 px-6 py-14 text-center">
                <p className="text-base font-medium text-white">
                  No items in {activeFilter} yet
                </p>
                <p className="mt-1 text-sm text-slate-300">
                  Upload a {activeFilter.toLowerCase()} photo or view your full
                  wardrobe.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveFilter('All')}
                  className="glass mt-4 rounded-2xl border-white/15 px-4 py-2 text-xs font-medium text-white transition-all hover:scale-[1.02] hover:bg-white/15"
                >
                  Show All Items
                </button>
              </div>
            ) : (
              /* Responsive Glass Card Grid */
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
                {filteredItems.map((item) => (
                  <article
                    key={item.id}
                    className="glass group flex flex-col overflow-hidden rounded-2xl border-white/15 transition-all hover:scale-[1.02] hover:border-white/30"
                  >
                    <div className="relative aspect-[4/5] w-full overflow-hidden bg-slate-900/60">
                      <img
                        src={item.image}
                        alt={item.name}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />

                      {/* Delete Trash Button */}
                      <button
                        type="button"
                        onClick={() => handleDeleteItem(item.id)}
                        aria-label={`Delete ${item.name}`}
                        title="Remove item"
                        className="glass absolute right-2.5 top-2.5 flex h-8 w-8 items-center justify-center rounded-xl border-white/20 bg-slate-950/55 text-slate-200 transition-all hover:scale-[1.05] hover:border-rose-400/50 hover:bg-rose-500/70 hover:text-white"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>

                      {/* Category Pill Overlay */}
                      <span className="glass absolute bottom-2.5 left-2.5 rounded-full border-white/20 bg-slate-950/55 px-2.5 py-1 text-[11px] font-medium text-white">
                        {item.category}
                      </span>
                    </div>

                    <div className="flex flex-1 flex-col justify-between gap-2.5 p-3.5">
                      <div>
                        <h3 className="truncate text-sm font-semibold text-white">
                          {item.name}
                        </h3>
                        <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-300">
                          <span
                            className="inline-block h-3.5 w-3.5 shrink-0 rounded-full border border-white/40 shadow-sm"
                            style={{ backgroundColor: item.hex }}
                            title={`${item.color} (${item.hex})`}
                          />
                          <span className="truncate">{item.color}</span>
                          <span className="text-slate-500">•</span>
                          <span className="truncate text-slate-400">
                            {item.pattern}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-0.5">
                        <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-medium text-violet-100">
                          {item.formality}
                        </span>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </main>
        )}

        {/* Tab 2: AI Stylist */}
        {activeTab === 'stylist' && (
          <main className="mx-auto flex w-full max-w-4xl flex-col gap-6">
            {/* Styling Controls Card */}
            <section className="glass rounded-2xl border-white/15 p-5 sm:p-7">
              <div className="mb-5 flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-white sm:text-2xl">
                    AI Outfit Stylist
                  </h2>
                  <p className="mt-1 text-sm text-slate-300">
                    Pick your occasion and let Gemini curate a coordinated look
                    from your saved closet.
                  </p>
                </div>
                <div className="glass hidden h-11 w-11 shrink-0 items-center justify-center rounded-2xl border-white/15 bg-gradient-to-br from-fuchsia-500/25 to-cyan-400/25 sm:flex">
                  <Wand2 className="h-5 w-5 text-white" />
                </div>
              </div>

              {/* Occasion Pill Selector */}
              <div className="mb-5">
                <label className="mb-2.5 block text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Occasion
                </label>
                <div className="flex flex-wrap gap-2">
                  {OCCASIONS.map((occasion) => {
                    const isSelected = selectedOccasion === occasion;
                    return (
                      <button
                        key={occasion}
                        type="button"
                        onClick={() => setSelectedOccasion(occasion)}
                        className={`glass rounded-full border px-4 py-2 text-xs font-medium transition-all hover:scale-[1.02] sm:text-sm ${
                          isSelected
                            ? 'border-cyan-300/60 bg-gradient-to-r from-violet-500/70 to-cyan-500/60 text-white shadow-lg shadow-violet-500/25'
                            : 'border-white/15 text-slate-300 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        {occasion}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Optional Preference Input */}
              <div className="mb-6">
                <label
                  htmlFor="stylist-note"
                  className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-300"
                >
                  Preferences <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <input
                  id="stylist-note"
                  type="text"
                  value={userNote}
                  onChange={(event) => setUserNote(event.target.value)}
                  placeholder="Any preference? (e.g., hot weather, dark colors only)"
                  className="glass w-full rounded-2xl border-white/15 bg-white/5 px-4 py-3 text-sm text-white placeholder-slate-400 outline-none transition focus:border-cyan-300/60 focus:ring-2 focus:ring-cyan-400/25"
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && canStyle && !isStyling) {
                      void handleGenerateOutfit();
                    }
                  }}
                />
              </div>

              {/* Action Button + Hint */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <button
                  type="button"
                  disabled={!canStyle || isStyling}
                  onClick={() => void handleGenerateOutfit()}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border border-white/20 bg-gradient-to-r from-violet-500 via-fuchsia-500 to-cyan-500 px-6 py-3.5 text-sm font-semibold text-white shadow-lg shadow-fuchsia-500/30 transition-all hover:scale-[1.02] hover:shadow-xl hover:shadow-violet-500/35 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:scale-100 sm:w-auto sm:min-w-[220px]"
                >
                  {isStyling ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Styling your outfit…</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      <span>Style Me with AI</span>
                    </>
                  )}
                </button>

                {!canStyle && (
                  <p className="flex flex-wrap items-center gap-1.5 text-xs text-amber-200/90 sm:text-sm">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>
                      Add at least {2 - items.length} more{' '}
                      {2 - items.length === 1 ? 'item' : 'items'} in{' '}
                      <button
                        type="button"
                        onClick={() => setActiveTab('wardrobe')}
                        className="font-semibold underline decoration-amber-300/70 underline-offset-2 hover:text-white"
                      >
                        My Wardrobe
                      </button>{' '}
                      to unlock styling.
                    </span>
                  </p>
                )}
              </div>
            </section>

            {/* Loading Shimmer Showcase */}
            {isStyling && (
              <section className="glass animate-pulse rounded-2xl border-white/15 p-6 sm:p-7">
                <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                  <div className="h-7 w-48 rounded-xl bg-white/10" />
                  <div className="h-6 w-32 rounded-full bg-white/10" />
                </div>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                  <div className="aspect-[4/5] rounded-2xl bg-white/10" />
                  <div className="aspect-[4/5] rounded-2xl bg-white/10" />
                  <div className="hidden aspect-[4/5] rounded-2xl bg-white/10 sm:block" />
                </div>
                <div className="mt-5 space-y-2.5">
                  <div className="h-4 w-full rounded-lg bg-white/10" />
                  <div className="h-4 w-4/5 rounded-lg bg-white/10" />
                </div>
              </section>
            )}

            {/* Outfit Result Showcase Card */}
            {!isStyling && suggestion && matchedOutfitItems.length > 0 && (
              <section className="glass relative overflow-hidden rounded-2xl border-white/15 p-5 shadow-2xl sm:p-7">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-br from-violet-500/10 via-transparent to-cyan-400/10"
                />

                <div className="relative z-10 flex flex-col gap-6">
                  {/* Result Header */}
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-widest text-cyan-300">
                        {selectedOccasion} Edit
                      </p>
                      <h3 className="mt-1 bg-gradient-to-r from-white via-violet-100 to-cyan-200 bg-clip-text text-2xl font-bold text-transparent sm:text-3xl">
                        {suggestion.outfitName}
                      </h3>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="glass flex items-center gap-1.5 rounded-full border-violet-300/35 bg-violet-500/15 px-3.5 py-1.5 text-xs font-medium text-violet-100">
                        <Palette className="h-3.5 w-3.5 text-fuchsia-300" />
                        <span>{suggestion.colorHarmony}</span>
                      </span>

                      <button
                        type="button"
                        onClick={() => void handleGenerateOutfit()}
                        disabled={!canStyle || isStyling}
                        className="glass flex items-center gap-1.5 rounded-full border-white/15 px-3.5 py-1.5 text-xs font-medium text-slate-200 transition-all hover:scale-[1.02] hover:bg-white/15 hover:text-white disabled:opacity-50"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Restyle</span>
                      </button>
                    </div>
                  </div>

                  {/* Matched Item Photos Side-by-Side */}
                  <div
                    className={`grid gap-4 ${
                      matchedOutfitItems.length === 1
                        ? 'grid-cols-1 max-w-xs'
                        : matchedOutfitItems.length === 2
                          ? 'grid-cols-2'
                          : matchedOutfitItems.length === 3
                            ? 'grid-cols-2 sm:grid-cols-3'
                            : 'grid-cols-2 sm:grid-cols-4'
                    }`}
                  >
                    {matchedOutfitItems.map((item) => (
                      <div
                        key={item.id}
                        className="glass overflow-hidden rounded-2xl border-white/15 transition-all hover:scale-[1.02]"
                      >
                        <div className="aspect-[4/5] w-full overflow-hidden bg-slate-900/60">
                          <img
                            src={item.image}
                            alt={item.name}
                            className="h-full w-full object-cover"
                          />
                        </div>
                        <div className="p-3">
                          <p className="truncate text-xs font-semibold text-white sm:text-sm">
                            {item.name}
                          </p>
                          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-300">
                            <span
                              className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-white/40"
                              style={{ backgroundColor: item.hex }}
                            />
                            <span className="truncate">{item.category}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Reason & Styling Tip */}
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="glass rounded-2xl border-white/15 p-4 sm:col-span-2">
                      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-violet-200">
                        Why it works
                      </p>
                      <p className="text-sm leading-relaxed text-slate-200">
                        {suggestion.reason}
                      </p>
                    </div>

                    <div className="glass flex flex-col justify-center rounded-2xl border-cyan-300/25 bg-cyan-500/10 p-4">
                      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-cyan-200">
                        <Lightbulb className="h-3.5 w-3.5" />
                        <span>Styling Tip</span>
                      </div>
                      <p className="text-sm leading-relaxed text-cyan-50">
                        {suggestion.stylingTip}
                      </p>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Stylist Idle State Hint */}
            {!isStyling && !suggestion && canStyle && (
              <div className="glass flex flex-col items-center justify-center rounded-2xl border-white/15 px-6 py-12 text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/15 bg-white/5">
                  <Sparkles className="h-6 w-6 text-fuchsia-300" />
                </div>
                <p className="text-sm font-medium text-white">
                  Ready to build your {selectedOccasion.toLowerCase()} look
                </p>
                <p className="mt-1 max-w-sm text-xs text-slate-300">
                  We will send only your wardrobe metadata (never your photos)
                  to Gemini AI for fast, private outfit recommendations.
                </p>
              </div>
            )}
          </main>
        )}
      </div>
    </div>
  );
}
