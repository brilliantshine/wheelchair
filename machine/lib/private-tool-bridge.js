'use strict';

const { serve } = require('./mcp-stdio');
const {
  PRIVATE_TOOLS_RESERVED,
  defaultSocketPath,
  isPlainObject,
  validateCallArgs,
  callBroker,
} = require('./private-secret');

const args = process.argv.slice(2);
let socketOverride = null;
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--socket') {
    socketOverride = args[++i];
  }
}

const socketPath = () => defaultSocketPath(socketOverride);

const tools = [
  {
    name: 'list',
    description: 'List approved private tools, current revisions, operations, argument schemas, and grant availability.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    call: async input => {
      if (input !== undefined && (!isPlainObject(input) || Object.keys(input).length > 0)) {
        return { text: JSON.stringify({ ok: false, error: 'list takes no arguments' }), isError: true };
      }
      try {
        const res = await callBroker(socketPath(), 'list', {});
        return { text: JSON.stringify(res.body), isError: !res.body.ok };
      } catch (error) {
        return { text: JSON.stringify({ ok: false, error: error.message || 'private secret service unavailable' }), isError: true };
      }
    },
  },
  {
    name: 'call',
    description: 'Invoke an approved private tool operation with exact tool_id, revision, operation_id, and approved args.',
    inputSchema: {
      type: 'object',
      properties: {
        tool_id: { type: 'string', description: 'Approved private tool ID' },
        revision: { type: 'string', description: 'Exact current approved revision' },
        operation_id: { type: 'string', description: 'Approved operation ID' },
        args: {
          type: 'object',
          description: 'Operation arguments: { path?, query?, body? }',
          properties: {
            path: { type: 'object' },
            query: { type: 'object' },
            body: { type: 'object' },
          },
          additionalProperties: false,
        },
      },
      required: ['tool_id', 'revision', 'operation_id'],
      additionalProperties: false,
    },
    call: async input => {
      if (!isPlainObject(input)) {
        return { text: JSON.stringify({ ok: false, error: 'arguments must be a JSON object', unknown_outcome: false }), isError: true };
      }
      for (const key of Object.keys(input)) {
        if (!['tool_id', 'revision', 'operation_id', 'args'].includes(key)) {
          return { text: JSON.stringify({ ok: false, error: `unexpected argument: ${key}`, unknown_outcome: false }), isError: true };
        }
      }
      if (typeof input.tool_id !== 'string' || !input.tool_id.trim()) {
        return { text: JSON.stringify({ ok: false, error: 'tool_id is required', unknown_outcome: false }), isError: true };
      }
      if (typeof input.revision !== 'string' || !input.revision.trim()) {
        return { text: JSON.stringify({ ok: false, error: 'revision is required', unknown_outcome: false }), isError: true };
      }
      if (typeof input.operation_id !== 'string' || !input.operation_id.trim()) {
        return { text: JSON.stringify({ ok: false, error: 'operation_id is required', unknown_outcome: false }), isError: true };
      }
      let callArgs;
      try {
        callArgs = validateCallArgs(input.args);
      } catch (error) {
        return { text: JSON.stringify({ ok: false, error: error.message, unknown_outcome: false }), isError: true };
      }
      try {
        const res = await callBroker(socketPath(), 'call', {
          tool_id: input.tool_id,
          revision: input.revision,
          operation_id: input.operation_id,
          args: callArgs,
        });
        const body = res.body;
        if (body.ok) {
          if (!Number.isInteger(body.http_status) || typeof body.data_available !== 'boolean') {
            return {
              text: JSON.stringify({ ok: false, error: 'private secret service returned invalid call response', unknown_outcome: true }),
              isError: true,
            };
          }
          const payload = {
            ok: true,
            http_status: body.http_status,
            data_available: body.data_available,
            data: body.data_available ? (body.data ?? null) : null,
          };
          return { text: JSON.stringify(payload), isError: body.http_status >= 400 };
        }
        return {
          text: JSON.stringify({
            ok: false,
            error: body.error || 'private-call failed',
            unknown_outcome: Boolean(body.unknown_outcome),
          }),
          isError: true,
        };
      } catch (error) {
        return {
          text: JSON.stringify({
            ok: false,
            error: error.message || 'private secret service unavailable',
            unknown_outcome: Boolean(error.unknown_outcome),
          }),
          isError: true,
        };
      }
    },
  },
];

serve({
  name: PRIVATE_TOOLS_RESERVED,
  version: '1',
  tools,
  onClose: () => { process.exit(0); },
});
