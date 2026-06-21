import type {
    Anchor,
    ArrowStyle,
    Connector,
    Note,
    RopeShape,
    Viewport,
    Workspace,
} from "./types";
import { DEFAULT_TEXT_COLOR } from "./types";

export function loadPresets(key: string, fallback: string[]): string[] {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return fallback;
        const arr = JSON.parse(raw);
        return Array.isArray(arr) && arr.every((c) => typeof c === "string") ? arr : fallback;
    } catch {
        return fallback;
    }
}

export function savePresets(key: string, presets: string[]) {
    try {
        localStorage.setItem(key, JSON.stringify(presets));
    } catch {
        // non-fatal
    }
}

function parseAnchor(a: unknown): Anchor | null {
    if (!a || typeof a !== "object") return null;
    const p = a as { x?: unknown; y?: unknown };
    if (typeof p.x !== "number" || typeof p.y !== "number") return null;
    return { x: Math.max(0, Math.min(1, p.x)), y: Math.max(0, Math.min(1, p.y)) };
}

function parsePoint(p: unknown): { x: number; y: number } | null {
    if (!p || typeof p !== "object") return null;
    const q = p as { x?: unknown; y?: unknown };
    if (typeof q.x !== "number" || typeof q.y !== "number") return null;
    return { x: q.x, y: q.y };
}

const LOCAL_KEY = "sticky-wall:autosave";

export function buildWorkspace(
    notes: Note[],
    connectors: Connector[],
    viewport: Viewport
): Workspace {
    return {
        version: 1,
        app: "sticky-wall",
        savedAt: new Date().toISOString(),
        viewport,
        notes,
        connectors,
    };
}

/** Validate + normalize an unknown object into a Workspace, or throw. */
export function parseWorkspace(raw: unknown): Workspace {
    if (!raw || typeof raw !== "object") throw new Error("File is not valid JSON.");
    const ws = raw as Partial<Workspace>;
    if (ws.app !== "sticky-wall") throw new Error("Not a Sticky Wall file.");
    if (ws.version !== 1) throw new Error(`Unsupported file version: ${String(ws.version)}.`);
    if (!Array.isArray(ws.notes)) throw new Error("File has no notes array.");

    const notes: Note[] = ws.notes.map((n, i) => ({
        id: String(n.id ?? crypto.randomUUID()),
        x: Number(n.x) || 0,
        y: Number(n.y) || 0,
        w: Number(n.w) || 200,
        h: Number(n.h) || 200,
        color: typeof n.color === "string" ? n.color : "#FFE066",
        text: typeof n.text === "string" ? n.text : "",
        textColor: typeof n.textColor === "string" ? n.textColor : DEFAULT_TEXT_COLOR,
        z: Number(n.z) || i,
    }));

    const noteIds = new Set(notes.map((n) => n.id));
    const arrows: ArrowStyle[] = ["none", "one", "both"];
    const shapes: RopeShape[] = ["straight", "curved", "elbow"];
    const connectors: Connector[] = Array.isArray(ws.connectors)
        ? ws.connectors
                .map((c) => ({
                    id: String(c.id ?? crypto.randomUUID()),
                    from: String(c.from),
                    to: String(c.to),
                    arrow: arrows.includes(c.arrow as ArrowStyle) ? (c.arrow as ArrowStyle) : "one",
                    color: typeof c.color === "string" ? c.color : "#64748b",
                    shape: shapes.includes(c.shape as RopeShape) ? (c.shape as RopeShape) : "straight",
                    fromAnchor: parseAnchor(c.fromAnchor),
                    toAnchor: parseAnchor(c.toAnchor),
                    bend: parsePoint(c.bend),
                }))
                // drop ropes whose endpoints no longer exist
                .filter((c) => noteIds.has(c.from) && noteIds.has(c.to))
        : [];

    const v = ws.viewport;
    const viewport: Viewport = {
        panX: Number(v?.panX) || 0,
        panY: Number(v?.panY) || 0,
        zoom: Number(v?.zoom) || 1,
    };

    return {
        version: 1,
        app: "sticky-wall",
        savedAt: ws.savedAt ?? "",
        viewport,
        notes,
        connectors,
    };
}

/* ---- binary .stkn file format --------------------------------------------
   Layout: "STKN" magic (4 bytes) | format version (1 byte) |
           compression flag (1 byte: 0=raw, 1=gzip) | payload (UTF-8 JSON).   */
export const FILE_EXT = ".stkn";
const MAGIC = "STKN";
const FILE_VERSION = 1;

async function gzip(bytes: Uint8Array): Promise<Uint8Array> {
    const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("gzip"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
    const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Serialize a workspace into the binary .stkn byte layout. */
export async function encodeWorkspace(workspace: Workspace): Promise<Uint8Array> {
    const json = new TextEncoder().encode(JSON.stringify(workspace));
    const canGzip = typeof CompressionStream !== "undefined";
    const payload = canGzip ? await gzip(json) : json;

    const out = new Uint8Array(6 + payload.length);
    for (let i = 0; i < 4; i++) out[i] = MAGIC.charCodeAt(i);
    out[4] = FILE_VERSION;
    out[5] = canGzip ? 1 : 0;
    out.set(payload, 6);
    return out;
}

/** Parse the binary .stkn byte layout back into a workspace, or throw. */
export async function decodeWorkspace(bytes: Uint8Array): Promise<Workspace> {
    if (bytes.length < 6 || String.fromCharCode(...bytes.slice(0, 4)) !== MAGIC) {
        throw new Error("Not a Sticky Wall (.stkn) file.");
    }
    if (bytes[4] !== FILE_VERSION) {
        throw new Error(`Unsupported .stkn version: ${bytes[4]}.`);
    }
    const payload = bytes.slice(6);
    const json = bytes[5] === 1 ? await gunzip(payload) : payload;
    return parseWorkspace(JSON.parse(new TextDecoder().decode(json)));
}

/** Trigger a browser download of the workspace as a binary .stkn file. */
export async function downloadWorkspace(workspace: Workspace, filename = "sticky-wall" + FILE_EXT) {
    const bytes = await encodeWorkspace(workspace);
    const blob = new Blob([bytes as BlobPart], { type: "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
}

/** Open a file picker and resolve with the parsed workspace. */
export function openWorkspaceFile(): Promise<Workspace> {
    return new Promise((resolve, reject) => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = FILE_EXT;
        input.onchange = () => {
            const file = input.files?.[0];
            if (!file) return reject(new Error("No file selected."));
            const reader = new FileReader();
            reader.onload = async () => {
                try {
                    const bytes = new Uint8Array(reader.result as ArrayBuffer);
                    resolve(await decodeWorkspace(bytes));
                } catch (err) {
                    reject(err instanceof Error ? err : new Error("Failed to read file."));
                }
            };
            reader.onerror = () => reject(new Error("Failed to read file."));
            reader.readAsArrayBuffer(file);
        };
        input.click();
    });
}

export function saveLocal(workspace: Workspace) {
    try {
        localStorage.setItem(LOCAL_KEY, JSON.stringify(workspace));
    } catch {
        // storage full or unavailable — non-fatal
    }
}

export function loadLocal(): Workspace | null {
    try {
        const raw = localStorage.getItem(LOCAL_KEY);
        return raw ? parseWorkspace(JSON.parse(raw)) : null;
    } catch {
        return null;
    }
}
