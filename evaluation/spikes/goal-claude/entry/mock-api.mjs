// Loopback Messages API that replays a scripted worker, so the real Claude Code host can be tested without a model.
import { appendFileSync } from 'node:fs';
import { createServer } from 'node:http';

function text(content) {
  if (typeof content === 'string') return content;
  return (content ?? [])
    .map((block) => {
      if (block.text) return block.text;
      if (typeof block.content === 'string') return block.content;
      return Array.isArray(block.content) ? block.content.map((part) => part.text ?? '').join('\n') : '';
    })
    .join('\n');
}

function toolResult(messages, id) {
  for (const message of messages) {
    if (!Array.isArray(message.content)) continue;
    const block = message.content.find((item) => item.type === 'tool_result' && item.tool_use_id === id);
    if (block) return text([block]);
  }
  return null;
}

function context(messages) {
  const all = messages.map((message) => text(message.content)).join('\n');
  const invocation = /"([^"\n]+\/bin\/openplanr)" goal start --session ([0-9a-f-]{36})/u.exec(all);
  const started = toolResult(messages, 'toolu_start');
  return {
    cli: invocation?.[1],
    session: invocation?.[2],
    sealedDir: started ? /"sealedDir":"([^"]+)"/u.exec(started)?.[1] : undefined,
    all,
  };
}

function send(res, model, blocks) {
  const stop = blocks.some((block) => block.type === 'tool_use') ? 'tool_use' : 'end_turn';
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const event = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  event('message_start', {
    message: {
      id: `msg_${Date.now()}`,
      type: 'message',
      role: 'assistant',
      model,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    },
  });
  blocks.forEach((block, index) => {
    if (block.type === 'text') {
      event('content_block_start', { index, content_block: { type: 'text', text: '' } });
      event('content_block_delta', { index, delta: { type: 'text_delta', text: block.text } });
    } else {
      event('content_block_start', {
        index,
        content_block: { type: 'tool_use', id: block.id, name: block.name, input: {} },
      });
      event('content_block_delta', {
        index,
        delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) },
      });
    }
    event('content_block_stop', { index });
  });
  event('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 5 } });
  event('message_stop', {});
  res.end();
}

/** Starts the mock; `scenario` maps the request's context to the next assistant blocks. */
// A scripted step that cannot run, such as one after a denied `goal start`, ends the turn
// with APP_BLOCKED naming the error, so the run records it instead of crashing the mock.
function scripted(scenario, role, turn, messages) {
  try {
    return scenario[role](turn, context(messages), messages) ?? [{ type: 'text', text: 'APP_READY' }];
  } catch (error) {
    return [{ type: 'text', text: `APP_BLOCKED scripted step ${turn} failed: ${error.message}` }];
  }
}

export function startMockApi({ scenario, log }) {
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : {};
      if (!req.url.startsWith('/v1/messages')) {
        res.writeHead(404).end('{}');
        return;
      }
      if (req.url.startsWith('/v1/messages/count_tokens')) {
        res.writeHead(200, { 'content-type': 'application/json' }).end('{"input_tokens":100}');
        return;
      }
      const messages = body.messages ?? [];
      const system = text(body.system ?? '');
      const role = !body.tools?.length ? 'aux' : system.includes('cc_is_subagent=true') ? 'subagent' : 'main';
      const turn = messages.filter((message) => message.role === 'assistant').length;
      const blocks =
        role === 'aux' ? [{ type: 'text', text: 'ok' }] : scripted(scenario, role, turn, messages);
      appendFileSync(log, `${JSON.stringify({ role, turn, blocks })}\n`);
      const failure = blocks.find((block) => block.type === 'api_error');
      if (failure) {
        res.writeHead(failure.status, { 'content-type': 'application/json' }).end(
          JSON.stringify({ type: 'error', error: { type: failure.error, message: failure.message } }),
        );
        return;
      }
      if (body.stream) send(res, body.model, blocks);
      else
        res.writeHead(200, { 'content-type': 'application/json' }).end(
          JSON.stringify({
            id: 'msg_mock',
            type: 'message',
            role: 'assistant',
            model: body.model,
            content: blocks,
            stop_reason: 'end_turn',
            stop_sequence: null,
            usage: { input_tokens: 10, output_tokens: 5 },
          }),
        );
    });
  });
  return new Promise((resolveServer) =>
    server.listen(0, '127.0.0.1', () => resolveServer({ server, port: server.address().port })),
  );
}
