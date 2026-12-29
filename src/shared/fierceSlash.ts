// 蓄力斬擊，三連參數見 docs/THIRD-PARTY.md。
export const FIERCE = {
	cooldown: 8, duration: 1.58,
	cuts: [
		{ at: 0.62, radius: 7.2, roll: 0.26, dir: -1, damage: 13, guard: 4, push: 3 },
		{ at: 0.88, radius: 7.68, roll: -0.26, dir: 1, damage: 15, guard: 5, push: 3 },
		{ at: 1.18, radius: 9.12, roll: -0.04, dir: -1, damage: 22, guard: 7, push: 6 },
	],
};
