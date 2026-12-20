// mutationFx supplies one clock sample to all nearby models in a frame.
const pulse = { beat: 0, surge: 0, burst: 0 };
let sampledAt = -1;

function envelope(time: number, peak: number, attack: number, release: number): number {
	const d = (time - peak) / (time < peak ? attack : release);
	const x = math.max(0, 1 - math.abs(d));
	return x * x * (3 - 2 * x);
}

export function demonPulse(t: number): Readonly<typeof pulse> {
	if (t !== sampledAt) {
		sampledAt = t;
		const phase = t % 4;
		const first = envelope(phase, 0.62, 0.32, 0.43);
		const second = envelope(phase, 1.2, 0.24, 0.88);
		pulse.beat = math.max(0.7 * first, second);
		pulse.surge = math.max(first * 0.8, second);
		// A monotonic edge for each pupil minimum, independent of frame rate.
		pulse.burst = math.floor(t / 4) * 2 + (phase >= 1.2 ? 2 : phase >= 0.62 ? 1 : 0);
	}
	return pulse;
}
