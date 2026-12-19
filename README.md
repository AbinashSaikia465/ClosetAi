# ClosetAI

ClosetAI is a mobile-first, glassmorphic **digital wardrobe and AI outfit stylist** built with React, TypeScript, Vite, Tailwind CSS, and the Google Gemini REST API. Upload or snap photos of your clothes, let Gemini automatically catalog every piece, and generate occasion-specific outfit combinations using only the items already in your closet.

---

## Features

### My Wardrobe
- **Upload & Mobile Camera Capture:** Drag and drop a photo, choose an image from your device (`accept="image/*"`), or tap **Camera** on mobile (`capture="environment"`).
- **Client-Side Image Compression:** Before sending anything to Gemini or saving to storage, images are resized via HTML5 `<canvas>` to a maximum width of `600px` at JPEG quality `0.7` (with a white background fill so transparent PNG/WebP cutouts encode cleanly).
- **Automatic AI Tagging:** Gemini analyzes each uploaded clothing photo and extracts structured JSON metadata:
  - `name` — short descriptive title (e.g., *Navy Oxford Shirt*)
  - `category` — `Shirt`, `T-Shirt`, `Pant`, `Shoes`, `Jacket`, `Ethnic`, or `Accessory`
  - `color` & `hex` — dominant color name and `#RRGGBB` swatch value
  - `formality` — `Casual`, `Smart Casual`, `Formal`, `Party`, or `Ethnic`
  - `pattern` — `Solid`, `Striped`, `Checked`, or `Printed`
- **Live Analysis Overlay:** Displays a shimmer/spinner overlay with a thumbnail preview while Gemini processes the photo, and prevents duplicate concurrent uploads.
- **Category Filter Chips:** Filter your closet by `All`, `Shirt`, `T-Shirt`, `Pant`, `Shoes`, `Jacket`, or `Ethnic` with live item counts. An `Accessory` chip appears automatically whenever you have at least one accessory saved (and resets to `All` if the last accessory is removed).
- **Wardrobe Cards & Management:** Responsive grid showing each garment's photo, title, circular hex color swatch dot, color name, pattern, category pill, formality badge, and one-tap delete button.
- **Empty States:** Helpful prompts when your wardrobe has no items yet or when a selected category filter is empty.

### AI Stylist
- **Occasion Selector:** Choose from `Wedding`, `Office Meeting`, `Casual Outing`, `Date Night`, or `Festival / Party`.
- **Custom Preference Notes:** Add optional constraints such as *"hot weather"*, *"dark colors only"*, *"no heavy layering"*, or *"breathable fabrics"*, and press **Enter** or click **Style Me with AI**.
- **Smart Validation:** Disables generation with a clear hint and quick link back to **My Wardrobe** if fewer than 2 items are saved.
- **Privacy-Friendly & Lightweight Styling:** Sends **only the saved JSON text metadata** (ID, name, category, color, hex, formality, pattern) to Gemini — never base64 images.
- **Outfit Showcase Card:** Displays the AI-generated look with:
  - Catchy `outfitName`
  - `colorHarmony` badge (e.g., *Complementary*, *Earth Tones*, *Neutral Contrast*)
  - Side-by-side glass frames for every matched piece from your wardrobe
  - Concise `reason` explaining why the pieces pair well for the occasion
  - Actionable `stylingTip`
  - One-click **Restyle** button to request a fresh combination

### UI, Persistence & Reliability
- **Modern Glassmorphism UI:** Dark ambient backdrop with blurred violet, cyan, and fuchsia gradient orbs, frosted `.glass` cards and navigation, rounded corners, hover lift transitions, and a sticky floating pill tab switcher.
- **Browser Persistence (`localStorage`):** All wardrobe items are saved locally under the key `closetai_items`. No backend or database is required.
- **Graceful Error Handling:** Catches `QuotaExceededError` when browser storage fills up (keeping state consistent and alerting you via toast), safely strips Markdown code fences before parsing AI JSON, validates returned IDs and enum values, and shows dismissible success/info/error toast notifications.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 8
- **Styling:** Tailwind CSS v4 (`@tailwindcss/vite`) + custom `.glass` utility in `src/index.css`
- **Icons:** Lucide React (`lucide-react`)
- **AI:** Google Gemini REST API (`gemini-3.8-flash`)
- **Linting:** Oxlint (`oxlint`)

