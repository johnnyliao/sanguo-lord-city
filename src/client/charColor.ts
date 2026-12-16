/** Bright signature colour per character (weapon trail and effect tint). */
export const CHAR_COLOR: Record<string, Color3> = {
	guanyu: Color3.fromRGB(70, 255, 120),
	zhangfei: Color3.fromRGB(255, 120, 40),
	zhaoyun: Color3.fromRGB(255, 235, 120),
	zhugeliang: Color3.fromRGB(110, 230, 255),
	machao: Color3.fromRGB(255, 200, 60),
	zhangliao: Color3.fromRGB(190, 110, 255),
	simayi: Color3.fromRGB(170, 90, 255),
	xuchu: Color3.fromRGB(255, 140, 30),
	caocao: Color3.fromRGB(90, 160, 255),
	sunce: Color3.fromRGB(60, 210, 255),
	zhenji: Color3.fromRGB(170, 235, 255),
	xiaoqiao: Color3.fromRGB(255, 130, 200),
	daqiao: Color3.fromRGB(255, 110, 230),
	sunquan: Color3.fromRGB(255, 90, 80),
	zhouyu: Color3.fromRGB(255, 80, 60),
};

export function colorOf(charId: string): Color3 {
	return CHAR_COLOR[charId] ?? Color3.fromRGB(255, 255, 255);
}
