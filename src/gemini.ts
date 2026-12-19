const API_KEY = import.meta.env.VITE_GEMINI_API_KEY as string | undefined;

const GEMINI_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent?key=${encodeURIComponent(API_KEY?.trim() ?? '')}`;

export type ClothingCategory =
  | 'Shirt'
  | 'T-Shirt'
  | 'Pant'
  | 'Shoes'
  | 'Jacket'
  | 'Ethnic'
  | 'Accessory';

export type FormalityLevel =
  | 'Casual'
  | 'Smart Casual'
  | 'Formal'
  | 'Party'
  | 'Ethnic';

export type ClothingPattern = 'Solid' | 'Striped' | 'Checked' | 'Printed';

export interface ClothingItem {
  id: string;
  name: string;
  category: ClothingCategory;
  color: string;
  hex: string;
  formality: FormalityLevel;
  pattern: ClothingPattern;
  image: string;
}

export interface OutfitSuggestion {
  outfitName: string;
  selectedIds: string[];
  colorHarmony: string;
  reason: string;
  stylingTip: string;
}

export interface CompressedImage {
  base64: string;
  dataUrl: string;
}

const VALID_CATEGORIES: readonly ClothingCategory[] = [
  'Shirt',
  'T-Shirt',
  'Pant',
  'Shoes',
  'Jacket',
  'Ethnic',
  'Accessory',
];

const VALID_FORMALITIES: readonly FormalityLevel[] = [
  'Casual',
  'Smart Casual',
  'Formal',
  'Party',
  'Ethnic',
];

const VALID_PATTERNS: readonly ClothingPattern[] = [
  'Solid',
  'Striped',
  'Checked',
  'Printed',
];

const MAX_IMAGE_WIDTH = 600;
const JPEG_QUALITY = 0.7;

function ensureApiKey(): string {
  const key = API_KEY?.trim();
  if (!key) {
    throw new Error(
      'Missing Gemini API key. Please add VITE_GEMINI_API_KEY to your .env file and restart the dev server.'
    );
  }
  return key;
}

function normalizeChoice<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T
): T {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.trim().toLowerCase();
  const exact = allowed.find((opt) => opt.toLowerCase() === cleaned);
  if (exact) return exact;
  const partial = allowed.find(
    (opt) =>
      cleaned.includes(opt.toLowerCase()) || opt.toLowerCase().includes(cleaned)
  );
  return partial ?? fallback;
}

function normalizeHex(value: unknown): string {
  if (typeof value !== 'string') return '#64748b';
  let hex = value.trim();
  if (!hex.startsWith('#')) {
    hex = `#${hex}`;
  }
  if (/^#[0-9a-fA-F]{3}$/.test(hex)) {
    const [, r, g, b] = hex;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  if (/^#[0-9a-fA-F]{6}$/.test(hex)) {
    return hex.toLowerCase();
  }
  return '#64748b';
}

export function safeParseJSON<T = Record<string, unknown>>(text: string): T {
  ensureApiKey();

  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('AI returned an empty response. Please try again.');
  }

  const stripped = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(stripped) as T;
  } catch {
    const start = stripped.indexOf('{');
    const end = stripped.lastIndexOf('}');
    if (start !== -1 && end > start) {
      const extracted = stripped.slice(start, end + 1);
      try {
        return JSON.parse(extracted) as T;
      } catch {
        // Fall through to unified error message below.
      }
    }
    throw new Error(
      'Could not read the AI response format. Please try again in a moment.'
    );
  }
}

interface GeminiResponsePart {
  text?: string;
  thought?: boolean;
}

interface GeminiApiResponse {
  candidates?: Array<{
    content?: {
      parts?: GeminiResponsePart[];
    };
    finishReason?: string;
  }>;
  promptFeedback?: {
    blockReason?: string;
  };
  error?: {
    message?: string;
    code?: number;
  };
}

