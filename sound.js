const IMPACTS = {
  cue: {
    duration: 0.075, noise: [0.40, 0.004, 0.70],
    modes: [[475, 0.24, 0.017], [1210, 0.41, 0.009], [2650, 0.17, 0.004]],
  },
  ball: {
    duration: 0.066, noise: [0.27, 0.0022, 0.88],
    modes: [[1270, 0.21, 0.012], [2310, 0.42, 0.009], [3580, 0.31, 0.006], [5730, 0.14, 0.003]],
  },
  rail: {
    duration: 0.105, noise: [0.25, 0.009, 0.16],
    modes: [[154, 0.55, 0.022], [285, 0.32, 0.018], [618, 0.15, 0.011], [1825, 0.07, 0.004]],
  },
  drop: {
    duration: 0.19, noise: [0.31, 0.014, 0.07],
    modes: [[97, 0.58, 0.034], [186, 0.27, 0.023], [382, 0.12, 0.018]],
  },
  pocketBed: {
    duration: 0.12, noise: [0.44, 0.018, 0.22],
    modes: [[176, 0.34, 0.024], [429, 0.31, 0.019], [892, 0.14, 0.009]],
  },
};

function makeImpact(context, { duration, noise, modes }) {
  const rate = context.sampleRate;
  const buffer = context.createBuffer(1, Math.ceil(duration * rate), rate);
  const samples = buffer.getChannelData(0);
  const [noiseLevel, noiseDecay, brightness] = noise;
  const filter = 1 - Math.exp(-Math.PI * 1800 / rate);
  let low = 0;
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const time = i / rate;
    const white = Math.random() * 2 - 1;
    low += (white - low) * filter;
    const texture = low * (1 - brightness) + (white - low) * brightness;
    let sample = texture * noiseLevel * Math.exp(-time / noiseDecay);
    for (const [frequency, weight, decay] of modes) {
      sample += Math.sin(2 * Math.PI * frequency * time) * weight * Math.exp(-time / decay);
    }
    sample *= Math.min(1, time / 0.00025, (duration - time) / 0.012);
    samples[i] = sample;
    peak = Math.max(peak, Math.abs(sample));
  }
  for (let i = 0; i < samples.length; i += 1) samples[i] *= 0.92 / peak;
  return buffer;
}

function makeRoll(context) {
  const rate = context.sampleRate;
  const duration = 1.2;
  const buffer = context.createBuffer(1, Math.ceil(rate * duration), rate);
  const samples = buffer.getChannelData(0);
  const fineFilter = 1 - Math.exp(-Math.PI * 820 / rate);
  const softFilter = 1 - Math.exp(-Math.PI * 132 / rate);
  let fine = 0;
  let soft = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const time = i / rate;
    const white = Math.random() * 2 - 1;
    fine += (white - fine) * fineFilter;
    soft += (fine - soft) * softFilter;
    const fade = Math.min(1, time / 0.024, (duration - time) / 0.024);
    samples[i] = (fine * 0.72 - soft * 0.30) * fade;
  }
  return buffer;
}

function clamp(value, low, high) {
  return Math.max(low, Math.min(value, high));
}

