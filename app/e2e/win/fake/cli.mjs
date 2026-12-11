import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const [ai, command, subcommand] = process.argv.slice(2);
const send = value => console.log(JSON.stringify(value));

if (ai === 'codex' && command === 'login' && subcommand === 'status') {
  console.log('Logged in using ChatGPT');
} else if (ai === 'codex' && command === 'debug' && subcommand === 'models') {
  send({ models: [{ slug: 'gpt-6.2-sol', display_name: 'GPT-6.2-Sol', visibility: 'list', priority: 1 }] });
} else if (ai === 'agy' && command === 'models') {
  console.log('gemini-4-hydrogen-high\tGemini 4 Hydrogen (High)');
  console.log('gemini-4-hydrogen-low\tGemini 4 Hydrogen (Low)');
} else if (ai === 'claude' && command === 'auth' && subcommand === 'status') {
  send({ loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'max' });
} else if (ai === 'claude' && subcommand === '/model') {
  console.log('Current model: Opus 5.5');
} else if (ai === 'claude' && subcommand === '/usage') {
  console.log('Current session: 10% used (resets 6pm)');
} else if (ai === 'claude' && process.env.OFFICE_DATA_DIR) {
  for await (const chunk of process.stdin) void chunk;
  const finish = join(process.env.OFFICE_DATA_DIR, 'finish-turn');
  send({ type: 'system', subtype: 'init', session_id: '00000000-0000-4000-8000-000000000529' });
  send({ type: 'assistant', message: { content: [
    { type: 'tool_use', name: 'Bash', id: 'office-tool', input: { command: 'npm test -- --reporter=verbose' } },
  ] } });
  const deadline = Date.now() + 30000;
  while (!existsSync(finish) && Date.now() < deadline) await wait(100);
  const result = 'API Error: 529 Overloaded.';
  send({ type: 'assistant', error: 'server_error', message: { content: [{ type: 'text', text: result }] } });
  send({ type: 'result', subtype: 'success', is_error: true, api_error_status: 529, result });
  process.exitCode = 1;
} else {
  process.exitCode = 1;
}
