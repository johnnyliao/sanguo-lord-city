/** The real box of each custom interaction prompt on screen (promptUi.client.ts), in viewport pixels: centre and half sizes.
 * labelPriority reads it, so names keep clear of the prompt. Captures keep their own UI and are not listed here. */
export const promptBoxes = new Map<ProximityPrompt, { x: number; y: number; w: number; h: number }>();
