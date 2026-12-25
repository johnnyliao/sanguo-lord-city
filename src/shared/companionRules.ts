import { lordCombatStats, lordLevelOf } from "./rank";

// Field ultimates recharge by time. Faster recharge shortens the same timer on both peers.
export function rechargeTime(player: Player, seconds: number) {
	const id = player.GetAttribute("CompanionChar");
	const base = id === "simayi" ? seconds * 0.92 : id === "zhugeliang" ? seconds / 1.12 : seconds;
	return base / lordCombatStats(lordLevelOf(player)).ultChargeMult;
}

export const SUPPORT: Record<string, string> = {
	caocao: "掉金＋10%", zhaoyun: "移速＋5%", zhangliao: "攻速＋8%",
	zhugeliang: "大招回能＋12%", simayi: "大招冷卻－8%", zhangfei: "擊退＋20%",
	xuchu: "野怪傷害－8%", machao: "脫戰加速", zhenji: "每5秒回血5",
	zhouyu: "普攻燃燒", guanyu: "第4擊＋20%", sunce: "生命上限＋10%",
	sunquan: "每5秒護盾5", xiaoqiao: "藥水＋20%", daqiao: "起身更快",
};
