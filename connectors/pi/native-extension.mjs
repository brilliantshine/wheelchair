import { createRequire } from 'node:module';

export default function register(pi) {
  const client = createRequire(import.meta.url)('../../machine/lib/native/tool-client.js')
    .connect(process.env.WHEELCHAIR_TOOL_FILE);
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
