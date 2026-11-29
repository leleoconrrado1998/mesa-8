export function createSound() {
  let context;
  let noise;
  let lastCollision = -1;

  function resume() {
    const Audio = window.AudioContext ?? window.webkitAudioContext;
    if (!Audio) return;
    if (!context) {
      context = new Audio();
      noise = context.createBuffer(1, Math.floor(context.sampleRate * 0.2), context.sampleRate);
      const samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i += 1) samples[i] = Math.random() * 2 - 1;
    }
    if (context.state === 'suspended') context.resume().catch(() => {});
  }

  function transient(frequency, volume, duration, texture) {
    if (context?.state !== 'running') return;
    const now = context.currentTime;
    const envelope = context.createGain();
    const tone = context.createOscillator();
    tone.type = 'sine';
    tone.frequency.setValueAtTime(frequency, now);
    tone.frequency.exponentialRampToValueAtTime(frequency * 0.68, now + duration);
    envelope.gain.setValueAtTime(volume, now);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    tone.connect(envelope).connect(context.destination);
    tone.start(now);
    tone.stop(now + duration);

    const strike = context.createBufferSource();
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = texture;
    filter.Q.value = 0.8;
    strike.buffer = noise;
    strike.connect(filter).connect(envelope);
    strike.start(now);
    strike.stop(now + duration);
  }

  return {
    resume,
    hit(power) {
      transient(360, 0.07 + power * 0.12, 0.052, 2400);
    },
    collision(speed, rail) {
      if (!context || context.currentTime - lastCollision < 0.022) return;
      lastCollision = context.currentTime;
      const volume = Math.min(0.13, speed * 0.048);
      transient(rail ? 185 : 690, volume, rail ? 0.055 : 0.036, rail ? 450 : 2000);
    },
    pocket() {
      transient(98, 0.135, 0.15, 340);
    },
  };
}
