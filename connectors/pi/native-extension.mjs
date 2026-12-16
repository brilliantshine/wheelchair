import { createRequire } from 'node:module';

export default function register(pi) {
  const client = createRequire(import.meta.url)('../../machine/lib/native/tool-client.js')
    .connect(process.env.WHEELCHAIR_TOOL_FILE);
  // A completed handoff stays in Pi's conversation history. Do not offer
  // its page tools on subsequent user turns. Actual access still requires
  // the active runner's turn, handoff ID and marker.
  const context = new Set(['wheelchair_read_context', 'wheelchair_ack_context']);
  let allowed;
  pi.on('before_agent_start', event => {
    const current = pi.getActiveTools();
    allowed ??= current.filter(name => context.has(name));
    const handoff = /^\[wc:role\] Read private handoff [a-f0-9-]+ /.test(event.prompt || '');
    const ordinary = current.filter(name => !context.has(name));
    pi.setActiveTools(handoff ? [...ordinary, ...allowed] : ordinary);
  });
  for (const tool of client.tools) {
    pi.registerTool({
      name: tool.name, label: tool.name, description: tool.description,
      promptSnippet: tool.description,
      promptGuidelines: [
        'When asked to use ' + tool.name + ', invoke it through the tool interface and wait for the result. Printing a call as text does not execute it.',
        ...(tool.name === 'wheelchair_session_history' ? [
          'Each request for current history needs a fresh wheelchair_session_history call, even if a previous request was identical.',
        ] : []),
      ],
      parameters: tool.inputSchema,
      async execute(id, args) { return client.execute(tool.name, args, id); },
    });
  }
}
