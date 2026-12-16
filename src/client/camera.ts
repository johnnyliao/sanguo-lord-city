import * as fx from "./fx";

/**
 * Screen shake (main.client adds fx.shakeOffset every frame). intensity is the offset in studs at the start of the
 * shake (it decays to zero over duration seconds). Light 0.12, medium 0.3-0.4, heavy 0.7 keeps it subtle.
 */
export function shake(intensity: number, duration: number): void {
	fx.shake(intensity, duration);
}
