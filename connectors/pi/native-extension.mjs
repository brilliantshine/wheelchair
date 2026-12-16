import { createRequire } from 'node:module';

export default function register(pi) {
  const client = createRequire(import.meta.url)('../../machine/lib/native/tool-client.js')
    .connect(process.env.WHEELCHAIR_TOOL_FILE);
  for (const tool of client.tools) {
    pi.registerTool({
      name: tool.name, label: tool.name, description: tool.description,
      parameters: tool.inputSchema,
      async execute(id, args) { return client.execute(tool.name, args, id); },
    });
  }
}
