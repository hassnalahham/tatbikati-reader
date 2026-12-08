import { useEffect, useRef, useState } from 'react';
import { getStroke } from 'perfect-freehand';
import { Trash2, Upload } from 'lucide-react';
import { Dialog } from '../common/Dialog';
import { ColorSwatches, SIGNATURE_COLORS, Segmented, Slider } from '../common/Controls';
import { useUi } from '../../store/uiStore';
import {
  SCRIPT_FONTS,
  deleteSignature,
  imageFromSrc,
  loadSignatures,
  readFileAsDataUrl,
  removeBackground,
  renderTypedSignature,
  saveSignature,
  trimCanvas,
  type SavedSignature,
} from '../../lib/signatures';

type Tab = 'draw' | 'type' | 'upload';
type Result = { dataUrl: string; aspect: number } | null;

export function SignatureDialog() {
  const ui = useUi.getState();
  const sigColor = useUi((s) => s.settings.signatureColor);
  const [tab, setTab] = useState<Tab>('draw');
  const [saved, setSaved] = useState<SavedSignature[]>([]);
  const [saveForLater, setSaveForLater] = useState(true);
  const [addDate, setAddDate] = useState(false);
  const [color, setColor] = useState(sigColor);
  const result = useRef<() => Promise<Result>>(async () => null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    loadSignatures().then(setSaved);
  }, []);

  const close = () => {
    ui.closeDialog();
    if (!ui.pending && useUi.getState().tool === 'sign') ui.setTool('select');
  };

  const use = (sig: { dataUrl: string; aspect: number }, signatureId?: string) => {
    ui.closeDialog();
    ui.setTool('sign');
    ui.set({ pending: { kind: 'signature', dataUrl: sig.dataUrl, mime: 'image/png', aspect: sig.aspect, signatureId, addDate } });
    ui.toast('Click on the page to place your signature');
  };

  const onUse = async () => {
    const r = await result.current();
    if (!r) return;
    let id: string | undefined;
    if (saveForLater) {
      const list = await saveSignature(r.dataUrl, r.aspect);
      id = list[0]?.id;
      ui.toast('Signature saved for reuse');
    }
    use(r, id);
  };

  return (
    <Dialog
      title="Create signature"
      size="md"
      onClose={close}
      onEnter={() => ready && void onUse()}
      footer={
        <>
          <label className="flex items-center gap-2" style={{ marginRight: 'auto', fontSize: 13 }}>
            <input type="checkbox" checked={addDate} onChange={(e) => setAddDate(e.target.checked)} /> Add date next to it
          </label>
          <button className="btn" onClick={close}>Cancel</button>
          <button className="btn primary" disabled={!ready} onClick={() => void onUse()}>Use</button>
        </>
      }
    >
      {saved.length > 0 && (
        <div style={{ marginBottom: 14 }}>
          <p style={{ fontSize: 12, margin: '0 0 6px' }}>Saved signatures</p>
          <div className="flex gap-2 flex-wrap">
            {saved.map((s) => (
              <div key={s.id} className="card" style={{ width: 120, height: 56, display: 'grid', placeItems: 'center', cursor: 'pointer' }} role="button" tabIndex={0} title="Use this signature" onClick={() => use(s, s.id)} onKeyDown={(e) => e.key === 'Enter' && use(s, s.id)}>
                <img src={s.dataUrl} alt="Saved signature" style={{ maxWidth: 108, maxHeight: 44 }} />
                <button
                  className="icon-btn trash"
                  style={{ width: 22, height: 22 }}
                  aria-label="Delete saved signature"
                  title="Delete"
                  onClick={async (e) => {
                    e.stopPropagation();
                    setSaved(await deleteSignature(s.id));
                  }}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
      <div style={{ marginBottom: 12 }}>
        <Segmented<Tab>
          label="Signature method"
          value={tab}
          onChange={(t) => {
            setTab(t);
            setReady(false);
          }}
          options={[
            { value: 'draw', label: 'Draw' },
            { value: 'type', label: 'Type' },
            { value: 'upload', label: 'Upload' },
          ]}
        />
      </div>
      {tab === 'draw' && <DrawPad color={color} setColor={setColor} onReady={setReady} resultRef={result} />}
      {tab === 'type' && <TypePad color={color} setColor={setColor} onReady={setReady} resultRef={result} />}
      {tab === 'upload' && <UploadPad onReady={setReady} resultRef={result} />}
      <label className="flex items-center gap-2" style={{ marginTop: 12, fontSize: 13 }}>
        <input type="checkbox" checked={saveForLater} onChange={(e) => setSaveForLater(e.target.checked)} /> Save this signature for later
      </label>
      <p style={{ fontSize: 12, marginTop: 8 }}>Electronic signature (visual). Certificate-based digital signing isn't included in this version.</p>
    </Dialog>
  );
}

interface PadProps {
  onReady: (r: boolean) => void;
  resultRef: React.MutableRefObject<() => Promise<Result>>;
}

function DrawPad({ color, setColor, onReady, resultRef }: PadProps & { color: string; setColor: (c: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<[number, number, number][][]>([]);
  const [thickness, setThickness] = useState(3);
  const [, force] = useState(0);

  const redraw = () => {
    const c = canvas.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const r = c.getBoundingClientRect();
    if (c.width !== Math.round(r.width * dpr)) {
      c.width = Math.round(r.width * dpr);
      c.height = Math.round(r.height * dpr);
    }
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, r.width, r.height);
    ctx.fillStyle = color;
    for (const s of strokes.current) {
      const outline = getStroke(s, { size: thickness * 2, thinning: 0.6, smoothing: 0.5, streamline: 0.5, simulatePressure: s.every((p) => p[2] === 0.5) });
      if (!outline.length) continue;
      ctx.beginPath();
      outline.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fill();
    }
  };

  useEffect(redraw);
  useEffect(() => {
    onReady(strokes.current.length > 0);
    resultRef.current = async () => {
      const c = canvas.current;
      if (!c || !strokes.current.length) return null;
      return trimCanvas(c, 8);
    };
  });

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = e.currentTarget;
    c.setPointerCapture(e.pointerId);
    const r = c.getBoundingClientRect();
    const pt = (ev: React.PointerEvent | PointerEvent): [number, number, number] => [ev.clientX - r.left, ev.clientY - r.top, ev.pointerType === 'pen' ? ev.pressure : 0.5];
    const stroke = [pt(e)];
    strokes.current.push(stroke);
    const move = (ev: PointerEvent) => {
      stroke.push(pt(ev));
      redraw();
    };
    const up = () => {
      c.removeEventListener('pointermove', move);
      c.removeEventListener('pointerup', up);
      force((n) => n + 1);
    };
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
    redraw();
  };

  return (
    <>
      <div className="sig-pad">
        <div className="baseline" />
        <canvas ref={canvas} aria-label="Signature drawing area" onPointerDown={down} />
      </div>
      <div className="flex items-center gap-4" style={{ marginTop: 10 }}>
        <span style={{ fontSize: 13 }}>Color</span>
        <ColorSwatches label="Signature colour" colors={SIGNATURE_COLORS} allowCustom={false} value={color} onChange={(c) => c && setColor(c)} />
        <span style={{ fontSize: 13 }}>Thickness</span>
        <div style={{ width: 120 }}>
          <Slider label="Thickness" min={1} max={8} step={0.5} value={thickness} onChange={setThickness} />
        </div>
        <button
          className="btn sm"
          style={{ marginLeft: 'auto' }}
          onClick={() => {
            strokes.current = [];
            force((n) => n + 1);
          }}
        >
          Clear
        </button>
      </div>
    </>
  );
}

function TypePad({ color, setColor, onReady, resultRef }: PadProps & { color: string; setColor: (c: string) => void }) {
  const [name, setName] = useState('');
  const [font, setFont] = useState(SCRIPT_FONTS[0]);
  useEffect(() => {
    onReady(name.trim().length > 0);
    resultRef.current = async () => (name.trim() ? renderTypedSignature(name.trim(), font, color) : null);
  });
  return (
    <>
      <input className="field-input" style={{ width: '100%', height: 36, fontSize: 14 }} placeholder="Your name" aria-label="Your name" value={name} autoFocus onChange={(e) => setName(e.target.value)} />
      <div className="grid grid-cols-2 gap-2" style={{ marginTop: 10 }}>
        {SCRIPT_FONTS.map((f) => (
          <button
            key={f}
            className={`card ${font === f ? 'on' : ''}`}
            style={{ height: 72, fontFamily: `'${f}'`, fontSize: 30, color, overflow: 'hidden', whiteSpace: 'nowrap', padding: '0 8px' }}
            aria-pressed={font === f}
            aria-label={`Font ${f}`}
            onClick={() => setFont(f)}
          >
            {name || 'Your name'}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-4" style={{ marginTop: 10 }}>
        <span style={{ fontSize: 13 }}>Color</span>
        <ColorSwatches label="Signature colour" colors={SIGNATURE_COLORS} allowCustom={false} value={color} onChange={(c) => c && setColor(c)} />
      </div>
    </>
  );
}

function UploadPad({ onReady, resultRef }: PadProps) {
  const [src, setSrc] = useState<string | null>(null);
  const [removeBg, setRemoveBg] = useState(true);
  const [sensitivity, setSensitivity] = useState(40);
  const [preview, setPreview] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!src) return setPreview(null);
      const img = await imageFromSrc(src);
      let c: HTMLCanvasElement;
      if (removeBg) c = removeBackground(img, sensitivity);
      else {
        c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        c.getContext('2d')!.drawImage(img, 0, 0);
      }
      const t = trimCanvas(c, 4);
      if (alive) setPreview(t?.dataUrl ?? null);
    })();
    return () => {
      alive = false;
    };
  }, [src, removeBg, sensitivity]);

  useEffect(() => {
    onReady(!!preview);
    resultRef.current = async () => {
      if (!preview) return null;
      const img = await imageFromSrc(preview);
      return { dataUrl: preview, aspect: img.width / img.height };
    };
  });

  const take = async (f: File | undefined) => {
    if (f && /^image\//.test(f.type)) setSrc(await readFileAsDataUrl(f));
  };

  return (
    <>
      {!src ? (
        <div
          className={`dropzone ${over ? 'over' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            void take(e.dataTransfer.files[0]);
          }}
        >
          <Upload size={24} style={{ margin: '0 auto 8px' }} />
          <div style={{ marginBottom: 10 }}>Drop an image of your signature here</div>
          <label className="btn">
            Choose image…
            <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => void take(e.target.files?.[0])} />
          </label>
        </div>
      ) : (
        <>
          <div className="card" style={{ height: 180, display: 'grid', placeItems: 'center', background: 'repeating-conic-gradient(#f2f2f2 0 25%, #fff 0 50%) 0 0 / 16px 16px' }}>
            {preview && <img src={preview} alt="Signature preview" style={{ maxWidth: '90%', maxHeight: 160 }} />}
          </div>
          <div className="flex items-center gap-4" style={{ marginTop: 10 }}>
            <label className="flex items-center gap-2" style={{ fontSize: 13 }}>
              <input type="checkbox" checked={removeBg} onChange={(e) => setRemoveBg(e.target.checked)} /> Remove background
            </label>
            {removeBg && (
              <div style={{ width: 180 }}>
                <Slider label="Sensitivity" min={0} max={100} value={sensitivity} onChange={setSensitivity} />
              </div>
            )}
            <button className="btn sm" style={{ marginLeft: 'auto' }} onClick={() => setSrc(null)}>
              Choose another
            </button>
          </div>
        </>
      )}
    </>
  );
}
