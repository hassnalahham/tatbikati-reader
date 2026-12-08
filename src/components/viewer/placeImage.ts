import { openImageDialog } from '../../lib/files';
import { normalizeImage } from '../../lib/signatures';
import { useUi } from '../../store/uiStore';

/** Image tool: pick a file, then a ghost follows the pointer until the user clicks to place it. */
export async function pickImageForPlacement() {
  const file = await openImageDialog();
  if (!file) return;
  await setPendingImage(file);
}

export async function setPendingImage(file: Blob) {
  try {
    const img = await normalizeImage(file);
    useUi.getState().setTool('image');
    useUi.getState().set({ pending: { kind: 'image', dataUrl: img.dataUrl, mime: img.mime, aspect: img.aspect } });
  } catch {
    useUi.getState().toast("That image couldn't be read.", 'error');
  }
}