---

## Getting Started

### 1. Prerequisites
- **Node.js** 18+ (20+ recommended) and **npm**
- A **Google Gemini API key** from [Google AI Studio](https://aistudio.google.com/apikey)

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
Copy the example environment file to `.env`:

**macOS / Linux:**
```bash
cp .env.example .env
```

**Windows (PowerShell):**
```powershell
Copy-Item .env.example .env
```

Open `.env` and set your API key:
```env
VITE_GEMINI_API_KEY=your_actual_gemini_api_key
```

> **Note:** Restart the dev server any time you change `.env`, because Vite injects `VITE_*` variables at startup/build time.

### 4. Run the App Locally
```bash
npm run dev
```

Open the local URL printed by Vite in your browser (typically `http://localhost:5173`).

---

## How to Use ClosetAI

1. **Build Your Wardrobe:** Stay on the **My Wardrobe** tab and upload or photograph clear, well-lit pictures of individual clothing items (shirts, t-shirts, pants, shoes, jackets, ethnic wear, or accessories).
2. **Review Auto-Tagged Cards:** Wait a moment while Gemini detects each item's name, category, primary color, hex swatch, formality, and pattern. Use the filter chips to browse by category or tap the trash icon to remove an item.
3. **Generate an Outfit:** Once you have at least **2 items** saved, switch to the **AI Stylist** tab.
4. **Set Context:** Pick an occasion pill and optionally type preferences (weather, mood, color rules, comfort).
5. **Style & Restyle:** Click **Style Me with AI** to view your matched items side-by-side along with the color harmony note, reasoning, and styling tip. Click **Restyle** to explore another pairing from the same wardrobe.

---

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite development server with hot module replacement. |
| `npm run build` | Run TypeScript project checking (`tsc -b`) and build the production bundle into `dist/`. |
| `npm run lint` | Run Oxlint across the project to check for warnings and errors. |
| `npm run preview` | Locally preview the production build from `dist/`. |

---

## Project Structure

```text
ClosetAI/
├── .env.example       # Template for required environment variables
├── index.html         # HTML entry point
├── package.json       # Scripts and dependencies
├── vite.config.ts     # Vite + React + Tailwind v4 configuration
└── src/
    ├── main.tsx       # React root mount
    ├── index.css      # Tailwind import, ambient background, and .glass class
    ├── gemini.ts      # Gemini REST API client, types, JSON parser, and image compressor
    └── App.tsx        # Complete ClosetAI UI (My Wardrobe, AI Stylist, storage, toasts)
```

---

## Storage, Privacy & Security Notes

- **Local Storage Limits:** Because compressed JPEG data URLs are stored directly in `localStorage` under `closetai_items`, browser storage is typically capped around ~5 MB (varies by browser). If storage fills up, ClosetAI notifies you so you can delete unused items. Clearing site data in your browser will erase your saved wardrobe.
- **What Leaves Your Device:**
  - During **Upload**, the compressed JPEG image is sent to the Google Gemini API solely to extract clothing metadata.
  - During **AI Stylist**, only text metadata (no images) is sent to the Google Gemini API.
- **Client-Side API Key:** Because this is a pure frontend MVP with no backend proxy, `VITE_GEMINI_API_KEY` is bundled into client-side requests. Keep `.env` private (it is already listed in `.gitignore`), never commit real keys, and consider adding a server-side proxy or API key restrictions before deploying publicly.

---

## Troubleshooting

- **"Missing Gemini API key" error:** Make sure `.env` exists in the project root, defines `VITE_GEMINI_API_KEY=...`, and restart `npm run dev`.
- **Invalid API key or HTTP 400/403:** Verify the key in Google AI Studio is active, has no stray spaces or quotes, and has access to the configured model (`gemini-3.8-flash`).
- **Rate limit (HTTP 429):** Wait a few seconds before uploading another photo or generating another outfit.
- **"Storage is full!" toast:** Remove older wardrobe items to free up `localStorage` space.
- **Same image won't re-upload after error:** Supported — file inputs reset after every selection so you can immediately retry the same photo.
- **Safety filter message:** Retry with a clearer, well-lit photo of the garment alone or simplify your preference note.