async function callGemini(body: Record<string, unknown>): Promise<string> {
  ensureApiKey();

  let response: Response;
  try {
    response = await fetch(GEMINI_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(
      'Network error while reaching Gemini AI. Please check your internet connection and try again.'
    );
  }

  let data: GeminiApiResponse;
  try {
    data = (await response.json()) as GeminiApiResponse;
  } catch {
    throw new Error(
      `Gemini AI returned an unexpected response (HTTP ${response.status}).`
    );
  }

  if (!response.ok) {
    const apiMessage = data?.error?.message?.trim();
    if (response.status === 400 && apiMessage?.toLowerCase().includes('api key')) {
      throw new Error(
        'Your Gemini API key appears invalid. Please verify VITE_GEMINI_API_KEY in your .env file.'
      );
    }
    if (response.status === 429) {
      throw new Error(
        'AI request limit reached. Please wait a few seconds and try again.'
      );
    }
    throw new Error(
      apiMessage || `Gemini AI request failed (HTTP ${response.status}).`
    );
  }

  if (data.promptFeedback?.blockReason) {
    throw new Error(
      'This request was blocked by safety filters. Please try a different photo or note.'
    );
  }

  const candidate = data.candidates?.[0];
  const parts = candidate?.content?.parts ?? [];
  const text = parts
    .filter((part) => !part.thought && typeof part.text === 'string')
    .map((part) => part.text ?? '')
    .join('')
    .trim();

  if (!text) {
    if (candidate?.finishReason === 'SAFETY') {
      throw new Error(
        'AI could not process this item due to safety filters. Please try another image.'
      );
    }
    throw new Error('Gemini AI returned no content. Please try again.');
  }

  return text;
}

export async function compressImage(file: File): Promise<CompressedImage> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please select a valid image file (JPG, PNG, or WebP).');
  }

  return new Promise<CompressedImage>((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      try {
        const scale =
          img.width > MAX_IMAGE_WIDTH ? MAX_IMAGE_WIDTH / img.width : 1;
        const targetWidth = Math.max(1, Math.round(img.width * scale));
        const targetHeight = Math.max(1, Math.round(img.height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetWidth;
        canvas.height = targetHeight;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Could not initialize image compressor in your browser.'));
          return;
        }

        // Fill white background so transparent PNG/WebP images convert cleanly to JPEG.
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetWidth, targetHeight);
        ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

        const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
        const commaIndex = dataUrl.indexOf(',');
        const base64 = commaIndex >= 0 ? dataUrl.slice(commaIndex + 1) : '';

        if (!base64) {
          reject(new Error('Failed to encode the compressed image.'));
          return;
        }

        resolve({ base64, dataUrl });
      } catch {
        reject(new Error('Failed to compress the image. Please try another file.'));
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(
        new Error('Could not load this image. Please try a standard JPG, PNG, or WebP photo.')
      );
    };

    img.src = objectUrl;
  });
}

export async function analyzeClothingImage(
  base64Data: string
): Promise<Omit<ClothingItem, 'id' | 'image'>> {
  ensureApiKey();

  const cleanBase64 = base64Data.includes(',')
    ? base64Data.slice(base64Data.indexOf(',') + 1)
    : base64Data.trim();

  if (!cleanBase64) {
    throw new Error('No image data found to analyze.');
  }

  const prompt = `Analyze this clothing or footwear item photo and respond with STRICT JSON ONLY (no markdown fences, no commentary) using this exact schema:
{
  "name": "short item title (2-4 words)",
  "category": "Shirt|T-Shirt|Pant|Shoes|Jacket|Ethnic|Accessory",
  "color": "primary color name",
  "hex": "#RRGGBB",
  "formality": "Casual|Smart Casual|Formal|Party|Ethnic",
  "pattern": "Solid|Striped|Checked|Printed"
}
Choose the single best matching enum value for category, formality, and pattern. Ensure hex accurately represents the garment's dominant color.`;

  const rawText = await callGemini({
    contents: [
      {
        parts: [
          { text: prompt },
          {
            inline_data: {
              mime_type: 'image/jpeg',
              data: cleanBase64,
            },
          },
        ],
      },
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.2,
    },
  });

  const parsed = safeParseJSON<Record<string, unknown>>(rawText);

  const rawName = typeof parsed.name === 'string' ? parsed.name.trim() : '';
  const rawColor = typeof parsed.color === 'string' ? parsed.color.trim() : '';

  return {
    name: rawName || 'Wardrobe Piece',
    category: normalizeChoice(parsed.category, VALID_CATEGORIES, 'Shirt'),
    color: rawColor || 'Neutral',
    hex: normalizeHex(parsed.hex),
    formality: normalizeChoice(parsed.formality, VALID_FORMALITIES, 'Casual'),
    pattern: normalizeChoice(parsed.pattern, VALID_PATTERNS, 'Solid'),
  };
}

