export interface Note {
    id: string;
    /** World-space coordinates (independent of pan/zoom). */
    x: number;
    y: number;
    w: number;
    h: number;
    color: string;
    text: string;
    /** Text/ink color. */
    textColor: string;
    /** z-order: higher renders on top. */
    z: number;
}

export const DEFAULT_TEXT_COLOR = "#1f2937";

export type ArrowStyle = "none" | "one" | "both";
export type RopeShape = "straight" | "curved" | "elbow";

/** A point on a note, normalized to 0..1 within the note's box. */
export interface Anchor {
    x: number;
    y: number;
}

export interface Connector {
    id: string;
    /** Note ids this rope connects. */
    from: string;
    to: string;
    arrow: ArrowStyle;
    color: string;
    shape: RopeShape;
    /** Fixed attach point on each note; null = auto (aim at the other note). */
    fromAnchor?: Anchor | null;
    toAnchor?: Anchor | null;
    /** World-space point the curve is dragged through (curved shape only). */
    bend?: { x: number; y: number } | null;
}

export const ROPE_COLORS = [
    "#64748b", // slate
    "#111827", // black
    "#ef4444", // red
    "#2563eb", // blue
    "#16a34a", // green
    "#f59e0b", // amber
] as const;

export interface Viewport {
    /** Screen-space offset of the world origin. */
    panX: number;
    panY: number;
    zoom: number;
}

/** Serialized workspace file format. Bump version on breaking changes. */
export interface Workspace {
    version: 1;
    app: "sticky-wall";
    savedAt: string;
    viewport: Viewport;
    notes: Note[];
    connectors: Connector[];
}

export const NOTE_COLORS = [
    "#FFE066", // yellow
    "#FF9F9F", // pink/red
    "#9FE6A0", // green
    "#9FD3FF", // blue
    "#D6A0FF", // purple
    "#FFC499", // orange
    "#FFFFFF", // white
] as const;
