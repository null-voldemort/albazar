import {Check, Palette, RotateCcw, Save, ShoppingBag} from 'lucide-react';
import {useEffect, useState} from 'react';
import {BrandLogo} from '../../components/common/BrandLogo';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {formatMoney} from '../../lib/format';
import {
  DEFAULT_THEME_CONFIG,
  FONT_PAIRS,
  THEME_PRESETS,
  type CardStyleMode,
  type RoundnessMode,
  type ThemeConfig,
} from '../../lib/themes';

const ROUNDNESS_OPTIONS: Array<{id: RoundnessMode; label: string; desc: string}> = [
  {id: 'sharp', label: 'Sharp', desc: 'Crisp 4px corners'},
  {id: 'medium', label: 'Balanced', desc: 'Clean 8–12px corners'},
  {id: 'rounded', label: 'Soft Pill', desc: '20px cards & pill buttons'},
];

const CARD_STYLE_OPTIONS: Array<{id: CardStyleMode; label: string; desc: string}> = [
  {id: 'bordered', label: 'Bordered', desc: 'Subtle 1px hairline border'},
  {id: 'shadow', label: 'Elevated Shadow', desc: 'Soft floating card shadow'},
  {id: 'flat', label: 'Flat Minimal', desc: 'Clean borderless blocks'},
];

