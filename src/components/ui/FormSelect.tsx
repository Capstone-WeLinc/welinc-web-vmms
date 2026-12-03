import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown } from "lucide-react";
import { createPortal } from "react-dom";
import { useFilterPanelPosition } from "./filterPanelPosition";
import { moveTabOutOfPopover } from "./dropdownFocus";

export interface FormSelectOption {
  value: string;
  label: string;
}

interface FormSelectProps {
  id: string;
  value: string;
  options: FormSelectOption[];
  onChange: (value: string) => void;
  placeholder: string;
  required?: boolean;
}

export default function FormSelect({
  id,
  value,
  options,
  onChange,
  placeholder,
  required = false,
}: FormSelectProps) {
  const [open, setOpen] = useState(false);
  const generatedId = useId().replace(/:/g, "");
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = options.findIndex((option) => option.value === value);
  const selectedOption = selectedIndex < 0 ? undefined : options[selectedIndex];
  const listboxId = `${generatedId}-options`;
  const { position, preparePosition } = useFilterPanelPosition(open, triggerRef, panelRef);

  useEffect(() => {
    if (open) optionRefs.current[selectedIndex >= 0 ? selectedIndex : 0]?.focus();
  }, [open, selectedIndex]);

  useEffect(() => {
    if (!open) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !panelRef.current?.contains(target)) setOpen(false);
    };
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  const handleOptionKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const currentIndex = optionRefs.current.indexOf(document.activeElement as HTMLButtonElement);
    let nextIndex: number | null = null;
    if (event.key === "ArrowDown") nextIndex = Math.min(currentIndex + 1, options.length - 1);
    if (event.key === "ArrowUp") nextIndex = Math.max(currentIndex - 1, 0);
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = options.length - 1;
    if (nextIndex !== null) {
      event.preventDefault();
      optionRefs.current[nextIndex]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    }
  };

  return (
    <div
      ref={rootRef}
      className="relative"
    >
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-required={required || undefined}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (!open) preparePosition();
            setOpen(true);
          }
        }}
        className={`flex h-12 w-full items-center justify-between gap-3 rounded-xl border bg-white px-4 text-left text-sm outline-none transition focus-visible:border-[#070b45] focus-visible:ring-2 focus-visible:ring-[#070b45]/10 ${open ? "border-[#070b45] shadow-[0_0_0_3px_rgba(7,11,69,0.08)]" : "border-[#c8ced8] hover:border-[#9aa8bc]"}`}
      >
        <span className={selectedOption ? "font-medium text-[#141827]" : "font-medium text-[#64748b]"}>
          {selectedOption?.label ?? placeholder}
        </span>
        <ChevronDown aria-hidden="true" className={`h-4 w-4 shrink-0 text-[#64748b] transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && typeof document !== "undefined" && createPortal(
        <div
          ref={panelRef}
          id={listboxId}
          role="listbox"
          aria-labelledby={id}
          onKeyDown={handleOptionKeyDown}
          onKeyDownCapture={(event) => {
            if (moveTabOutOfPopover(event, triggerRef.current, panelRef.current)) setOpen(false);
          }}
          className="fixed z-[90] w-[min(430px,92vw)] overflow-y-auto rounded-xl border border-[#d8deea] bg-white p-1.5 shadow-[0_12px_32px_rgba(15,23,42,0.16)]"
          style={{
            top: position?.top ?? 0,
            left: position?.left ?? 0,
            maxHeight: position?.maxHeight ?? 320,
            visibility: position ? "visible" : "hidden",
          }}
        >
          {options.length > 0 ? options.map((option, index) => {
            const selected = option.value === value;
            return (
              <button
                key={option.value}
                ref={(element) => { optionRefs.current[index] = element; }}
                type="button"
                role="option"
                aria-selected={selected}
                tabIndex={-1}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
                className={`flex min-h-10 w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#070b45]/30 ${selected ? "bg-[#eef2ff] font-semibold text-[#070b45]" : "text-[#263247] hover:bg-[#f1f4fb]"}`}
              >
                <span>{option.label}</span>
                {selected && <Check aria-hidden="true" className="h-4 w-4 shrink-0" />}
              </button>
            );
          }) : (
            <p className="px-3 py-2 text-sm text-[#64748b]">No options available</p>
          )}
        </div>,
        document.body,
      )}
    </div>
  );
}
