import "./compact-controls.css";

/**
 * Native select sized for the compact table controls. The visible text follows
 * the control type (13px); the select itself lies on top, transparent, with
 * 16px, because iOS zooms the page when a field with smaller text gets focus.
 */
export function CompactSelect<V extends string>({
  value,
  options,
  onChange,
}: {
  value: V;
  options: readonly (readonly [value: V, label: string])[];
  onChange: (value: V) => void;
}) {
  return (
    <span className="bb-compact-select">
      <span aria-hidden="true">
        {options.find(([key]) => key === value)?.[1]}
      </span>
      <select
        value={value}
        onChange={(e) => onChange(e.currentTarget.value as V)}
      >
        {options.map(([key, label]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </select>
    </span>
  );
}
