// Latest rendered canvas per page key (used to sample colours for the Edit-text tool).
const canvases = new Map<string, HTMLCanvasElement>();
export const setPageCanvas = (key: string, c: HTMLCanvasElement | null) => (c ? canvases.set(key, c) : canvases.delete(key));
export const getPageCanvas = (key: string) => canvases.get(key) ?? null;
