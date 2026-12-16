// PreToolUse：只有 studio-checker 子代理可以截 Studio 畫面，主 agent 一律擋下。
let raw = '';
process.stdin.on('data', (c) => (raw += c));
process.stdin.on('end', () => {
  let input = {};
  try { input = JSON.parse(raw); } catch {}
  if (input.agent_type === 'studio-checker') process.exit(0);
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason:
        '主 agent 禁止自己截圖（太燒 token）。請派 studio-checker 子代理，給它 YES/NO 檢查清單，只收文字結論。',
    },
  }));
});
