import { useId } from "react";

interface Option<Id extends string> {
  readonly id: Id;
  readonly name: string;
  readonly description?: string;
}

/** One choice out of a few, as a row of radios with the chosen one's line underneath. */
export function Choice<Id extends string>({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string;
  options: readonly Option<Id>[];
  value: Id | undefined;
  onChange: (id: Id) => void;
}) {
  const noteId = useId();
  const described = options.some((option) => option.description);
  return (
    <fieldset
      className="role-choice"
      role="radiogroup"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      <legend>{legend}</legend>
      {options.map(({ id, name }, index) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          aria-describedby={described && value === id ? noteId : undefined}
          tabIndex={value === id ? 0 : -1}
          className={value === id ? "selected" : ""}
          onClick={() => onChange(id)}
          onKeyDown={(event) => {
            const step = ["ArrowRight", "ArrowDown"].includes(event.key)
              ? 1
              : ["ArrowLeft", "ArrowUp"].includes(event.key)
                ? -1
                : 0;
            if (!step) return;
            event.preventDefault();
            const next = (index + step + options.length) % options.length;
            onChange(options[next]!.id);
            const radios =
              event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="radio"]');
            radios?.[next]?.focus();
          }}
        >
          {name}
        </button>
      ))}
      {described && (
        // Every line holds its place, so choosing another never moves the buttons below.
        <p className="choice-line">
          {options.map(({ id, description }) => (
            <span
              key={id}
              id={value === id ? noteId : undefined}
              className={value === id ? "current" : ""}
            >
              {description}
            </span>
          ))}
        </p>
      )}
    </fieldset>
  );
}
