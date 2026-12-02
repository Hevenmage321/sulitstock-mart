import { emptyDraft, normalizeDraft } from './recipe-draft.js?v=20.2';

export const recipeLibraryKey = 'sulitstock-recipe-library';

export function readLibrary(storage = localStorage) {
  const raw = storage.getItem(recipeLibraryKey);
  if (raw === null) return [];
  const data = JSON.parse(raw);
  if (data?.version !== 1 || !Array.isArray(data.recipes)) throw Error('Unsupported recipe library');
  return data.recipes.map(record => {
    if (typeof record?.id !== 'string' || !Number.isSafeInteger(record.revision) || !Number.isFinite(Date.parse(record.updated))) throw Error('Invalid saved recipe');
    return { ...record, draft: normalizeDraft({ ...record.draft, recipeId: record.id, revision: record.revision }) };
  });
}

export function saveLibraryRecipe(draft, costs, { asNew = false, storage = localStorage } = {}) {
  const records = readLibrary(storage);
  const previous = !asNew && draft.recipeId ? records.find(record => record.id === draft.recipeId) : null;
  if (!asNew && draft.recipeId && previous?.revision !== draft.revision) throw Error('This recipe changed in another tab. Reopen it or save as a new recipe.');
  const id = previous?.id ?? crypto.randomUUID();
  const revision = (previous?.revision ?? 0) + 1;
  const record = { id, revision, updated: new Date().toISOString(), costs, draft: normalizeDraft({ ...draft, recipeId: id, revision }) };
  storage.setItem(recipeLibraryKey, JSON.stringify({ version: 1, recipes: [...records.filter(item => item.id !== id), record] }));
  return record;
}

export function deleteLibraryRecipe(id, revision, storage = localStorage) {
  const records = readLibrary(storage);
  if (records.find(record => record.id === id)?.revision !== revision) throw Error('This recipe changed in another tab. Refresh My Recipes and try again.');
  storage.setItem(recipeLibraryKey, JSON.stringify({ version: 1, recipes: records.filter(record => record.id !== id) }));
}


export function draftMatches(draft) {
  let baseline = emptyDraft();
  if (draft.recipeId) {
    try {
      const record = readLibrary().find(item => item.id === draft.recipeId && item.revision === draft.revision);
      if (record) baseline = record.draft;
    } catch {
      return false;
    }
  }
  const comparable = value => JSON.stringify(normalizeDraft({ ...value, shoppingToken: null }));
  return comparable(draft) === comparable(baseline);
}
