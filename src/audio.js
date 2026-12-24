// Cents, not percent: pitch is logarithmic, so the same cent figure sounds like
// the same amount of variation high and low.
const TONE_JITTER_CENTS = 35;
// Semitone offsets the victory arpeggio may be transposed by.
const SUCCESS_KEYS = [-3, -2, 0, 2, 3, 5];
// The background loop: Am, F, C, G, one bar each, in eighths at 100 a minute.
const STEP_SECONDS = 0.3;
const MUSIC_LOOKAHEAD = 0.25;
const CHORDS = [[220, 261.63, 329.63], [174.61, 220, 261.63], [196, 261.63, 329.63], [196, 246.94, 293.66]];
const BASS = [110, 87.31, 130.81, 98];
const MELODY = [2, -1, 1, 2, -1, 0, 1, -1, 2, 1, -1, 0, -1, 1, 0, -1];

export class GameAudio {
  constructor() {
    this.context = null;
    this.muted = false;
    this.lastImpactAt = -1;
    this.musicOn = true;
    this.musicStep = 0;
    this.musicAt = 0;
    this.output = null;
  }

  // Everything meets here, so a win on top of a crash is squeezed, not clipped.
  destination() {
    if (this.output) return this.output;
    const { context } = this;
    if (!context.createDynamicsCompressor) return context.destination;
    this.output = context.createDynamicsCompressor();
    this.output.connect(context.destination);
    return this.output;
  }

  // Called every frame; it queues the next notes a quarter second ahead, so no
  // timer runs on and a hidden tab falls silent by itself.
  updateMusic(intense = false) {
    if (!this.context || this.muted || !this.musicOn || this.context.state === "suspended") return;
    const now = this.context.currentTime;
    if (this.musicAt < now) this.musicAt = now + 0.05;
    while (this.musicAt < now + MUSIC_LOOKAHEAD) {
      this.musicNotes(this.musicStep, this.musicAt - now, intense);
      this.musicStep = (this.musicStep + 1) % 64;
      this.musicAt += STEP_SECONDS;
    }
  }

  musicNotes(step, delay, intense) {
    const bar = Math.floor(step / 8) % 4, beat = step % 8, chord = CHORDS[bar];
    if (beat === 0 || beat === 5) this.tone({ frequency: BASS[bar], duration: 0.5, type: "triangle", volume: 0.034, delay, detune: 0 });
    // The second half of the loop leaves holes, so it breathes.
    const note = MELODY[step % 16];
    if (note >= 0 && (step < 32 || beat % 4 !== 2)) this.tone({ frequency: chord[note] * 2, duration: 0.24, type: "sine", volume: 0.02, delay, detune: 0 });
    if (intense) this.tone({ frequency: chord[step % 3] * 4, duration: 0.09, type: "triangle", volume: 0.011, delay, detune: 0 });
  }

  async unlock() {
    if (this.muted) return;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    if (!this.context) this.context = new AudioContextClass();
    if (this.context.state === "suspended") await this.context.resume();
  }

  setMuted(muted) {
    this.muted = muted;
    if (muted) this.context?.suspend().catch(() => {});
    else this.unlock().catch(() => {});
  }