export function createSound() {
  let context;
  let bus;
  let samples;
  let roll;
  let listener = { x: 0, y: 1.55, z: 2.42, yaw: 0 };
  let rollLevel = 0;

  function resume() {
    const Audio = window.AudioContext ?? window.webkitAudioContext;
    if (!Audio) return;
    if (!context) {
      try {
        context = new Audio();
      } catch {
        return;
      }
      bus = context.createGain();
      const compressor = context.createDynamicsCompressor();
      compressor.threshold.value = -16;
      compressor.knee.value = 16;
      compressor.ratio.value = 2.5;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.14;
      bus.connect(compressor).connect(context.destination);

      for (const [seconds, amount] of [[0.032, 0.081], [0.064, 0.036]]) {
        const delay = context.createDelay(0.10);
        const reflection = context.createGain();
        const filter = context.createBiquadFilter();
        delay.delayTime.value = seconds;
        reflection.gain.value = amount;
        filter.frequency.value = 2750;
        bus.connect(delay).connect(filter).connect(reflection).connect(compressor);
      }

      samples = Object.fromEntries(Object.entries(IMPACTS).map(([name, profile]) => [name, makeImpact(context, profile)]));
      const source = context.createBufferSource();
      const gain = context.createGain();
      const pan = context.createStereoPanner?.();
      source.buffer = makeRoll(context);
      source.loop = true;
      gain.gain.value = 0;
      source.connect(gain);
      if (pan) gain.connect(pan).connect(bus);
      else gain.connect(bus);
      source.start();
      roll = { source, gain, pan };
    }
    if (context.state === 'suspended' || context.state === 'interrupted') context.resume().catch(() => {});
  }

  function placement(x, z) {
    const dx = x - listener.x;
    const dz = z - listener.z;
    const distance = Math.hypot(dx, dz, listener.y - 0.83);
    const right = dx * Math.cos(listener.yaw) + dz * Math.sin(listener.yaw);
    return {
      volume: 1 / (1 + 0.31 * distance + 0.04 * distance * distance),
      pan: clamp(right / (0.55 + 0.85 * distance), -0.88, 0.88),
    };
  }

  function play(name, volume, rate, location, time) {
    if (context?.state !== 'running') return;
    const source = context.createBufferSource();
    const gain = context.createGain();
    const pan = context.createStereoPanner?.();
    source.buffer = samples[name];
    source.playbackRate.value = rate;
    gain.gain.value = volume * location.volume;
    source.connect(gain);
    if (pan) {
      pan.pan.value = location.pan;
      gain.connect(pan).connect(bus);
    } else gain.connect(bus);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      pan?.disconnect();
    };
    source.start(time);
  }

  function contact(event, ball, index) {
    if (context?.state !== 'running') return;
    const location = placement(event.x ?? ball?.x ?? 0, event.z ?? ball?.z ?? 0);
    const time = context.currentTime + 0.008 + clamp(event.time ?? index * 0.002, 0, 0.04);
    const speed = event.speed ?? 0;
    const energy = Math.pow(clamp(speed / 3.6, 0, 1), 0.61);
    const variation = 0.94 + 0.12 * Math.random();
    if (event.type === 'pocket') {
      play('rail', 0.11 + energy * 0.13, variation * 1.10, location, time);
      play('drop', 0.22 + energy * 0.13, variation, location, time + 0.035);
      play('pocketBed', 0.16 + energy * 0.09, variation * 0.88, location, time + 0.087);
    } else if (event.type === 'ball' || event.type === 'rail') {
      play(event.type, energy * (event.type === 'ball' ? 0.53 : 0.39), variation * (0.88 + 0.16 * energy), location, time);
    }
  }

  function update(camera, balls, playing) {
    listener = camera;
    if (context?.state !== 'running') return;
    let weighted = 0;
    let panned = 0;
    let topSpeed = 0;
    if (playing) {
      for (const ball of balls) {
        if (ball.pocketed) continue;
        const speed = Math.hypot(ball.vx, ball.vz);
        if (speed < 0.06) continue;
        const location = placement(ball.x, ball.z);
        const strength = Math.min(1, speed / 3) * location.volume;
        weighted += strength;
        panned += strength * location.pan;
        topSpeed = Math.max(topSpeed, speed);
      }
    }
    const level = Math.min(0.27, weighted * 0.12);
    if (level === 0 && rollLevel === 0) return;
    rollLevel = level;
    const time = context.currentTime;
    roll.gain.gain.setTargetAtTime(level, time, 0.09);
    roll.source.playbackRate.setTargetAtTime(0.69 + Math.min(topSpeed * 0.15, 0.61), time, 0.10);
    roll.pan?.pan.setTargetAtTime(weighted > 0 ? panned / weighted : 0, time, 0.10);
  }

  return {
    resume,
    hit(power, ball) {
      if (context?.state !== 'running') return;
      play('cue', 0.17 + power * 0.41, 0.94 + power * 0.11, placement(ball.x, ball.z), context.currentTime + 0.008);
    },
    contact,
    update,
  };
}
