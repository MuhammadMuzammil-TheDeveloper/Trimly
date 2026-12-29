// Fills the {name} placeholders in the barber screens' text.
export function t(text, values) {
  return values ? text.replace(/\{(\w+)\}/g, (all, key) => (key in values ? String(values[key]) : all)) : text;
}