  toggleMuted() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  handleGameEvent(event) {
    if (this.muted || !this.context) return;
    if (event.type === "launch") this.boing(.95 + Math.random() * .1);
    if (event.type === "impact") this.impact(event.speed, event.surface);
    if (event.type === "success") this.success(event.goalKind);
    if (event.type === "failure") this.failure();
    if (event.type === "move-complete") this.pop(240, 0.07);
    if (event.type === "stomp") this.impact(700, "block");
    if (event.type === "power") {
      if (event.kind === "split") { this.pop(620, .08); this.pop(820, .07); }
      if (event.kind === "ram") { this.noise(.18, .08); this.pop(160, .1); }
      if (event.kind === "blast") { this.noise(.32, .14); this.impact(900, "block"); }
      if (event.kind === "drop") { this.pop(320, .1); this.pop(110, .12); }
    }
    if (event.type === "air-move") {
      this.tone({ frequency: 180, endFrequency: 850, duration: .16, type: "triangle", volume: .09 });
      this.noise(.06, .05);
    }
    // Falling pitch against the FIK's rising one: the ear hears which way you went.
    if (event.type === "dive-move") {
      this.tone({ frequency: 760, endFrequency: 90, duration: .2, type: "sawtooth", volume: .075 });
      this.tone({ frequency: 120, endFrequency: 58, duration: .26, type: "sine", volume: .09, delay: .05 });
      this.noise(.09, .06);
    }
    if (event.type === "collect") {
      this.pop(740, .09);
      this.tone({ frequency: 1100, duration: .12, volume: .05, delay: .08 });
    }
    if (event.type === "interaction") {
      if (event.kind === "portal") this.tone({ frequency: 820, endFrequency: 140, duration: .28, volume: .1 });
      if (event.kind === "break") { this.noise(.16, .1); this.pop(120, .06); }
      if (event.kind === "steam") { this.noise(.22, .04); this.pop(420, .1); }
      if (event.kind === "current") { this.noise(.18, .035); this.tone({ frequency: 260, endFrequency: 420, duration: .2, volume: .045 }); }
      if (event.kind === "bubble") { this.pop(510, .08); this.pop(680, .07); }
      if (event.kind === "gravity") this.tone({ frequency: 110, endFrequency: 190, duration: .24, type: "sine", volume: .055 });
      if (event.kind === "switch") { this.pop(560, .1); this.tone({ frequency: 880, duration: .13, volume: .06, delay: .1 }); }
    }
    if (event.type === "hint") {
      this.pop(540, 0.08);
      this.pop(760, 0.09);
    }
  }

