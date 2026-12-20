/**
 * Zero-dependency Web Audio API two-tone trainer feedback cue (WeMod-style in-game confirmation).
 * - Rising chime (740 Hz -> 988 Hz) when a cheat is activated / boosted
 * - Falling chime (520 Hz -> 392 Hz) when a cheat is deactivated / unfrozen
 * Fails silently in headless environments or before user gesture unlock.
 */

export type TrainerCueKind = 'activate' | 'deactivate';

let sharedAudioCtx: AudioContext | null = null;

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

export function playTrainerAudioCue(
  kind: TrainerCueKind,
  enabled: boolean
): void {
  if (!enabled) return;
  try {
    const ctx = getOrCreateAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }

    const now = ctx.currentTime;
    const [firstHz, secondHz] =
      kind === 'activate' ? [740, 988] : [520, 392];

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(firstHz, now);
    osc.frequency.setValueAtTime(secondHz, now + 0.055);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.06, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.125);
  } catch {
    // Non-fatal in headless browsers or restricted audio policies
  }
}