export function AdminAppearancePage() {
  const {themeConfig, previewTheme, refreshBootstrap, settings, addToast} =
    useStore();
  const [draft, setDraft] = useState<ThemeConfig>(themeConfig);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(themeConfig);
  }, [themeConfig]);

  const updateDraft = (next: ThemeConfig) => {
    setDraft(next);
    previewTheme(next);
  };

  const selectPreset = (presetId: string) => {
    const preset = THEME_PRESETS.find((p) => p.id === presetId) || THEME_PRESETS[0];
    updateDraft({
      ...draft,
      presetId: preset.id,
      customPrimary: undefined,
      customAccent: undefined,
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({theme_config: JSON.stringify(draft)}),
      });
      await refreshBootstrap();
      addToast('Storefront theme saved for all visitors.');
    } catch (err: any) {
      addToast(err?.message || 'Could not save appearance settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    const resetCfg = {...DEFAULT_THEME_CONFIG};
    updateDraft(resetCfg);
    setSaving(true);
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({theme_config: JSON.stringify(resetCfg)}),
      });
      await refreshBootstrap();
      addToast('Reset to Al Bazar Green default theme.');
    } catch (err: any) {
      addToast(err?.message || 'Could not reset theme.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const activePreset =
    THEME_PRESETS.find((p) => p.id === draft.presetId) || THEME_PRESETS[0];

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-heading flex items-center gap-2">
            <Palette className="w-6 h-6 text-primary" />
            Storefront Appearance & Themes
          </h1>
          <p className="text-sm text-muted">
            Click any theme or tweak colors below for an instant live preview, then save to apply across the storefront.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleReset}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-[var(--ab-radius-btn)] border border-border bg-bg text-xs font-medium text-heading hover:bg-surface cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset to Default
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Save Appearance'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          {/* Preset Grid */}
          <section className="theme-card p-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-heading">
              Preset Themes ({THEME_PRESETS.length})
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {THEME_PRESETS.map((preset) => {
                const selected = draft.presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => selectPreset(preset.id)}
                    className={`text-left p-3.5 rounded-[var(--ab-radius-card)] border transition-all cursor-pointer ${
                      selected
                        ? 'border-primary ring-2 ring-primary/20 bg-primary-soft/40'
                        : 'border-border bg-bg hover:border-primary/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="w-4 h-4 rounded-full border border-black/10"
                          style={{backgroundColor: preset.primary}}
                        />
                        <span
                          className="w-4 h-4 rounded-full border border-black/10"
                          style={{backgroundColor: preset.accent}}
                        />
                        <span
                          className="w-4 h-4 rounded-full border border-border"
                          style={{backgroundColor: preset.bg}}
                        />
                        <span
                          className="w-4 h-4 rounded-full border border-border"
                          style={{backgroundColor: preset.surface}}
                        />
                      </div>
                      {selected && (
                        <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-primary text-primary-contrast">
                          <Check className="w-3 h-3" />
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-semibold text-heading">
                      {preset.name}
                    </p>
                    <p className="text-xs text-muted line-clamp-2 mt-0.5">
                      {preset.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Custom Color Overrides */}
          <section className="theme-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-semibold text-heading">
                  Custom Brand Colors
                </h2>
                <p className="text-xs text-muted">
                  Override the preset&apos;s primary or accent color. Hover states and contrast update automatically.
                </p>
              </div>
              {(draft.customPrimary || draft.customAccent) && (
                <button
                  type="button"
                  onClick={() =>
                    updateDraft({
                      ...draft,
                      customPrimary: undefined,
                      customAccent: undefined,
                    })
                  }
                  className="text-xs font-medium text-primary hover:underline cursor-pointer whitespace-nowrap"
                >
                  Use Preset Colors
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-3 rounded-[var(--ab-radius-input)] border border-border bg-surface space-y-2">
                <label className="block text-xs font-medium text-heading">
                  Primary Color
                </label>
                <div className="flex items-center gap-2.5">
                  <input
                    type="color"
                    value={draft.customPrimary || activePreset.primary}
                    onChange={(e) =>
                      updateDraft({
                        ...draft,
                        customPrimary: e.target.value.toUpperCase(),
                      })
                    }
                    className="w-10 h-9 rounded border border-border cursor-pointer bg-bg p-0.5"
                  />
                  <input
                    type="text"
                    value={draft.customPrimary || activePreset.primary}
                    onChange={(e) => {
                      const val = e.target.value.toUpperCase();
                      updateDraft({
                        ...draft,
                        customPrimary: /^#[0-9A-F]{6}$/.test(val)
                          ? val
                          : draft.customPrimary,
                      });
                    }}
                    placeholder="#0A673A"
                    className="flex-1 px-3 py-1.5 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                  />
                </div>
              </div>

              <div className="p-3 rounded-[var(--ab-radius-input)] border border-border bg-surface space-y-2">
                <label className="block text-xs font-medium text-heading">
                  Accent Color
                </label>
                <div className="flex items-center gap-2.5">
                  <input
                    type="color"
                    value={draft.customAccent || activePreset.accent}
                    onChange={(e) =>
                      updateDraft({
                        ...draft,
                        customAccent: e.target.value.toUpperCase(),
                      })
                    }
                    className="w-10 h-9 rounded border border-border cursor-pointer bg-bg p-0.5"
                  />
                  <input
                    type="text"
                    value={draft.customAccent || activePreset.accent}
                    onChange={(e) => {
                      const val = e.target.value.toUpperCase();
                      updateDraft({
                        ...draft,
                        customAccent: /^#[0-9A-F]{6}$/.test(val)
                          ? val
                          : draft.customAccent,
                      });
                    }}
                    placeholder="#146B30"
                    className="flex-1 px-3 py-1.5 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Typography, Corner Roundness & Card Surface */}
          <section className="theme-card p-5 space-y-5">
            <h2 className="font-display text-base font-semibold text-heading">
              Typography & Surface Style
            </h2>

            <div>
              <label className="block text-xs font-medium text-heading mb-2">
                Font Pairing (English + Bengali)
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {FONT_PAIRS.map((fp) => {
                  const active = draft.fontPairId === fp.id;
                  return (
                    <button
                      key={fp.id}
                      type="button"
                      onClick={() => updateDraft({...draft, fontPairId: fp.id})}
                      className={`text-left p-3 rounded-[var(--ab-radius-input)] border cursor-pointer transition-colors ${
                        active
                          ? 'border-primary bg-primary-soft/40'
                          : 'border-border bg-bg hover:bg-surface'
                      }`}
                    >
                      <p
                        className="text-sm font-semibold text-heading"
                        style={{fontFamily: fp.display}}
                      >
                        {fp.name}
                      </p>
                      <p
                        className="text-xs text-muted mt-0.5"
                        style={{fontFamily: fp.sans}}
                      >
                        {fp.sample}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-heading mb-2">
                  Corner Roundness
                </label>
                <div className="space-y-2">
                  {ROUNDNESS_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateDraft({...draft, roundness: opt.id})}
                      className={`w-full text-left px-3 py-2 rounded-[var(--ab-radius-input)] border text-xs cursor-pointer ${
                        draft.roundness === opt.id
                          ? 'border-primary bg-primary-soft/50 text-heading font-semibold'
                          : 'border-border bg-bg text-text hover:bg-surface'
                      }`}
                    >
                      <span className="block">{opt.label}</span>
                      <span className="text-[11px] text-muted font-normal">
                        {opt.desc}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-heading mb-2">
                  Card Surface Style
                </label>
                <div className="space-y-2">
                  {CARD_STYLE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateDraft({...draft, cardStyle: opt.id})}
                      className={`w-full text-left px-3 py-2 rounded-[var(--ab-radius-input)] border text-xs cursor-pointer ${
                        draft.cardStyle === opt.id
                          ? 'border-primary bg-primary-soft/50 text-heading font-semibold'
                          : 'border-border bg-bg text-text hover:bg-surface'
                      }`}
                    >
                      <span className="block">{opt.label}</span>
                      <span className="text-[11px] text-muted font-normal">
                        {opt.desc}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Live Storefront Mini Preview */}
        <aside className="lg:col-span-4 space-y-3 lg:sticky lg:top-20">
          <div className="rounded-[var(--ab-radius-card)] border border-border bg-surface p-4 space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <BrandLogo heightClass="h-9" />
              <span className="text-xs font-medium text-primary bg-primary-soft px-2 py-0.5 rounded-[var(--ab-radius-btn)]">
                Live Preview
              </span>
            </div>

            <div className="theme-card p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="inline-block text-[11px] font-semibold text-primary bg-primary-soft px-2 py-0.5 rounded-[var(--ab-radius-btn)] mb-1.5">
                    Save {formatMoney(20, settings)}
                  </span>
                  <h3 className="font-display text-sm font-bold text-heading">
                    Miniket Rice · মিনিকেট চাল
                  </h3>
                  <p className="text-xs text-muted">5 kg · Premium grade</p>
                </div>
                <div className="text-right">
                  <p className="font-mono text-sm font-bold text-heading tabular-nums">
                    {formatMoney(360, settings)}
                  </p>
                  <p className="font-mono text-[11px] text-muted line-through tabular-nums">
                    {formatMoney(380, settings)}
                  </p>
                </div>
              </div>

              <button
                type="button"
                className="w-full py-2.5 px-4 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover inline-flex items-center justify-center gap-1.5"
              >
                <ShoppingBag className="w-3.5 h-3.5" />
                Add to Cart
              </button>
            </div>

            <div className="rounded-[var(--ab-radius-input)] border border-border bg-bg p-3 space-y-2 text-xs">
              <p className="font-semibold text-heading">Active Preset</p>
              <p className="text-muted">
                {activePreset.name}
                {draft.customPrimary ? ` · Custom (${draft.customPrimary})` : ''}
              </p>
              <p className="text-muted">
                Corner: <span className="font-medium text-heading capitalize">{draft.roundness}</span> ·
                Cards: <span className="font-medium text-heading capitalize">{draft.cardStyle}</span>
              </p>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
