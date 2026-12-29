import { describe, it, expect } from 'vitest';
import { observedVerdict } from '@/lib/domain/observed';
import { SCORING } from '@/lib/config/boat';

describe('observedVerdict — ¿está para navegar ahora?', () => {
  it('viento y visibilidad en rango → bueno, sin motivos', () => {
    const v = observedVerdict(
      { windKt: 12, gustKt: 18, visibilityLevel: 'despejado' },
      SCORING,
    );
    expect(v.level).toBe('bueno');
    expect(v.reasons).toEqual([]);
  });

  it('niebla observada → malo aunque el viento esté bien', () => {
    const v = observedVerdict(
      { windKt: 10, gustKt: 14, visibilityLevel: 'niebla' },
      SCORING,
    );
    expect(v.level).toBe('malo');
    expect(v.reasons).toContain('Niebla');
  });

  it('viento fuerte → malo', () => {
    const v = observedVerdict(
      { windKt: SCORING.dangerWind + 1, gustKt: null, visibilityLevel: 'despejado' },
      SCORING,
    );
    expect(v.level).toBe('malo');
    expect(v.reasons).toContain('Viento fuerte');
  });

  it('viento intenso o neblina → precaución', () => {
    expect(
      observedVerdict({ windKt: SCORING.strongWind + 1, gustKt: null, visibilityLevel: 'despejado' }, SCORING)
        .level,
    ).toBe('precaucion');
    expect(
      observedVerdict({ windKt: 8, gustKt: null, visibilityLevel: 'neblina' }, SCORING).level,
    ).toBe('precaucion');
  });

  it('toma el PEOR factor', () => {
    // viento intenso (precaución) + niebla (malo) → malo, con ambos motivos
    const v = observedVerdict(
      { windKt: SCORING.strongWind + 1, gustKt: null, visibilityLevel: 'niebla' },
      SCORING,
    );
    expect(v.level).toBe('malo');
    expect(v.reasons).toEqual(['Viento intenso', 'Niebla']);
  });

  it('sin observación fresca → sin-dato', () => {
    const v = observedVerdict({ windKt: null, gustKt: null, visibilityLevel: 'sin-dato' }, SCORING);
    expect(v.level).toBe('sin-dato');
  });
});