export async function suggestOutfit(
  wardrobeList: Omit<ClothingItem, 'image'>[],
  occasion: string,
  userNote: string
): Promise<OutfitSuggestion> {
  ensureApiKey();

  if (wardrobeList.length < 2) {
    throw new Error('Please add at least 2 items to your wardrobe before asking for an outfit.');
  }

  // Strip any stray image field defensively so only lightweight metadata text is sent.
  const sanitizedItems = wardrobeList.map((item) => ({
    id: item.id,
    name: item.name,
    category: item.category,
    color: item.color,
    hex: item.hex,
    formality: item.formality,
    pattern: item.pattern,
  }));

  const trimmedNote = userNote.trim();
  const prompt = `You are a sharp, modern personal fashion stylist.
Pick the best cohesive outfit combination from the user's saved wardrobe for the given occasion and preference.

Occasion: ${occasion}
User preference / note: ${trimmedNote || 'None specified'}

Saved Wardrobe (JSON array):
${JSON.stringify(sanitizedItems)}

Rules:
- Only use IDs that exist in the Saved Wardrobe array above.
- Pick at least 2 items whenever possible (avoid repeating identical categories like two shirts unless layering a Jacket over a Shirt/T-Shirt).
- Respond with STRICT JSON ONLY (no markdown fences, no commentary) using this exact schema:
{
  "outfitName": "catchy 2-4 word name",
  "selectedIds": ["id1", "id2"],
  "colorHarmony": "e.g. Complementary / Earth Tones / Neutral Contrast",
  "reason": "2-3 concise sentences explaining why these pieces match and suit the occasion",
  "stylingTip": "1 quick actionable tip"
}`;

  const rawText = await callGemini({
    contents: [
      {
        parts: [{ text: prompt }],
      },
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.6,
    },
  });

  const parsed = safeParseJSON<Record<string, unknown>>(rawText);

  const validIdSet = new Set(sanitizedItems.map((item) => item.id));
  const selectedIds = Array.isArray(parsed.selectedIds)
    ? Array.from(
        new Set(
          parsed.selectedIds
            .filter((id): id is string => typeof id === 'string')
            .map((id) => id.trim())
            .filter((id) => validIdSet.has(id))
        )
      )
    : [];

  if (selectedIds.length === 0) {
    throw new Error(
      'AI could not match items from your wardrobe. Please try again.'
    );
  }

  return {
    outfitName:
      typeof parsed.outfitName === 'string' && parsed.outfitName.trim()
        ? parsed.outfitName.trim()
        : 'Curated Look',
    selectedIds,
    colorHarmony:
      typeof parsed.colorHarmony === 'string' && parsed.colorHarmony.trim()
        ? parsed.colorHarmony.trim()
        : 'Balanced Contrast',
    reason:
      typeof parsed.reason === 'string' && parsed.reason.trim()
        ? parsed.reason.trim()
        : 'These pieces pair well together in tone and formality for your occasion.',
    stylingTip:
      typeof parsed.stylingTip === 'string' && parsed.stylingTip.trim()
        ? parsed.stylingTip.trim()
        : 'Finish the look with clean grooming and minimal accessories.',
  };
}
