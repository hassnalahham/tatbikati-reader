// Edit model — PLAN.md §6.1. All geometry is in PDF user space (points, origin bottom-left,
// unrotated page), so it is zoom-independent and maps 1:1 onto the saved file.

export type Id = string;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type FontFamily = 'sans' | 'serif' | 'mono';
export type Align = 'left' | 'center' | 'right';

interface BaseEdit {
  id: Id;
  pageKey: string;
  rect: Rect;
  /** clockwise rotation of the content inside rect (page-top space), keeps content upright on rotated pages */
  rotation?: 0 | 90 | 180 | 270;
  opacity?: number;
  locked?: boolean;
  createdAt: number;
}

export interface TextStyle {
  fontFamily: FontFamily;
  fontSize: number;
  color: string;
  bold?: boolean;
  italic?: boolean;
}

export type TextEdit = BaseEdit &
  TextStyle & {
    kind: 'text';
    text: string;
    align: Align;
    lineHeight: number;
    /** true = box grows with content (click-created); false = fixed width, wraps */
    autoWidth: boolean;
  };

export type ImageEdit = BaseEdit & { kind: 'image'; dataUrl: string; mime: 'image/png' | 'image/jpeg' };
export type SignatureEdit = BaseEdit & { kind: 'signature'; dataUrl: string; signatureId?: Id };
export type InkPoint = [number, number, number]; // x, y (PDF space), pressure
export type InkEdit = BaseEdit & { kind: 'ink'; paths: { points: InkPoint[] }[]; color: string; width: number };
export type HighlightEdit = BaseEdit & { kind: 'highlight'; quads: Rect[]; color: string };
export type ShapeKind = 'rect' | 'ellipse' | 'line' | 'arrow';
export type ShapeEdit = BaseEdit & {
  kind: 'shape';
  shape: ShapeKind;
  stroke: string;
  fill: string | null;
  strokeWidth: number;
  /** For line/arrow: endpoints as fractions of rect, top-down: [x1, y1, x2, y2] */
  ends?: [number, number, number, number];
};
export type WhiteoutEdit = BaseEdit & { kind: 'whiteout'; color: string };
export type TextReplaceEdit = BaseEdit &
  TextStyle & {
    kind: 'textReplace';
    original: string;
    newText: string;
    coverColor: string;
    /** baseline position relative to rect.y (points) */
    baselineOffset: number;
  };
export type StampEdit = BaseEdit & { kind: 'check' | 'cross' | 'date'; value?: string; color: string };

export type Edit =
  | TextEdit
  | ImageEdit
  | SignatureEdit
  | InkEdit
  | HighlightEdit
  | ShapeEdit
  | WhiteoutEdit
  | TextReplaceEdit
  | StampEdit;

export type EditKind = Edit['kind'];

export interface PageRef {
  key: string;
  sourceId: Id;
  sourceIndex: number;
  /** user-applied rotation, added to the page's own /Rotate */
  rotation: 0 | 90 | 180 | 270;
  blank?: { w: number; h: number };
}

export type ViewBox = [number, number, number, number];

export interface SourcePageInfo {
  view: ViewBox;
  rotate: number;
}

export interface SourceInfo {
  id: Id;
  name: string;
  bytes: Uint8Array;
  pages: SourcePageInfo[];
  encrypted: boolean;
}

export type FormValue = string | boolean;

/** The undoable slice of a document. */
export interface Snapshot {
  pageOrder: PageRef[];
  edits: Edit[];
  formValues: Record<string, FormValue>;
}

export interface DocumentState extends Snapshot {
  id: Id;
  filePath: string | null;
  fileName: string;
  sources: Record<Id, SourceInfo>;
  mainSourceId: Id;
  past: Snapshot[];
  future: Snapshot[];
  /** true once this session already wrote a .bak for this file */
  backupDone: boolean;
  encrypted: boolean;
  hasText: boolean | null;
  /** extra unsaved flag for changes that aren't in history (e.g. new merged document) */
  forceDirty: boolean;
}

export type Tool =
  | 'select'
  | 'text'
  | 'editText'
  | 'sign'
  | 'image'
  | 'shape'
  | 'draw'
  | 'highlight'
  | 'whiteout'
  | 'stamp';

export type StampKind = 'check' | 'cross' | 'date';

export interface PendingPlacement {
  kind: 'signature' | 'image';
  dataUrl: string;
  mime: 'image/png' | 'image/jpeg';
  /** natural aspect (w / h) */
  aspect: number;
  signatureId?: Id;
  addDate?: boolean;
}
