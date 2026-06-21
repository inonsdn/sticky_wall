# Sticky Wall

An infinite-canvas sticky-note board. Frontend-only (React + TypeScript + Vite).
Place notes freely, pan, zoom, recolor, and save/open your workspace as a file.

## Run

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # production build to dist/
```

## Using the board

- **Menu** — the top bar holds a **☰ hamburger menu**, the title, **Open**, and **Save**. Open the menu for **＋ Add note**, the **new-note color**, and the current zoom.
- **Add a note** — double-click any empty spot, or use **＋ Add note** in the menu (drops at screen center).
- **Move** — drag a note by its top bar.
- **Edit text** — double-click a note.
- **Resize** — drag the bottom-right corner.
- **Color** — every color control (new-note color in the menu, a note's **Fill**/**Text** pins, and a rope) uses preset swatches plus a dotted **＋** circle that opens the color wheel. Dragging in the wheel previews live; the color is saved as a preset when you close the wheel. Hover a preset and click **×** to remove it. Note/fill colors and text colors keep **separate** preset lists, and presets persist across sessions (`localStorage`).
- **Delete** — the `×` on a note, or select it and press `Delete`/`Backspace`.
- **Connect (rope)** — drag from a note's 🔗 handle onto another note to link them. Click a rope to select it; a small toolbar lets you set:
  - **Arrow** — no arrow (`—`), one arrow (`→`), or two-side arrow (`↔`).
  - **Path shape** — straight, curved, or elbow (rounded right-angle).
  - **Color** — pick from the rope palette (arrowheads match the color automatically).
  - **Delete** — 🗑 or `Delete`/`Backspace`.

  When a rope is selected it shows drag handles: the two **endpoint** handles move where the rope attaches to each note (they snap to the nearest edge), and a **curved** rope also shows a midpoint handle you can drag anywhere to reshape the bend. Ropes follow their notes and clip to the note edges.
- **Pan** — drag empty canvas. **Zoom** — scroll (zooms toward the cursor).
- **Save / Open** — download the board as a binary `sticky-wall.stkn` file, and reopen it later.

Work is also **autosaved to `localStorage`** as a crash safety net and restored on reload.

## Workspace file format (`.stkn`)

Saved files use a small binary container, **not** plain JSON:

```
bytes 0–3 : "STKN" magic
byte  4   : format version (1)
byte  5   : compression flag (0 = raw, 1 = gzip)
bytes 6.. : payload — UTF-8 JSON (gzip-compressed when supported)
```

The JSON payload inside is:

```jsonc
{
  "version": 1,
  "app": "sticky-wall",
  "savedAt": "ISO timestamp",
  "viewport": { "panX": 0, "panY": 0, "zoom": 1 },
  "notes": [
    { "id": "uuid", "x": 0, "y": 0, "w": 200, "h": 200, "color": "#FFE066", "text": "", "textColor": "#1f2937", "z": 1 }
  ],
  "connectors": [
    {
      "id": "uuid",
      "from": "noteId",
      "to": "noteId",
      "arrow": "none | one | both",
      "color": "#64748b",
      "shape": "straight | curved | elbow",
      "fromAnchor": null,
      "toAnchor": { "x": 0.3, "y": 0 },
      "bend": null
    }
  ]
}
```

Notes are stored in **world coordinates**, independent of pan/zoom, so they reload to the same place. Connectors reference note ids; ropes whose endpoints are missing are dropped on load.

## Project layout

| File | Purpose |
| --- | --- |
| `src/App.tsx` | Board surface: pan, zoom, note CRUD, toolbar, autosave |
| `src/StickyNote.tsx` | A single note: drag, resize, edit, recolor, rope handle |
| `src/ColorPicker.tsx` | Reusable color wheel + user-managed preset swatches |
| `src/storage.ts` | Workspace serialize/parse, file save/open, localStorage |
| `src/types.ts` | `Note`, `Viewport`, `Workspace`, color palette |

## Next (planned)

Real-time multiplayer sharing (WebSocket / Yjs) and server-side sessions — not yet built.
