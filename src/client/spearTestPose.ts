// [TEST ONLY test/spear-3way-compare] Routes a lord's spear swing to the pose driver of that player's spear test mode.
// Switching mode destroys the running driver (joints restored, weapon overlay and ribbon reset, grip shift back to 0),
// so no stroke or rear-grip offset of the previous set is left on the body.
import { createSpearClipPose as createMainPose, type SpearClipPose } from "./spearClipPose";
import { createSpearClipPosePr42 } from "./spearPosePr42";
import { createSpearClipPoseV6 } from "./spearPoseV6";
import { onSpearTestModeChanged, spearModeOfModel } from "./spearTestClient";
import type { SpearTestMode } from "shared/spearTestMode";

const FACTORY: Record<SpearTestMode, (model: Model) => SpearClipPose> = {
	main: createMainPose,
	pr42: createSpearClipPosePr42,
	v6: createSpearClipPoseV6,
};

export function createSpearTestPose(model: Model): SpearClipPose {
	let mode = spearModeOfModel(model);
	let driver = FACTORY[mode](model);
	const sync = () => {
		const want = spearModeOfModel(model);
		if (want === mode) return;
		driver.destroy();
		mode = want;
		driver = FACTORY[mode](model);
	};
	const unhook = onSpearTestModeChanged(sync);
	return {
		play(n, clock, ultimate) {
			sync();
			driver.play(n, clock, ultimate);
		},
		destroy() {
			unhook();
			driver.destroy();
		},
	};
}
