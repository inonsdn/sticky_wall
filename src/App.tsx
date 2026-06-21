import { useCallback, useEffect, useRef, useState } from "react";
import StickyNote from "./StickyNote";
import type { Anchor, ArrowStyle, Connector, Note, RopeShape, Viewport } from "./types";
import { DEFAULT_TEXT_COLOR, NOTE_COLORS, ROPE_COLORS } from "./types";
import ColorPicker from "./ColorPicker";
import {
    buildWorkspace,
    downloadWorkspace,
    loadLocal,
    loadPresets,
    openWorkspaceFile,
    saveLocal,
    savePresets,
} from "./storage";

const NOTE_PRESETS_KEY = "sticky-wall:presets:note";
const TEXT_PRESETS_KEY = "sticky-wall:presets:text";
const DEFAULT_NOTE_PRESETS = [...NOTE_COLORS, ...ROPE_COLORS];
const DEFAULT_TEXT_PRESETS = ["#1f2937", "#ffffff", "#64748b", "#ef4444", "#2563eb", "#16a34a"];

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 3;
const ROPE_DEFAULT = "#64748b";
const ROPE_SEL = "#2563eb";

interface Pt {
    x: number;
    y: number;
}

/** Point where the segment toward (tx,ty) exits a note's rectangle. */
function edgePoint(cx: number, cy: number, hw: number, hh: number, tx: number, ty: number): Pt {
    const dx = tx - cx;
    const dy = ty - cy;
    if (dx === 0 && dy === 0) return { x: cx, y: cy };
    const sx = dx !== 0 ? hw / Math.abs(dx) : Infinity;
    const sy = dy !== 0 ? hh / Math.abs(dy) : Infinity;
    const s = Math.min(sx, sy);
    return { x: cx + dx * s, y: cy + dy * s };
}

/** World point of a normalized anchor on a note. */
function anchorPoint(n: Note, a: Anchor): Pt {
    return { x: n.x + a.x * n.w, y: n.y + a.y * n.h };
}

/** Turn a world point into a normalized anchor snapped to the note's nearest edge. */
function anchorFromPoint(n: Note, p: Pt): Anchor {
    let ax = Math.max(0, Math.min(1, (p.x - n.x) / n.w));
    let ay = Math.max(0, Math.min(1, (p.y - n.y) / n.h));
    const dl = ax;
    const dr = 1 - ax;
    const dt = ay;
    const db = 1 - ay;
    const m = Math.min(dl, dr, dt, db);
    if (m === dl) ax = 0;
    else if (m === dr) ax = 1;
    else if (m === dt) ay = 0;
    else ay = 1;
    return { x: ax, y: ay };
}

/** Quadratic control point so the curve passes through D at its midpoint. */
function quadControl(p1: Pt, p2: Pt, d: Pt): Pt {
    return { x: 2 * d.x - (p1.x + p2.x) / 2, y: 2 * d.y - (p1.y + p2.y) / 2 };
}

/** Default bow point for a fresh curved rope (perpendicular offset from midpoint). */
function defaultBend(p1: Pt, p2: Pt): Pt {
    const mx = (p1.x + p2.x) / 2;
    const my = (p1.y + p2.y) / 2;
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy) || 1;
    const off = Math.min(70, len * 0.25);
    return { x: mx + (-dy / len) * off, y: my + (dx / len) * off };
}

/** Build the SVG path data for a rope between two edge points. */
function ropePath(p1: Pt, p2: Pt, shape: RopeShape, d?: Pt): string {
    if (shape === "curved") {
        const through = d ?? defaultBend(p1, p2);
        const c = quadControl(p1, p2, through);
        return `M ${p1.x} ${p1.y} Q ${c.x} ${c.y} ${p2.x} ${p2.y}`;
    }
    if (shape === "elbow") {
        // Orthogonal route through the horizontal midpoint, with rounded corners.
        const midX = (p1.x + p2.x) / 2;
        const r = Math.min(20, Math.abs(p2.x - p1.x) / 2, Math.abs(p2.y - p1.y) / 2);
        if (r < 1) return `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y}`;
        const sgnY = Math.sign(p2.y - p1.y) || 1;
        const sgnX1 = Math.sign(midX - p1.x) || 1;
        const sgnX2 = Math.sign(p2.x - midX) || 1;
        return (
            `M ${p1.x} ${p1.y} ` +
            `L ${midX - sgnX1 * r} ${p1.y} ` +
            `Q ${midX} ${p1.y} ${midX} ${p1.y + sgnY * r} ` +
            `L ${midX} ${p2.y - sgnY * r} ` +
            `Q ${midX} ${p2.y} ${midX + sgnX2 * r} ${p2.y} ` +
            `L ${p2.x} ${p2.y}`
        );
    }
    return `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y}`;
}

