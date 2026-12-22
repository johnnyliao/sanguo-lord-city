/** Walking clips: the stock R15 walk and idle (the server cannot read client/animIds.ts). Walk speed scales with 16 studs/s. */
const WALK_ANIM = "rbxassetid://507777826";
/** For bodies whose arms are free: the walk clip above throws a chibi general's arms out sideways (fine only under a chain). */
export const RUN_ANIM = "rbxassetid://913376220";
const IDLE_ANIM = "rbxassetid://507766388";
const WALK_REF_SPEED = 16;
const WALK_MIN_SPEED = 0.5;

/** The walking clips of one escorted general: an Animator on its Humanoid, the two tracks and the speed link. */
export interface Pose {
	animator: Animator;
	walk: AnimationTrack;
	idle: AnimationTrack;
	running: RBXScriptConnection;
}

/**
 * Gives the general an Animator (unless its model has one) and starts the idle clip. The walk clip plays while the Humanoid
 * runs, at the speed it runs. The Animator is on the server, so every client sees the same clips.
 */
export function startWalkPose(hum: Humanoid, clip = WALK_ANIM): Pose {
	let animator = hum.FindFirstChildOfClass("Animator");
	if (animator === undefined) {
		animator = new Instance("Animator");
		animator.Parent = hum;
	}
	const walkAnim = new Instance("Animation");
	walkAnim.AnimationId = clip;
	walkAnim.Parent = animator;
	const idleAnim = new Instance("Animation");
	idleAnim.AnimationId = IDLE_ANIM;
	idleAnim.Parent = animator;
	const walk = animator.LoadAnimation(walkAnim);
	const idle = animator.LoadAnimation(idleAnim);
	walk.Priority = Enum.AnimationPriority.Movement;
	idle.Priority = Enum.AnimationPriority.Idle;
	walk.Looped = true;
	idle.Looped = true;
	idle.Play();
	const running = hum.Running.Connect((speed) => {
		if (speed > WALK_MIN_SPEED) {
			if (!walk.IsPlaying) {
				idle.Stop();
				walk.Play();
			}
			walk.AdjustSpeed(speed / WALK_REF_SPEED);
		} else if (!idle.IsPlaying) {
			walk.Stop();
			idle.Play();
		}
	});
	return { animator, walk, idle, running };
}
