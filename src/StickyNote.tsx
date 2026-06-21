import { useEffect, useRef, useState } from "react";
import type { Note } from "./types";
import ColorPicker from "./ColorPicker";

interface Props {
    note: Note;
    zoom: number;
    selected: boolean;
    onSelect: (id: string) => void;
    onChange: (id: string, patch: Partial<Note>) => void;
    onDelete: (id: string) => void;
    /** Convert a screen-space delta into a world-space delta. */
    screenToWorldDelta: (dx: number, dy: number) => { dx: number; dy: number };
    /** Begin dragging a rope out from this note. */
    onStartConnect: (id: string, e: React.PointerEvent) => void;
    notePresets: string[];
    onAddNotePreset: (color: string) => void;
    onRemoveNotePreset: (color: string) => void;
    textPresets: string[];
    onAddTextPreset: (color: string) => void;
    onRemoveTextPreset: (color: string) => void;
}

export default function StickyNote({
    note,
    zoom,
    selected,
    onSelect,
    onChange,
    onDelete,
    screenToWorldDelta,
    onStartConnect,
    notePresets,
    onAddNotePreset,
    onRemoveNotePreset,
    textPresets,
    onAddTextPreset,
    onRemoveTextPreset,
}: Props) {
    const [editing, setEditing] = useState(false);
    const [showColors, setShowColors] = useState(false);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const paletteRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (editing) textareaRef.current?.focus();
    }, [editing]);

    // Close the color palette when clicking anywhere outside it.
    useEffect(() => {
        if (!showColors) return;
        function onDocDown(e: PointerEvent) {
            if (paletteRef.current && !paletteRef.current.contains(e.target as Node)) {
                setShowColors(false);
            }
        }
        document.addEventListener("pointerdown", onDocDown);
        return () => document.removeEventListener("pointerdown", onDocDown);
    }, [showColors]);

    // Drag the note body to move it.
    function onDragHandlePointerDown(e: React.PointerEvent) {
        if (editing) return;
        e.stopPropagation();
        onSelect(note.id);
        const startX = e.clientX;
        const startY = e.clientY;
        const origX = note.x;
        const origY = note.y;

        function onMove(ev: PointerEvent) {
            const { dx, dy } = screenToWorldDelta(ev.clientX - startX, ev.clientY - startY);
            onChange(note.id, { x: origX + dx, y: origY + dy });
        }
        function onUp() {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
        }
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
    }

    // Drag the bottom-right corner to resize.
    function onResizePointerDown(e: React.PointerEvent) {
        e.stopPropagation();
        onSelect(note.id);
        const startX = e.clientX;
        const startY = e.clientY;
        const origW = note.w;
        const origH = note.h;

        function onMove(ev: PointerEvent) {
            const { dx, dy } = screenToWorldDelta(ev.clientX - startX, ev.clientY - startY);
            onChange(note.id, {
                w: Math.max(120, origW + dx),
                h: Math.max(100, origH + dy),
            });
        }
        function onUp() {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
        }
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
    }

    return (
        <div
            className={"note" + (selected ? " note--selected" : "")}
            data-note-id={note.id}
            style={{
                left: note.x,
                top: note.y,
                width: note.w,
                height: note.h,
                background: note.color,
                zIndex: note.z,
            }}
            onPointerDown={() => onSelect(note.id)}
            onDoubleClick={(e) => {
                e.stopPropagation();
                setEditing(true);
            }}
        >
            <div className="note__bar" onPointerDown={onDragHandlePointerDown}>
                <button
                    className="note__pin"
                    title="Change color"
                    onClick={(e) => {
                        e.stopPropagation();
                        setShowColors((s) => !s);
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                >
                    <svg width="18" height="18" viewBox="0 0 24 24">
                        <path
                            d="M9 2.5h6a1 1 0 0 1 .3 1.95l-1.3.43.7 6.12 2.3 2.5a1 1 0 0 1-.74 1.67H12.9v4.4a.9.9 0 0 1-1.8 0v-4.4H7.74A1 1 0 0 1 7 13.5l2.3-2.5.7-6.12-1.3-.43A1 1 0 0 1 9 2.5z"
                            fill={note.color}
                            stroke="rgba(0,0,0,0.45)"
                            strokeWidth="1"
                            strokeLinejoin="round"
                        />
                    </svg>
                </button>
                <div className="note__bar-right">
                <button
                    className="note__link"
                    title="Drag to connect a rope to another note"
                    onPointerDown={(e) => {
                        e.stopPropagation();
                        onStartConnect(note.id, e);
                    }}
                    onClick={(e) => e.stopPropagation()}
                >
                    🔗
                </button>
                <button
                    className="note__del"
                    title="Delete note"
                    onClick={(e) => {
                        e.stopPropagation();
                        onDelete(note.id);
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                >
                    ×
                </button>
                </div>
            </div>

            {showColors && (
                <div
                    ref={paletteRef}
                    className="note__palette"
                    onPointerDown={(e) => e.stopPropagation()}
                >
                    <div className="note__palette-row">
                        <span className="note__palette-label">Fill</span>
                        <ColorPicker
                            value={note.color}
                            onPick={(c) => onChange(note.id, { color: c })}
                            presets={notePresets}
                            onAddPreset={onAddNotePreset}
                            onRemovePreset={onRemoveNotePreset}
                        />
                    </div>
                    <div className="note__palette-row">
                        <span className="note__palette-label">Text</span>
                        <ColorPicker
                            value={note.textColor}
                            onPick={(c) => onChange(note.id, { textColor: c })}
                            presets={textPresets}
                            onAddPreset={onAddTextPreset}
                            onRemovePreset={onRemoveTextPreset}
                        />
                    </div>
                </div>
            )}

            {editing ? (
                <textarea
                    ref={textareaRef}
                    className="note__text"
                    value={note.text}
                    style={{ color: note.textColor }}
                    onChange={(e) => onChange(note.id, { text: e.target.value })}
                    onBlur={() => setEditing(false)}
                    onPointerDown={(e) => e.stopPropagation()}
                    placeholder="Type a note…"
                />
            ) : (
                <div className="note__text note__text--view" style={{ color: note.textColor }}>
                    {note.text || <span className="note__hint">Double-click to edit</span>}
                </div>
            )}

            <div
                className="note__resize"
                title="Resize"
                onPointerDown={onResizePointerDown}
                style={{ width: 16 / zoom + "px", height: 16 / zoom + "px" }}
            />
        </div>
    );
}