export default function App() {
    const [notes, setNotes] = useState<Note[]>([]);
    const [connectors, setConnectors] = useState<Connector[]>([]);
    const [viewport, setViewport] = useState<Viewport>({ panX: 0, panY: 0, zoom: 1 });
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [selectedRope, setSelectedRope] = useState<string | null>(null);
    const [newColor, setNewColor] = useState<string>(NOTE_COLORS[0]);
    const [menuOpen, setMenuOpen] = useState(false);
    // Separate preset lists for fill/object colors vs. text colors.
    const [notePresets, setNotePresets] = useState<string[]>(() =>
        loadPresets(NOTE_PRESETS_KEY, DEFAULT_NOTE_PRESETS)
    );
    const [textPresets, setTextPresets] = useState<string[]>(() =>
        loadPresets(TEXT_PRESETS_KEY, DEFAULT_TEXT_PRESETS)
    );
    // In-progress rope being dragged: source note + current pointer in world space.
    const [pending, setPending] = useState<{ from: string; x: number; y: number } | null>(null);
    const surfaceRef = useRef<HTMLDivElement>(null);
    const zTop = useRef(1);

    // Restore autosave on first load.
    useEffect(() => {
        const ws = loadLocal();
        if (ws) {
            setNotes(ws.notes);
            setConnectors(ws.connectors);
            setViewport(ws.viewport);
            zTop.current = ws.notes.reduce((m, n) => Math.max(m, n.z), 1);
        }
    }, []);

    // Autosave to localStorage whenever state changes.
    useEffect(() => {
        saveLocal(buildWorkspace(notes, connectors, viewport));
    }, [notes, connectors, viewport]);

    // Persist each preset list (loaded lazily in useState above).
    useEffect(() => {
        savePresets(NOTE_PRESETS_KEY, notePresets);
    }, [notePresets]);
    useEffect(() => {
        savePresets(TEXT_PRESETS_KEY, textPresets);
    }, [textPresets]);

    const addNotePreset = useCallback((color: string) => {
        setNotePresets((ps) => (ps.includes(color) ? ps : [...ps, color]));
    }, []);
    const removeNotePreset = useCallback((color: string) => {
        setNotePresets((ps) => ps.filter((c) => c !== color));
    }, []);
    const addTextPreset = useCallback((color: string) => {
        setTextPresets((ps) => (ps.includes(color) ? ps : [...ps, color]));
    }, []);
    const removeTextPreset = useCallback((color: string) => {
        setTextPresets((ps) => ps.filter((c) => c !== color));
    }, []);

    // --- coordinate helpers ---------------------------------------------------
    const screenToWorld = useCallback(
        (sx: number, sy: number) => {
            const rect = surfaceRef.current?.getBoundingClientRect();
            const ox = sx - (rect?.left ?? 0);
            const oy = sy - (rect?.top ?? 0);
            return {
                x: (ox - viewport.panX) / viewport.zoom,
                y: (oy - viewport.panY) / viewport.zoom,
            };
        },
        [viewport]
    );

    const screenToWorldDelta = useCallback(
        (dx: number, dy: number) => ({ dx: dx / viewport.zoom, dy: dy / viewport.zoom }),
        [viewport.zoom]
    );

    // --- notes CRUD -----------------------------------------------------------
    const addNoteAt = useCallback(
        (worldX: number, worldY: number, color = newColor) => {
            const z = ++zTop.current;
            const note: Note = {
                id: crypto.randomUUID(),
                x: worldX - 100,
                y: worldY - 100,
                w: 200,
                h: 200,
                color,
                text: "",
                textColor: DEFAULT_TEXT_COLOR,
                z,
            };
            setNotes((ns) => [...ns, note]);
            setSelectedId(note.id);
            setSelectedRope(null);
        },
        [newColor]
    );

    const updateNote = useCallback((id: string, patch: Partial<Note>) => {
        setNotes((ns) => ns.map((n) => (n.id === id ? { ...n, ...patch } : n)));
    }, []);

    const deleteNote = useCallback((id: string) => {
        setNotes((ns) => ns.filter((n) => n.id !== id));
        // Remove any ropes attached to the deleted note.
        setConnectors((cs) => cs.filter((c) => c.from !== id && c.to !== id));
        setSelectedId((cur) => (cur === id ? null : cur));
    }, []);

    const selectNote = useCallback((id: string) => {
        setSelectedId(id);
        setSelectedRope(null);
        setNotes((ns) => {
            const z = ++zTop.current;
            return ns.map((n) => (n.id === id ? { ...n, z } : n));
        });
    }, []);

    // --- connectors (ropes) ---------------------------------------------------
    const setRopeArrow = useCallback((id: string, arrow: ArrowStyle) => {
        setConnectors((cs) => cs.map((c) => (c.id === id ? { ...c, arrow } : c)));
    }, []);

    const setRopeColor = useCallback((id: string, color: string) => {
        setConnectors((cs) => cs.map((c) => (c.id === id ? { ...c, color } : c)));
    }, []);

    const setRopeShape = useCallback((id: string, shape: RopeShape) => {
        setConnectors((cs) => cs.map((c) => (c.id === id ? { ...c, shape } : c)));
    }, []);

    const deleteRope = useCallback((id: string) => {
        setConnectors((cs) => cs.filter((c) => c.id !== id));
        setSelectedRope((cur) => (cur === id ? null : cur));
    }, []);

    // Drag a rope out of a note; drop on another note to connect them.
    const startConnect = useCallback(
        (fromId: string, _e: React.PointerEvent) => {
            const from = notes.find((n) => n.id === fromId);
            if (!from) return;
            setPending({ from: fromId, x: from.x + from.w / 2, y: from.y + from.h / 2 });

            function onMove(ev: PointerEvent) {
                const p = screenToWorld(ev.clientX, ev.clientY);
                setPending((cur) => (cur ? { ...cur, x: p.x, y: p.y } : cur));
            }
            function onUp(ev: PointerEvent) {
                window.removeEventListener("pointermove", onMove);
                window.removeEventListener("pointerup", onUp);
                const el = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null;
                const targetEl = el?.closest("[data-note-id]") as HTMLElement | null;
                const toId = targetEl?.getAttribute("data-note-id");
                if (toId && toId !== fromId) {
                    setConnectors((cs) => {
                        const exists = cs.some(
                            (c) =>
                                (c.from === fromId && c.to === toId) || (c.from === toId && c.to === fromId)
                        );
                        if (exists) return cs;
                        return [
                            ...cs,
                            {
                                id: crypto.randomUUID(),
                                from: fromId,
                                to: toId,
                                arrow: "one",
                                color: ROPE_DEFAULT,
                                shape: "straight",
                            },
                        ];
                    });
                }
                setPending(null);
            }
            window.addEventListener("pointermove", onMove);
            window.addEventListener("pointerup", onUp);
        },
        [notes, screenToWorld]
    );

    // --- pan & zoom -----------------------------------------------------------
    function onSurfacePointerDown(e: React.PointerEvent) {
        // Pan from empty surface or the world layer; notes/ropes stop propagation.
        setSelectedId(null);
        setSelectedRope(null);
        const startX = e.clientX;
        const startY = e.clientY;
        const origPanX = viewport.panX;
        const origPanY = viewport.panY;

        function onMove(ev: PointerEvent) {
            setViewport((v) => ({
                ...v,
                panX: origPanX + (ev.clientX - startX),
                panY: origPanY + (ev.clientY - startY),
            }));
        }
        function onUp() {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
        }
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
    }

    function onWheel(e: React.WheelEvent) {
        const rect = surfaceRef.current!.getBoundingClientRect();
        const cx = e.clientX - rect.left;
        const cy = e.clientY - rect.top;
        setViewport((v) => {
            const factor = Math.exp(-e.deltaY * 0.0015);
            const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom * factor));
            const k = zoom / v.zoom;
            return {
                zoom,
                panX: cx - (cx - v.panX) * k,
                panY: cy - (cy - v.panY) * k,
            };
        });
    }

    function onSurfaceDoubleClick(e: React.MouseEvent) {
        const t = e.target as HTMLElement;
        if (t !== surfaceRef.current && !t.classList.contains("world")) return;
        const { x, y } = screenToWorld(e.clientX, e.clientY);
        addNoteAt(x, y);
    }

    // --- toolbar actions ------------------------------------------------------
    function addCentered() {
        const rect = surfaceRef.current!.getBoundingClientRect();
        const { x, y } = screenToWorld(rect.left + rect.width / 2, rect.top + rect.height / 2);
        addNoteAt(x, y);
    }

    async function onSave() {
        try {
            await downloadWorkspace(buildWorkspace(notes, connectors, viewport));
        } catch (err) {
            alert((err as Error).message);
        }
    }

    async function onOpen() {
        try {
            const ws = await openWorkspaceFile();
            setNotes(ws.notes);
            setConnectors(ws.connectors);
            setViewport(ws.viewport);
            zTop.current = ws.notes.reduce((m, n) => Math.max(m, n.z), 1);
            setSelectedId(null);
            setSelectedRope(null);
        } catch (err) {
            alert((err as Error).message);
        }
    }

    // Delete key removes the selected note or rope.
    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            if (e.key !== "Delete" && e.key !== "Backspace") return;
            const active = document.activeElement;
            if (active && (active.tagName === "TEXTAREA" || active.tagName === "INPUT")) return;
            if (selectedRope) deleteRope(selectedRope);
            else if (selectedId) deleteNote(selectedId);
        }
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [selectedId, selectedRope, deleteNote, deleteRope]);

    // --- rope geometry --------------------------------------------------------
    const noteById = new Map(notes.map((n) => [n.id, n]));
    const ropeGeometry = connectors
        .map((c) => {
            const a = noteById.get(c.from);
            const b = noteById.get(c.to);
            if (!a || !b) return null;
            const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
            const bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
            // Fixed anchors if set, otherwise aim at the other endpoint.
            const fromFixed = c.fromAnchor ? anchorPoint(a, c.fromAnchor) : null;
            const toFixed = c.toAnchor ? anchorPoint(b, c.toAnchor) : null;
            const p1 =
                fromFixed ??
                edgePoint(ac.x, ac.y, a.w / 2, a.h / 2, (toFixed ?? bc).x, (toFixed ?? bc).y);
            const p2 =
                toFixed ??
                edgePoint(bc.x, bc.y, b.w / 2, b.h / 2, (fromFixed ?? ac).x, (fromFixed ?? ac).y);
            // The point the curve passes through (drag handle for curved ropes).
            const bend = c.shape === "curved" ? c.bend ?? defaultBend(p1, p2) : null;
            const d = ropePath(p1, p2, c.shape, bend ?? undefined);
            const mid = bend ?? { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
            return { c, p1, p2, d, bend, mid };
        })
        .filter((g): g is NonNullable<typeof g> => g !== null);

    const selectedGeo = ropeGeometry.find((g) => g.c.id === selectedRope);

    // --- rope handle dragging -------------------------------------------------
    function dragAnchor(connId: string, which: "from" | "to", e: React.PointerEvent) {
        e.stopPropagation();
        function onMove(ev: PointerEvent) {
            const p = screenToWorld(ev.clientX, ev.clientY);
            setConnectors((cs) =>
                cs.map((c) => {
                    if (c.id !== connId) return c;
                    const note = noteById.get(which === "from" ? c.from : c.to);
                    if (!note) return c;
                    const anchor = anchorFromPoint(note, p);
                    return which === "from" ? { ...c, fromAnchor: anchor } : { ...c, toAnchor: anchor };
                })
            );
        }
        function onUp() {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
        }
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
    }

    function dragBend(connId: string, e: React.PointerEvent) {
        e.stopPropagation();
        function onMove(ev: PointerEvent) {
            const p = screenToWorld(ev.clientX, ev.clientY);
            setConnectors((cs) => cs.map((c) => (c.id === connId ? { ...c, bend: p } : c)));
        }
        function onUp() {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
        }
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
    }

    return (
        <div className="app">
            <div className="toolbar">
                <button
                    className="hamburger"
                    title="Menu"
                    aria-label="Menu"
                    onClick={() => setMenuOpen((o) => !o)}
                >
                    <span />
                    <span />
                    <span />
                </button>
                <span className="brand">🗒️ Sticky Wall</span>
                <div className="spacer" />
                <button onClick={onOpen}>Open…</button>
                <button onClick={onSave}>Save</button>
            </div>

            {menuOpen && (
                <>
                    <div className="menu-backdrop" onClick={() => setMenuOpen(false)} />
                    <div className="menu" onPointerDown={(e) => e.stopPropagation()}>
                        <button
                            className="menu__item"
                            onClick={() => {
                                addCentered();
                                setMenuOpen(false);
                            }}
                        >
                            ＋ Add note
                        </button>

                        <div className="menu__sep" />

                        <div className="menu__label">New note color</div>
                        <ColorPicker
                            value={newColor}
                            onPick={setNewColor}
                            presets={notePresets}
                            onAddPreset={addNotePreset}
                            onRemovePreset={removeNotePreset}
                        />

                        <div className="menu__sep" />

                        <div className="menu__zoom">Zoom {Math.round(viewport.zoom * 100)}%</div>
                    </div>
                </>
            )}

            <div
                ref={surfaceRef}
                className="surface"
                onPointerDown={onSurfacePointerDown}
                onDoubleClick={onSurfaceDoubleClick}
                onWheel={onWheel}
                style={{
                    backgroundSize: `${24 * viewport.zoom}px ${24 * viewport.zoom}px`,
                    backgroundPosition: `${viewport.panX}px ${viewport.panY}px`,
                }}
            >
                {/* Ropes render in a full-size SVG beneath the notes; the inner group
                        carries the same world transform so line coords stay in world space. */}
                <svg className="ropes">
                    <g
                        transform={`translate(${viewport.panX} ${viewport.panY}) scale(${viewport.zoom})`}
                    >
                        <defs>
                            {/* Single arrowhead; orient="auto-start-reverse" makes the start
                                    marker point outward, and context-stroke matches the rope color. */}
                            <marker
                                id="rope-arrow"
                                viewBox="0 0 10 10"
                                refX="8"
                                refY="5"
                                markerWidth="7"
                                markerHeight="7"
                                orient="auto-start-reverse"
                            >
                                <path d="M 0 0 L 10 5 L 0 10 z" fill="context-stroke" />
                            </marker>
                        </defs>

                        {ropeGeometry.map(({ c, d }) => {
                            const sel = c.id === selectedRope;
                            return (
                                <g key={c.id}>
                                    {sel && (
                                        <path
                                            d={d}
                                            fill="none"
                                            stroke={ROPE_SEL}
                                            strokeOpacity={0.3}
                                            strokeWidth={9}
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            pointerEvents="none"
                                        />
                                    )}
                                    {/* Wide invisible hit area for easier clicking. */}
                                    <path
                                        className="rope-hit"
                                        d={d}
                                        fill="none"
                                        stroke="transparent"
                                        strokeWidth={16}
                                        onPointerDown={(e) => {
                                            e.stopPropagation();
                                            setSelectedRope(c.id);
                                            setSelectedId(null);
                                        }}
                                    />
                                    <path
                                        d={d}
                                        fill="none"
                                        stroke={c.color}
                                        strokeWidth={2}
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        pointerEvents="none"
                                        markerStart={c.arrow === "both" ? "url(#rope-arrow)" : undefined}
                                        markerEnd={
                                            c.arrow === "one" || c.arrow === "both"
                                                ? "url(#rope-arrow)"
                                                : undefined
                                        }
                                    />
                                </g>
                            );
                        })}

                        {/* Drag handles for the selected rope: two endpoints + a curve bend. */}
                        {selectedGeo &&
                            (() => {
                                const r = 6 / viewport.zoom;
                                const sw = 1.5 / viewport.zoom;
                                const { p1, p2, bend, c } = selectedGeo;
                                return (
                                    <g>
                                        {bend && (
                                            <circle
                                                className="rope-handle"
                                                cx={bend.x}
                                                cy={bend.y}
                                                r={r}
                                                fill="#fff"
                                                stroke={ROPE_SEL}
                                                strokeWidth={sw}
                                                onPointerDown={(e) => dragBend(c.id, e)}
                                            />
                                        )}
                                        <circle
                                            className="rope-handle"
                                            cx={p1.x}
                                            cy={p1.y}
                                            r={r}
                                            fill={ROPE_SEL}
                                            stroke="#fff"
                                            strokeWidth={sw}
                                            onPointerDown={(e) => dragAnchor(c.id, "from", e)}
                                        />
                                        <circle
                                            className="rope-handle"
                                            cx={p2.x}
                                            cy={p2.y}
                                            r={r}
                                            fill={ROPE_SEL}
                                            stroke="#fff"
                                            strokeWidth={sw}
                                            onPointerDown={(e) => dragAnchor(c.id, "to", e)}
                                        />
                                    </g>
                                );
                            })()}

                        {pending &&
                            (() => {
                                const a = noteById.get(pending.from);
                                if (!a) return null;
                                const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
                                const p1 = edgePoint(ac.x, ac.y, a.w / 2, a.h / 2, pending.x, pending.y);
                                return (
                                    <line
                                        x1={p1.x}
                                        y1={p1.y}
                                        x2={pending.x}
                                        y2={pending.y}
                                        stroke={ROPE_SEL}
                                        strokeWidth={2}
                                        strokeDasharray="6 5"
                                        pointerEvents="none"
                                    />
                                );
                            })()}
                    </g>
                </svg>

                <div
                    className="world"
                    style={{
                        transform: `translate(${viewport.panX}px, ${viewport.panY}px) scale(${viewport.zoom})`,
                    }}
                >
                    {notes.map((n) => (
                        <StickyNote
                            key={n.id}
                            note={n}
                            zoom={viewport.zoom}
                            selected={n.id === selectedId}
                            onSelect={selectNote}
                            onChange={updateNote}
                            onDelete={deleteNote}
                            screenToWorldDelta={screenToWorldDelta}
                            onStartConnect={startConnect}
                            notePresets={notePresets}
                            onAddNotePreset={addNotePreset}
                            onRemoveNotePreset={removeNotePreset}
                            textPresets={textPresets}
                            onAddTextPreset={addTextPreset}
                            onRemoveTextPreset={removeTextPreset}
                        />
                    ))}
                </div>

                {/* Contextual rope toolbar, positioned in screen space at the rope midpoint. */}
                {selectedGeo && (
                    <div
                        className="rope-bar"
                        style={{
                            left: selectedGeo.mid.x * viewport.zoom + viewport.panX,
                            top: selectedGeo.mid.y * viewport.zoom + viewport.panY - 52,
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                    >
                        {(
                            [
                                ["none", "—", "No arrow"],
                                ["one", "→", "One arrow"],
                                ["both", "↔", "Two-side arrow"],
                            ] as [ArrowStyle, string, string][]
                        ).map(([style, glyph, label]) => (
                            <button
                                key={style}
                                className={
                                    "rope-bar__btn" +
                                    (selectedGeo.c.arrow === style ? " rope-bar__btn--active" : "")
                                }
                                title={label}
                                onClick={() => setRopeArrow(selectedGeo.c.id, style)}
                            >
                                {glyph}
                            </button>
                        ))}

                        <span className="rope-bar__sep" />

                        {(
                            [
                                ["straight", "M2 11 L22 11", "Straight"],
                                ["curved", "M2 16 C8 16 16 6 22 6", "Curved"],
                                ["elbow", "M2 4 L12 4 L12 18 L22 18", "Elbow"],
                            ] as [RopeShape, string, string][]
                        ).map(([shape, d, label]) => (
                            <button
                                key={shape}
                                className={
                                    "rope-bar__btn" +
                                    (selectedGeo.c.shape === shape ? " rope-bar__btn--active" : "")
                                }
                                title={label}
                                onClick={() => setRopeShape(selectedGeo.c.id, shape)}
                            >
                                <svg width="20" height="16" viewBox="0 0 24 22" fill="none">
                                    <path d={d} stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
                                </svg>
                            </button>
                        ))}

                        <span className="rope-bar__sep" />

                        <ColorPicker
                            value={selectedGeo.c.color}
                            onPick={(col) => setRopeColor(selectedGeo.c.id, col)}
                            presets={notePresets}
                            onAddPreset={addNotePreset}
                            onRemovePreset={removeNotePreset}
                        />

                        <span className="rope-bar__sep" />

                        <button
                            className="rope-bar__btn rope-bar__btn--del"
                            title="Delete rope"
                            onClick={() => deleteRope(selectedGeo.c.id)}
                        >
                            🗑
                        </button>
                    </div>
                )}

                {notes.length === 0 && (
                    <div className="empty-hint">
                        Double-click anywhere to add a sticky note · drag to pan · scroll to zoom
                    </div>
                )}
            </div>
        </div>
    );
}
