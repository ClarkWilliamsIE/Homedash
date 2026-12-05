// lib/ingredientGroups.ts
// Ingredients can sit in sections ("Sauce", "To serve"), stored as a `group` on each
// ingredient so the shopping list still sees a plain list. The form edits them as heading rows.

import type { Ingredient } from '../types';

/** A line like "For the sauce:" or "Garnish:" — a section heading, not something to buy. */
export function sectionName(text: string): string | null {
  const t = text.trim();
  if (!t || t.length > 40 || /\d/.test(t)) return null;
  const colon = /:$/.test(t);
  const forThe = /^for (the |a |an )?\S/i.test(t) && t.length <= 30;
  if (!colon && !forThe) return null;
  const name = t.replace(/:$/, '').replace(/^for (the |a |an )?/i, '').trim();
  return name ? name[0].toUpperCase() + name.slice(1) : null;
}

/** Turns heading-like entries saved as ingredients (from older imports) into groups. */
export function groupIngredients(list: Ingredient[]): Ingredient[] {
  if (!list.some(i => !i.amount && !i.unit && sectionName(i.item))) return list;
  let group: string | undefined;
  const out: Ingredient[] = [];
  for (const i of list) {
    const name = !i.amount && !i.unit ? sectionName(i.item) : null;
    if (name) { group = name; continue; }
    out.push(group && !i.group ? { ...i, group } : i);
  }
  return out;
}

/** Ingredients split into runs that share a section, in order. */
export function sections(list: Ingredient[]): { group: string; items: Ingredient[] }[] {
  const out: { group: string; items: Ingredient[] }[] = [];
  for (const i of list) {
    const g = i.group || '';
    const last = out[out.length - 1];
    if (last && last.group === g) last.items.push(i); else out.push({ group: g, items: [i] });
  }
  return out;
}

/** One row of the recipe form: an ingredient, or a section heading. */
export type IngredientRow = Ingredient & { isHeader?: boolean };

export function toRows(list: Ingredient[]): IngredientRow[] {
  const rows: IngredientRow[] = [];
  let current = '';
  for (const i of list) {
    const g = i.group || '';
    if (g !== current) { rows.push({ amount: '', unit: '', item: g, isHeader: true }); current = g; }
    const { group, ...rest } = i;
    rows.push(rest);
  }
  return rows;
}

export function fromRows(rows: IngredientRow[]): Ingredient[] {
  let group = '';
  const out: Ingredient[] = [];
  for (const r of rows) {
    if (r.isHeader) { group = r.item.trim(); continue; }
    if (!r.item.trim()) continue;
    out.push({ amount: r.amount, unit: r.unit, item: r.item, ...(group ? { group } : {}) });
  }
  return out;
}
