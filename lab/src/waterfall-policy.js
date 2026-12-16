// Keep earlier saved scenes useful without restoring a removed experiment.
// The caller validates every chosen shape before changing live application state.
export function normalizeWaterfallScene(data, fallbackShapes) {
  if (!data || data.format !== 'cascade-scene' || ![1, 2, 3].includes(data.version) || !Array.isArray(data.shapes)) {
    throw Error('Not a valid Magic Container scene.');
  }
  const demo = data.version === 1 ? 0 : (data.settings?.demo ?? 0);
  if (demo === 0) return data;
  if (!Number.isInteger(demo) || demo < 1 || demo > 4) {
    throw Error('Unrecognized scene type. Import a waterfall scene.');
  }
  if (data.version === 3 && data.waterShapes !== undefined && !Array.isArray(data.waterShapes)) {
    throw Error('Saved waterfall geometry must be an array.');
  }
  return {
    format: 'cascade-scene', version: 3, settings: {demo: 0},
    shapes: data.version === 3 && Array.isArray(data.waterShapes) ? data.waterShapes : fallbackShapes
  };
}
