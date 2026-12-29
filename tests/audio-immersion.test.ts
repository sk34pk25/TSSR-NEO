import { describe, expect, it } from 'vitest';
import { AMBIENCES, AudioEngine } from '@tssr/audio';

/**
 * Contexte audio factice minimal : on ne verifie pas ce qui est entendu, mais
 * les valeurs programmees sur les noeuds (frequences, gains).
 */
function contexteFactice() {
  const oscillateurs: { type: string; frequency: { value: number } }[] = [];
  const gains: { gain: { value: number; setTargetAtTime: (valeur: number) => void } }[] = [];
  const context = {
    state: 'running',
    currentTime: 0,
    sampleRate: 8000,
    destination: {},
    createGain: () => {
      const node = {
        gain: {
          value: 1,
          setValueAtTime: () => undefined,
          linearRampToValueAtTime: () => undefined,
          exponentialRampToValueAtTime: () => undefined,
          setTargetAtTime(valeur: number) {
            node.gain.value = valeur;
          },
        },
        connect: () => undefined,
      };
      gains.push(node);
      return node;
    },
    createOscillator: () => {
      const node = {
        type: 'sine',
        frequency: { value: 0 },
        connect: () => undefined,
        start: () => undefined,
        stop: () => undefined,
      };
      oscillateurs.push(node);
      return node;
    },
    createStereoPanner: () => ({ pan: { value: 0 }, connect: () => undefined }),
    createBiquadFilter: () => {
      const node = {
        type: 'lowpass',
        frequency: {
          value: 0,
          setTargetAtTime(valeur: number) {
            node.frequency.value = valeur;
          },
        },
        connect: () => undefined,
      };
      return node;
    },
    createBuffer: (_canaux: number, longueur: number) => ({
      getChannelData: () => new Float32Array(longueur),
    }),
    createBufferSource: () => ({
      buffer: undefined,
      loop: false,
      connect: () => undefined,
      start: () => undefined,
      stop: () => undefined,
    }),
    resume: async () => undefined,
    close: async () => undefined,
  };
  return { context, oscillateurs, gains };
}

describe('variation des sons repetes', () => {
  it('multiplie la hauteur nominale du son par la valeur demandee', async () => {
    const { context, oscillateurs } = contexteFactice();
    const engine = new AudioEngine({ createContext: () => context as unknown as AudioContext });
    await engine.resume();
    expect(engine.play('pas-dur', { pitch: 0.94 })).toBe(true);
    expect(oscillateurs).toHaveLength(1);
    // Le pas dur sonne nominalement a 132 Hz.
    expect(oscillateurs[0]?.frequency.value).toBeCloseTo(132 * 0.94, 3);
    await engine.dispose();
  });

  it('sans reglage, le son garde exactement sa hauteur', async () => {
    const { context, oscillateurs } = contexteFactice();
    const engine = new AudioEngine({ createContext: () => context as unknown as AudioContext });
    await engine.resume();
    engine.play('pas-moquette');
    expect(oscillateurs[0]?.frequency.value).toBe(88);
    await engine.dispose();
  });

  it('borne la hauteur pour qu une valeur aberrante ne devienne pas un sifflement', async () => {
    const { context, oscillateurs } = contexteFactice();
    const engine = new AudioEngine({ createContext: () => context as unknown as AudioContext });
    await engine.resume();
    engine.play('pas-dur', { pitch: 40 });
    engine.play('pas-dur', { pitch: -3 });
    expect(oscillateurs[0]?.frequency.value).toBeCloseTo(264, 3);
    expect(oscillateurs[1]?.frequency.value).toBeCloseTo(66, 3);
    await engine.dispose();
  });
});

describe('memoire de la proximite du lit sonore', () => {
  it('ne remet pas le niveau plein quand on change de piece a distance', async () => {
    const { context, gains } = contexteFactice();
    const engine = new AudioEngine({ createContext: () => context as unknown as AudioContext });
    await engine.resume();
    expect(engine.startAmbience('technique')).toBe(true);
    const ambiance = gains[gains.length - 1];
    expect(ambiance?.gain.value).toBeCloseTo(AMBIENCES.technique.gain, 3);

    engine.setAmbienceProximity(0);
    expect(ambiance?.gain.value).toBeCloseTo(AMBIENCES.technique.gain * 0.28, 3);

    // Changer d ambiance conserve la proximite : au loin, on reste au loin.
    engine.setAmbience('calme');
    expect(ambiance?.gain.value).toBeCloseTo(AMBIENCES.calme.gain * 0.28, 3);
    await engine.dispose();
  });

  it('revenu a portee, le niveau plein est retrouve', async () => {
    const { context, gains } = contexteFactice();
    const engine = new AudioEngine({ createContext: () => context as unknown as AudioContext });
    await engine.resume();
    engine.startAmbience('hall');
    const ambiance = gains[gains.length - 1];
    engine.setAmbienceProximity(0.2);
    engine.setAmbienceProximity(1);
    expect(ambiance?.gain.value).toBeCloseTo(AMBIENCES.hall.gain, 3);
    await engine.dispose();
  });
});
