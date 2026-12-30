// 張角關鍵姿勢：各關節在父部件座標的角度（度，X 前後、Y 左右轉、Z 側傾）與身體下沉量。
// 由解算器產生（docs/ref/zhangjiao-boss/poses.lua），要改姿勢請改那邊的手部目標再重新產生。

export type MagePoseName = "ascend" | "drink" | "idle" | "rub" | "sealThrow" | "sealWind" | "stagger" | "thunder" | "thunderHit" | "transform" | "walk";
export type MageJointName =
	| "Waist"
	| "Neck"
	| "LeftShoulder"
	| "LeftElbow"
	| "LeftWrist"
	| "RightShoulder"
	| "RightElbow"
	| "RightWrist"
	| "LeftHip"
	| "LeftKnee"
	| "LeftAnkle"
	| "RightHip"
	| "RightKnee"
	| "RightAnkle";

export interface MagePose {
	readonly drop: number;
	readonly joints: Record<MageJointName, readonly [number, number, number]>;
}

export const MAGE_POSES: Record<MagePoseName, MagePose> = {
	// 太平天雷：飄在半空、仰頭、舉杖托掌，雙腿自然垂下。上半身取自 transform 與 thunder，腿為手調。
	ascend: {
		drop: 0,
		joints: {
			Waist: [12, 0, 0],
			Neck: [20, 0, 0],
			LeftShoulder: [122.5, 0, 0],
			LeftElbow: [7.5, 0, 0],
			LeftWrist: [-30, 0, 0],
			RightShoulder: [45, 56.3, 40],
			RightElbow: [22.5, 0, 0],
			RightWrist: [18.3, 11.6, -31.1],
			LeftHip: [16, 0, 0],
			LeftKnee: [-42, 0, 0],
			LeftAnkle: [-28, 0, 0],
			RightHip: [-6, 0, 0],
			RightKnee: [-22, 0, 0],
			RightAnkle: [-32, 0, 0],
		},
	},
	drink: {
		drop: 0.035,
		joints: {
			Waist: [10, 0, 0],
			Neck: [36, 0, -8],
			LeftShoulder: [2.5, -96.3, -78.8],
			LeftElbow: [0, -13.8, 0],
			LeftWrist: [50, 0, 0],
			RightShoulder: [10, 1.3, -8.8],
			RightElbow: [2.5, 47.5, 0],
			RightWrist: [15.4, 42.9, 5.1],
			LeftHip: [20, 0, 0],
			LeftKnee: [-24, 0, 0],
			LeftAnkle: [10, 0, 0],
			RightHip: [20, 0, 0],
			RightKnee: [-24, 0, 0],
			RightAnkle: [10, 0, 0],
		},
	},
	idle: {
		drop: 0.035,
		joints: {
			Waist: [-42, 0, 0],
			Neck: [41, 0, 9],
			LeftShoulder: [18.8, -107.5, -30],
			LeftElbow: [0, -16.3, 0],
			LeftWrist: [22, 0, 0],
			RightShoulder: [12.5, 13.8, 1.3],
			RightElbow: [58.8, 55, 0],
			RightWrist: [10.1, 26.4, 4.8],
			LeftHip: [20, 0, 0],
			LeftKnee: [-24, 0, 0],
			LeftAnkle: [10, 0, 0],
			RightHip: [20, 0, 0],
			RightKnee: [-24, 0, 0],
			RightAnkle: [10, 0, 0],
		},
	},
	rub: {
		drop: 0.035,
		joints: {
			Waist: [-48, 10, 0],
			Neck: [46, -10, 20],
			LeftShoulder: [1.3, -123.8, -65],
			LeftElbow: [0, -15, 0],
			LeftWrist: [45, 0, 0],
			RightShoulder: [-7.5, 0, 0],
			RightElbow: [85, 70, 0],
			RightWrist: [10.9, 17.4, 5.4],
			LeftHip: [20, 0, 0],
			LeftKnee: [-24, 0, 0],
			LeftAnkle: [10, 0, 0],
			RightHip: [20, 0, 0],
			RightKnee: [-24, 0, 0],
			RightAnkle: [10, 0, 0],
		},
	},
	sealThrow: {
		drop: 0.102,
		joints: {
			Waist: [-42, -30, 0],
			Neck: [40, 28, 0],
			LeftShoulder: [22.5, -67.5, -70],
			LeftElbow: [11.3, 0, 0],
			LeftWrist: [-10, 0, 0],
			RightShoulder: [20, 20, -20],
			RightElbow: [37.5, 38.8, 0],
			RightWrist: [34.5, 61.6, -4.3],
			LeftHip: [40, 0, 0],
			LeftKnee: [-32, 0, 0],
			LeftAnkle: [-2, 0, 0],
			RightHip: [-8, 0, 0],
			RightKnee: [-22, 0, 0],
			RightAnkle: [26, 0, 0],
		},
	},
	sealWind: {
		drop: 0.035,
		joints: {
			Waist: [-18, 40, 0],
			Neck: [20, -36, 8],
			LeftShoulder: [63.8, -85, 0],
			LeftElbow: [0, -15, 0],
			LeftWrist: [10, 0, 0],
			RightShoulder: [-62.5, -20, -45],
			RightElbow: [90, 50, 0],
			RightWrist: [30.9, 53, 3.9],
			LeftHip: [20, 0, 0],
			LeftKnee: [-24, 0, 0],
			LeftAnkle: [10, 0, 0],
			RightHip: [20, 0, 0],
			RightKnee: [-24, 0, 0],
			RightAnkle: [10, 0, 0],
		},
	},
	stagger: {
		drop: 0.096,
		joints: {
			Waist: [46, 16, 8],
			Neck: [-40, -12, -14],
			LeftShoulder: [53.8, -41.3, 0],
			LeftElbow: [7.5, 0, 0],
			LeftWrist: [0, 0, 0],
			RightShoulder: [-10, -20, 20],
			RightElbow: [25, 0, 0],
			RightWrist: [44.6, 30.4, -32.5],
			LeftHip: [34, 0, 0],
			LeftKnee: [-20, 0, 0],
			LeftAnkle: [-4, 0, 0],
			RightHip: [-24, 0, 0],
			RightKnee: [-26, 0, 0],
			RightAnkle: [34, 0, 0],
		},
	},
	thunder: {
		drop: 0.035,
		joints: {
			Waist: [2, -8, 0],
			Neck: [18, 6, 0],
			LeftShoulder: [36.3, -20, -60],
			LeftElbow: [30, 0, 0],
			LeftWrist: [-20, 0, 0],
			RightShoulder: [45, 56.3, 40],
			RightElbow: [22.5, 0, 0],
			RightWrist: [18.3, 11.6, -31.1],
			LeftHip: [20, 0, 0],
			LeftKnee: [-24, 0, 0],
			LeftAnkle: [10, 0, 0],
			RightHip: [20, 0, 0],
			RightKnee: [-24, 0, 0],
			RightAnkle: [10, 0, 0],
		},
	},
	thunderHit: {
		drop: 0.129,
		joints: {
			Waist: [-58, 6, 0],
			Neck: [52, 0, -4],
			LeftShoulder: [6.3, -72.5, -58.8],
			LeftElbow: [22.5, -7.5, 0],
			LeftWrist: [-30, 0, 0],
			RightShoulder: [105, 27.5, -20],
			RightElbow: [-5, 10, 0],
			RightWrist: [-6.3, 37.4, -22.4],
			LeftHip: [46, 0, 0],
			LeftKnee: [-44, 0, 0],
			LeftAnkle: [4, 0, 0],
			RightHip: [-6, 0, 0],
			RightKnee: [-30, 0, 0],
			RightAnkle: [30, 0, 0],
		},
	},
	transform: {
		drop: 0.035,
		joints: {
			Waist: [16, 0, 0],
			Neck: [22, 0, 0],
			LeftShoulder: [122.5, 0, 0],
			LeftElbow: [7.5, 0, 0],
			LeftWrist: [-30, 0, 0],
			RightShoulder: [37.5, 26.3, 41.3],
			RightElbow: [25, 1.3, 0],
			RightWrist: [20.3, 20.1, -35],
			LeftHip: [20, 0, 0],
			LeftKnee: [-24, 0, 0],
			LeftAnkle: [10, 0, 0],
			RightHip: [20, 0, 0],
			RightKnee: [-24, 0, 0],
			RightAnkle: [10, 0, 0],
		},
	},
	walk: {
		drop: 0.117,
		joints: {
			Waist: [-56, 0, 0],
			Neck: [54, 0, 4],
			LeftShoulder: [-12.5, -32.5, 16.3],
			LeftElbow: [85, -82.5, 0],
			LeftWrist: [10, 0, 0],
			RightShoulder: [-7.5, 2.5, 40],
			RightElbow: [100, 35, 0],
			RightWrist: [10.2, 9, -12],
			LeftHip: [42, 0, 0],
			LeftKnee: [-30, 0, 0],
			LeftAnkle: [-6, 0, 0],
			RightHip: [-14, 0, 0],
			RightKnee: [-22, 0, 0],
			RightAnkle: [26, 0, 0],
		},
	},
};
