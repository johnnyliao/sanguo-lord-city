// 冷卻跟著武將走，換招、收回或改派守城都不重置。
const cooling = new Set<string>();
export function beginGeneralSkill(id: string, seconds: number) {
	if (cooling.has(id)) return false;
	cooling.add(id);
	task.delay(seconds, () => { cooling.delete(id); });
	return true;
}
