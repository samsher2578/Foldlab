import { useState } from 'react';
import { buildCustomProfile, type CustomDeviceInput } from '@/devices/validate';
import type { DeviceProfile } from '@/devices/types';
import { Banner } from './ui';

const INITIAL: CustomDeviceInput = {
  name: '',
  kind: 'book-foldable',
  mainWidth: 673,
  mainHeight: 841,
  coverWidth: 344,
  coverHeight: 882,
  dpr: 2.625,
  hingeGap: 0,
};

export function CustomDeviceForm({ onSave }: { onSave: (p: DeviceProfile) => void }) {
  const [v, setV] = useState<CustomDeviceInput>(INITIAL);
  const [errors, setErrors] = useState<string[]>([]);
  const num = (k: keyof CustomDeviceInput) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setV({ ...v, [k]: Number(e.target.value) });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!v.name.trim()) return setErrors(['Give the device a name.']);
    const id = `custom-${v.name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')}-${Date.now().toString(36)}`;
    const { profile, issues } = buildCustomProfile(v, id);
    if (!profile) return setErrors(issues.map((i) => i.message));
    setErrors([]);
    onSave(profile);
    setV(INITIAL);
  };

  return (
    <form
      noValidate
      onSubmit={submit}
      className="stack"
      style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
      data-testid="custom-device-form"
      aria-label="Custom device"
    >
      <div className="row">
        <label className="field" style={{ flex: '2 1 120px' }}>
          Name
          <input
            type="text"
            value={v.name}
            maxLength={40}
            onChange={(e) => setV({ ...v, name: e.target.value })}
            data-testid="custom-name"
          />
        </label>
        <label className="field">
          Type
          <select
            value={v.kind}
            onChange={(e) =>
              setV({
                ...v,
                kind: e.target.value as CustomDeviceInput['kind'],
                hingeGap: e.target.value === 'dual-screen' ? 34 : 0,
              })
            }
          >
            <option value="book-foldable">Book foldable</option>
            <option value="flip-foldable">Flip foldable</option>
            <option value="dual-screen">Dual screen (hinge gap)</option>
          </select>
        </label>
      </div>
      <div className="row">
        <label className="field">
          Main width (CSS px)
          <input
            type="number"
            value={v.mainWidth}
            min={100}
            max={4000}
            onChange={num('mainWidth')}
            data-testid="custom-main-w"
          />
        </label>
        <label className="field">
          Main height
          <input type="number" value={v.mainHeight} min={100} max={4000} onChange={num('mainHeight')} />
        </label>
        <label className="field">
          DPR
          <input type="number" step="0.125" value={v.dpr} min={0.5} max={6} onChange={num('dpr')} />
        </label>
      </div>
      <div className="row">
        <label className="field">
          Cover width
          <input type="number" value={v.coverWidth} min={100} max={4000} onChange={num('coverWidth')} />
        </label>
        <label className="field">
          Cover height
          <input type="number" value={v.coverHeight} min={100} max={4000} onChange={num('coverHeight')} />
        </label>
        {v.kind === 'dual-screen' && (
          <label className="field">
            Hinge gap (CSS px)
            <input type="number" value={v.hingeGap} min={1} max={400} onChange={num('hingeGap')} />
          </label>
        )}
      </div>
      {errors.length > 0 && (
        <Banner kind="error" testId="custom-errors">
          {errors.map((e) => (
            <div key={e}>{e}</div>
          ))}
        </Banner>
      )}
      <button type="submit" className="btn" data-testid="custom-save">
        Save custom device
      </button>
      <span className="muted small">
        Custom values are your own and are always marked “unverified”. Dimensions are CSS pixels.
      </span>
    </form>
  );
}