  // Nothing a player hears more than twice should be byte-identical. Impacts and
  // the launch already varied; the miss, both in-flight moves, the star, the hint
  // and every interaction repeated exactly, and the miss is the sound you hear
  // most because missing is the default outcome.
  //
  // The jitter lives in the primitive, so all fourteen sounds inherit it instead
  // of fourteen call sites each rolling their own. +/-35 cents reads as a mouth
  // making the noise again, not as a wrong note; a few ms of timing scatter stops
  // layered partials from phase-locking into the same metallic ring every time.
  // `detune: 0` opts out where pitch carries meaning.
  tone({ frequency, endFrequency = frequency, duration, type = "sine", volume = 0.12, delay = 0, detune = TONE_JITTER_CENTS }) {
    if (!this.context || this.muted) return;
    // The scatter goes into the start time itself: added after `now` was read,
    // it never reached a single note.
    const now = this.context.currentTime + delay + (detune ? Math.random() * 0.006 : 0);
    const cents = detune ? (Math.random() * 2 - 1) * detune : 0;
    const shift = 2 ** (cents / 1200);
    frequency *= shift;
    endFrequency *= shift;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(Math.max(20, frequency), now);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), now + duration);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + Math.min(0.018, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    oscillator.connect(gain);
    gain.connect(this.destination());
    oscillator.start(now);
    oscillator.stop(now + duration + 0.02);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  }

  noise(duration = 0.08, volume = 0.08, delay = 0) {
    if (!this.context || this.muted) return;
    const sampleCount = Math.ceil(this.context.sampleRate * duration);
    const buffer = this.context.createBuffer(1, sampleCount, this.context.sampleRate);
    const channel = buffer.getChannelData(0);
    for (let index = 0; index < sampleCount; index += 1) {
      channel[index] = (Math.random() * 2 - 1) * Math.pow(1 - index / sampleCount, 1.8);
    }
    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    source.buffer = buffer;
    gain.gain.value = volume;
    source.connect(gain);
    gain.connect(this.destination());
    source.start(this.context.currentTime + delay);
    source.onended = () => { source.disconnect(); gain.disconnect(); };
  }

  boing(pitchScale = 1) {
    this.tone({ frequency: 155 * pitchScale, endFrequency: 430 * pitchScale, duration: 0.18, type: "triangle", volume: 0.14 });
    this.tone({ frequency: 310 * pitchScale, endFrequency: 115 * pitchScale, duration: 0.32, type: "sine", volume: 0.11, delay: 0.06 });
  }

  impact(speed = 300, surface = "ground") {
    if (this.context.currentTime - this.lastImpactAt < .075) return;
    this.lastImpactAt = this.context.currentTime;
    const amount = Math.min(1, Math.max(0.25, speed / 800));
    const base = (surface === "water" ? 175 : surface === "cushion" ? 220 : surface === "gate" ? 82 : 115) * (.94 + Math.random() * .12);
    this.tone({ frequency: base, endFrequency: base * 0.48, duration: 0.11 + amount * 0.08, type: "square", volume: 0.035 + amount * 0.07 });
    this.noise(0.045 + amount * 0.055, 0.03 + amount * 0.07);
    if (surface === "water") this.tone({ frequency: 620, endFrequency: 180, duration: 0.22, type: "sine", volume: 0.07 });
  }

  pop(frequency, duration) {
    this.tone({ frequency, endFrequency: frequency * 1.8, duration, type: "triangle", volume: 0.08 });
  }

  success(goalKind = "alarm") {
    // One key for the whole figure, picked fresh each win. Per-note jitter would
    // detune a chord against itself, which reads as a mistake rather than as life.
    const key = 2 ** (SUCCESS_KEYS[Math.floor(Math.random() * SUCCESS_KEYS.length)] / 12);
    [0, 0.09, 0.18, 0.31].forEach((delay, index) => {
      const notes = [392, 523.25, 659.25, 783.99];
      const note = notes[index] * key;
      this.tone({ frequency: note, endFrequency: note * 1.02, duration: 0.26, type: "triangle", volume: 0.085, delay, detune: 0 });
    });
    this.noise(0.22, 0.035, 0.16);

    const punchlines = {
      coffee: () => {
        this.tone({ frequency: 860, endFrequency: 1120, duration: 0.09, type: "sine", volume: 0.06, delay: 0.36 });
        this.tone({ frequency: 1040, endFrequency: 1360, duration: 0.08, type: "sine", volume: 0.05, delay: 0.45 });
      },
      sock: () => this.tone({ frequency: 245, endFrequency: 490, duration: 0.24, type: "triangle", volume: 0.055, delay: 0.35 }),
      remote: () => {
        this.tone({ frequency: 880, duration: 0.065, type: "square", volume: 0.035, delay: 0.36 });
        this.tone({ frequency: 1175, duration: 0.065, type: "square", volume: 0.03, delay: 0.45 });
      },
      toaster: () => {
        this.noise(0.07, 0.075, 0.35);
        this.tone({ frequency: 190, endFrequency: 420, duration: 0.16, type: "triangle", volume: 0.07, delay: 0.39 });
      },
      gnome: () => {
        this.tone({ frequency: 330, endFrequency: 510, duration: 0.12, type: "triangle", volume: 0.06, delay: 0.35 });
        this.tone({ frequency: 260, endFrequency: 690, duration: 0.19, type: "sine", volume: 0.05, delay: 0.45 });
      },
      "ice-cream": () => {
        this.tone({ frequency: 740, endFrequency: 980, duration: 0.12, type: "triangle", volume: 0.055, delay: 0.34 });
        this.tone({ frequency: 210, endFrequency: 160, duration: 0.16, type: "square", volume: 0.025, delay: 0.48 });
      },
      duck: () => {
        this.tone({ frequency: 310, endFrequency: 190, duration: 0.11, type: "square", volume: 0.045, delay: 0.35 });
        this.tone({ frequency: 350, endFrequency: 205, duration: 0.12, type: "square", volume: 0.04, delay: 0.49 });
      },
    };
    punchlines[goalKind]?.();
  }

  failure() {
    this.tone({ frequency: 210, endFrequency: 74, duration: 0.48, type: "sawtooth", volume: 0.045 });
    this.tone({ frequency: 123, endFrequency: 59, duration: 0.42, type: "triangle", volume: 0.07, delay: 0.08 });
  }
}
