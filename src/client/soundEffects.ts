class SoundManager {
  private ctx: AudioContext | null = null;
  private enabled = false;

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (enabled && typeof window !== 'undefined' && !this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  private playTone(
    freq: number,
    durationMs: number,
    type: OscillatorType = 'triangle',
    volume = 0.08,
    endFreq?: number
  ) {
    if (!this.enabled || !this.ctx) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + durationMs / 1000);
    }
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationMs / 1000);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + durationMs / 1000);
  }

  bidPlaced(isHuman: boolean) {
    this.playTone(isHuman ? 660 : 520, 120, 'triangle', 0.08, isHuman ? 880 : 620);
  }

  countdownTick(urgent: boolean) {
    this.playTone(urgent ? 940 : 440, 70, 'sine', urgent ? 0.07 : 0.04);
  }

  gavelSold() {
    this.playTone(523.25, 160, 'triangle', 0.09);
    setTimeout(() => this.playTone(659.25, 160, 'triangle', 0.09), 110);
    setTimeout(() => this.playTone(783.99, 260, 'triangle', 0.1), 220);
  }

  gavelUnsold() {
    this.playTone(240, 220, 'sawtooth', 0.06, 140);
  }
}

export const soundFX = new SoundManager();
