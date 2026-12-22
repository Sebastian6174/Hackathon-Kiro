// Motor ligero de audio para Inicio: tonos mágicos al abrir y cerrar la flor de Iris 3D (Web Audio API, 100 % offline).

let audioCtx: AudioContext | null = null;

function obtenerContexto(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === "suspended") {
    void audioCtx.resume().catch(() => undefined);
  }
  return audioCtx;
}

function tocarTono(
  frecuenciaInicio: number,
  frecuenciaFin: number,
  duracionSeg: number,
  volumen: number,
  tipo: OscillatorType = "sine",
  retrasoSeg = 0,
  corteHz = 2400,
): void {
  const ctx = obtenerContexto();
  if (!ctx) return;

  const ahora = ctx.currentTime + 0.025 + retrasoSeg;
  const osc = ctx.createOscillator();
  const ganancia = ctx.createGain();
  const filtro = ctx.createBiquadFilter();

  osc.type = tipo;
  osc.frequency.setValueAtTime(frecuenciaInicio, ahora);
  if (frecuenciaFin !== frecuenciaInicio) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, frecuenciaFin), ahora + duracionSeg);
  }

  filtro.type = "lowpass";
  filtro.frequency.setValueAtTime(corteHz, ahora);

  ganancia.gain.setValueAtTime(0.0001, ahora);
  ganancia.gain.linearRampToValueAtTime(volumen, ahora + 0.045);
  ganancia.gain.exponentialRampToValueAtTime(0.0001, ahora + duracionSeg);

  osc.connect(filtro);
  filtro.connect(ganancia);
  ganancia.connect(ctx.destination);

  osc.start(ahora);
  osc.stop(ahora + duracionSeg + 0.04);
}

/** Arpegio mágico ascendente y cristalino al abrir la flor de Iris en 3D. */
export function reproducirSonidoFlorApertura(permitido = true): void {
  if (!permitido) return;
  const notas: Array<[number, number, number, number]> = [
    [523.25, 0.0, 0.55, 0.026], // C5
    [659.25, 0.065, 0.58, 0.024], // E5
    [783.99, 0.13, 0.62, 0.022], // G5
    [987.77, 0.195, 0.68, 0.02], // B5
    [1174.66, 0.26, 0.78, 0.017], // D6
    [1567.98, 0.34, 0.92, 0.012], // G6 destello final
  ];
  for (const [freq, delay, dur, vol] of notas) {
    tocarTono(freq, freq * 1.004, dur, vol, "sine", delay, 3200);
    tocarTono(freq * 2, freq * 2, dur * 0.6, vol * 0.24, "sine", delay + 0.015, 3800);
  }
}

/** Cascada mágica descendente y serena al plegar la flor de Iris en capullo. */
export function reproducirSonidoFlorCierre(permitido = true): void {
  if (!permitido) return;
  const notas: Array<[number, number, number, number]> = [
    [1174.66, 0.0, 0.45, 0.018], // D6
    [987.77, 0.075, 0.48, 0.02], // B5
    [783.99, 0.15, 0.52, 0.022], // G5
    [659.25, 0.225, 0.58, 0.021], // E5
    [523.25, 0.31, 0.72, 0.023], // C5 reposo cálido
  ];
  for (const [freq, delay, dur, vol] of notas) {
    tocarTono(freq, freq * 0.996, dur, vol, "sine", delay, 2200);
  }
}
