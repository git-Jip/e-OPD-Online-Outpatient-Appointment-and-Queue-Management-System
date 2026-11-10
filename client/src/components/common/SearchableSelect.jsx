import { Children, isValidElement, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

function optionText(children) {
  return Children.toArray(children).map((child) => isValidElement(child)
    ? optionText(child.props.children) : String(child ?? "")).join("");
}

function collectOptions(children, group = "", groupDisabled = false) {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement(child)) return [];
    if (child.type === "option") {
      const label = child.props.label ?? optionText(child.props.children);
      return [{ value: String(child.props.value ?? label), label, group,
        disabled: groupDisabled || Boolean(child.props.disabled), hidden: Boolean(child.props.hidden) }];
    }
    return collectOptions(child.props.children, child.type === "optgroup" ? child.props.label : group,
      groupDisabled || (child.type === "optgroup" && Boolean(child.props.disabled)));
  });
}

const searchableText = (value) => value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();

export function SearchableSelect({ children, value, defaultValue, onChange, onFocus, onBlur, onInvalid,
  name, id, className = "aesthetic-input", disabled, required, ref: forwardedRef, style, ...inputProps }) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const listId = `${inputId}-options`;
  const inputRef = useRef(null);
  const nativeRef = useRef(null);
  const wrapperRef = useRef(null);
  const popupRef = useRef(null);
  const options = useMemo(() => collectOptions(children), [children]);
  const isSearchable = options.filter((option) => !option.hidden).length >= 5;
  const [uncontrolledValue, setUncontrolledValue] = useState(() => String(defaultValue ?? options[0]?.value ?? ""));
  const selectedValue = String(value ?? uncontrolledValue);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeValue, setActiveValue] = useState(null);
  const [position, setPosition] = useState(null);
  const [validationError, setValidationError] = useState("");
  const selected = options.find((option) => option.value === selectedValue);
  const searchQuery = isSearchable ? searchableText(query.trim()) : "";
  const matches = options.filter((option) => !option.hidden && searchableText(option.label).includes(searchQuery));
  const enabledOptions = matches.filter((option) => !option.disabled);
  const activeOption = enabledOptions.find((option) => option.value === activeValue) ?? enabledOptions[0];
  const activeIndex = activeOption ? matches.indexOf(activeOption) : -1;
  const activeId = activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined;
  const isDisabled = () => disabled || inputRef.current?.matches(":disabled");

  useEffect(() => {
    if (!isSearchable) setQuery("");
  }, [isSearchable]);

  useLayoutEffect(() => {
    nativeRef.current?.setCustomValidity(!selected && selectedValue ? "Choose an available option." : "");
  }, [selected, selectedValue]);

  useLayoutEffect(() => {
    if (open && (disabled || inputRef.current?.matches(":disabled"))) setOpen(false);
  }, [open, disabled, children]);

  useLayoutEffect(() => {
    if (!open) return undefined;
    function reposition() {
      const bounds = inputRef.current?.getBoundingClientRect();
      if (!bounds) return;
      const viewport = window.visualViewport;
      const viewportBottom = (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight);
      const below = viewportBottom - bounds.bottom - 8;
      const above = bounds.top - (viewport?.offsetTop ?? 0) - 8;
      const placeBelow = below >= 160 || below >= above;
      const width = Math.min(bounds.width, window.innerWidth - 16);
      setPosition({ position: "fixed", width,
        left: Math.max(8, Math.min(bounds.left, window.innerWidth - width - 8)),
        ...(placeBelow ? { top: bounds.bottom + 4 } : { bottom: window.innerHeight - bounds.top + 4 }),
        maxHeight: Math.max(48, Math.min(280, placeBelow ? below : above)), zIndex: 120 });
    }
    reposition();
    window.addEventListener("resize", reposition);
    window.visualViewport?.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      window.removeEventListener("resize", reposition);
      window.visualViewport?.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [open]);

  useEffect(() => {
    if (open && activeId) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [open, activeId]);

  useEffect(() => {
    if (!open) return undefined;
    function outside(event) {
      if (!wrapperRef.current?.contains(event.target) && !popupRef.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [open]);

  function openOptions() {
    if (isDisabled()) return;
    setQuery("");
    setActiveValue(selectedValue);
    setOpen(true);
  }

  function choose(option) {
    if (!option || option.disabled || isDisabled()) return;
    nativeRef.current.value = option.value;
    nativeRef.current.dispatchEvent(new Event("change", { bubbles: true }));
    setOpen(false);
    setQuery("");
  }

  function handleKeyDown(event) {
    inputProps.onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      if (!open) { openOptions(); return; }
      const index = enabledOptions.findIndex((option) => option.value === activeOption?.value);
      setActiveValue(enabledOptions[(index + direction + enabledOptions.length) % enabledOptions.length]?.value ?? null);
    } else if (open && event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      choose(activeOption);
    } else if (!isSearchable && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      event.stopPropagation();
      if (open) choose(activeOption);
      else openOptions();
    } else if (open && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      setQuery("");
    } else if (event.key === "Tab") {
      setOpen(false);
      setQuery("");
    }
  }

  return <div ref={wrapperRef} data-searchable-select className="relative min-w-0">
    <input {...inputProps} ref={inputRef} id={inputId} type="text" role="combobox"
      disabled={disabled} aria-required={required || undefined} autoComplete="off"
      readOnly={!isSearchable}
      aria-expanded={open} aria-controls={open ? listId : undefined} aria-autocomplete={isSearchable ? "list" : "none"}
      aria-activedescendant={open ? activeId : undefined} aria-invalid={validationError ? "true" : inputProps["aria-invalid"]}
      aria-describedby={validationError ? `${inputId}-error` : inputProps["aria-describedby"]}
      data-value={selectedValue} value={open && isSearchable ? query : selected?.label ?? ""}
      placeholder={open && isSearchable ? "Type to search..." : inputProps.placeholder ?? "Select an option"}
      className={`${className} searchable-select-input${isSearchable ? "" : " cursor-pointer"}`} style={style}
      onFocus={(event) => { openOptions(); onFocus?.(event); }}
      onClick={() => { if (!open) openOptions(); }}
      onChange={(event) => { if (isSearchable) { setQuery(event.target.value); setActiveValue(null); setOpen(true); } }}
      onBlur={(event) => { setOpen(false); setQuery(""); onBlur?.(event); }}
      onKeyDown={handleKeyDown} />
    <svg aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="m6 8 4 4 4-4" /></svg>
    <select hidden aria-hidden="true" tabIndex={-1} name={name} required={required} disabled={disabled}
      form={inputProps.form} value={selectedValue}
      ref={(element) => {
        nativeRef.current = element;
        if (typeof forwardedRef === "function") forwardedRef(element);
        else if (forwardedRef) forwardedRef.current = element;
      }}
      onChange={(event) => {
        if (value === undefined) setUncontrolledValue(event.target.value);
        setValidationError("");
        onChange?.(event);
      }}
      onInvalid={(event) => {
        event.preventDefault();
        setValidationError(event.target.validationMessage);
        inputRef.current?.focus();
        onInvalid?.(event);
      }}>
      {!selected && selectedValue ? <option value={selectedValue} disabled hidden>Selection unavailable</option> : null}
      {children}
    </select>
    {validationError ? <span id={`${inputId}-error`} role="alert" className="mt-1 block text-sm text-danger-700">{validationError}</span> : null}
    {open && position ? createPortal(<div ref={popupRef} id={listId} role="listbox" style={position}
      aria-label={inputProps["aria-label"] ? `${inputProps["aria-label"]} options` : "Options"}
      className="overflow-y-auto overscroll-contain rounded-xl border border-hairline bg-white p-1 text-sm font-medium text-ink shadow-lg"
      onMouseDown={(event) => event.preventDefault()}>
      {matches.length ? matches.map((option, index) => <div key={`${option.value}-${index}`}>
        {option.group && option.group !== matches[index - 1]?.group ? <p className="px-3 py-2 text-xs font-semibold text-ink-soft">{option.group}</p> : null}
        <div id={`${listId}-${index}`} role="option" data-value={option.value}
          aria-selected={option.value === selectedValue} aria-disabled={option.disabled || undefined}
          onMouseEnter={() => { if (!option.disabled) setActiveValue(option.value); }} onClick={() => choose(option)}
          className={`rounded-lg px-3 py-2.5 [overflow-wrap:anywhere] ${option.disabled ? "cursor-not-allowed text-ink-soft opacity-55" : `cursor-pointer ${option === activeOption ? "bg-brand-50 text-brand-900" : "hover:bg-canvas-soft"}`}`}>
          {option.label}
        </div>
      </div>) : <p role="status" className="px-3 py-3 text-ink-soft">No matching options.</p>}
    </div>, inputRef.current?.closest('[role="dialog"]') ?? document.body) : null}
  </div>;
}
