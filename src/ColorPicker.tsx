import { useEffect, useRef } from "react";

interface Props {
    value: string;
    onPick: (color: string) => void;
    presets: string[];
    onAddPreset: (color: string) => void;
    onRemovePreset: (color: string) => void;
}

/** Preset swatches + a "+" dot that opens the color wheel to add a new color. */
export default function ColorPicker({
    value,
    onPick,
    presets,
    onAddPreset,
    onRemovePreset,
}: Props) {
    const inputRef = useRef<HTMLInputElement>(null);
    const norm = /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#ffffff";
    // Keep the latest callbacks available to the native listeners below.
    const pickRef = useRef(onPick);
    const addRef = useRef(onAddPreset);
    pickRef.current = onPick;
    addRef.current = onAddPreset;

    // The native "input" event fires live while dragging in the wheel (preview);
    // the native "change" event fires only when the wheel closes (then we save).
    useEffect(() => {
        const el = inputRef.current;
        if (!el) return;
        const onInput = () => pickRef.current(el.value);
        const onChange = () => addRef.current(el.value);
        el.addEventListener("input", onInput);
        el.addEventListener("change", onChange);
        return () => {
            el.removeEventListener("input", onInput);
            el.removeEventListener("change", onChange);
        };
    }, []);

    // Keep the (uncontrolled) input's value in sync with the current color.
    useEffect(() => {
        if (inputRef.current) inputRef.current.value = norm;
    }, [norm]);

    return (
        <div className="cpick" onPointerDown={(e) => e.stopPropagation()}>
            <div className="cpick__swatches">
                {presets.map((c) => (
                    <span key={c} className="cpick__wrap">
                        <button
                            type="button"
                            className={"swatch" + (c === value ? " swatch--active" : "")}
                            style={{ background: c }}
                            title={c}
                            onClick={() => onPick(c)}
                        />
                        <button
                            type="button"
                            className="cpick__rm"
                            title="Remove preset"
                            onClick={() => onRemovePreset(c)}
                        >
                            ×
                        </button>
                    </span>
                ))}

                <label className="cpick__add-dot" title="Pick a color">
                    <input ref={inputRef} type="color" defaultValue={norm} />
                    <span className="cpick__add-icon">+</span>
                </label>
            </div>
        </div>
    );
}
