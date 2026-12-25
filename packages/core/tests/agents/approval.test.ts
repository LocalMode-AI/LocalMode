/**
 * @file approval.test.ts
 * @description Tests for human-in-the-loop tool approval gating
 * (agent-tool-approval capability). Exercises the public runAgent()/
 * createAgent() exports — the ReAct loop runs unmodified; mocks sit below
 * the claimed boundary (model + tools only).
 */
import { describe, it, expect, vi } from 'vitest';
import { createAgent, runAgent } from '../../src/agents/agent.js';
import { AgentError } from '../../src/errors/index.js';
import { createMockLanguageModelForAgent, createMockTool } from '../../src/testing/index.js';
import { defineTool } from '../../src/agents/index.js';
import type {
  AgentRunOptions,
  ToolApprovalRequest,
  ToolApprovalDecision,
  ToolDefinition,
} from '../../src/agents/types.js';

/** Deferred approval decision the test resolves manually. */
function createDeferredDecision() {
  let resolve!: (decision: ToolApprovalDecision) => void;
  const promise = new Promise<ToolApprovalDecision>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** A mock tool flagged requiresApproval: true. */
function createGatedTool(name = 'search', result: string = 'Found: data') {
  const tool = createMockTool(name, result);
  return Object.assign(tool, { requiresApproval: true });
}

describe('agent tool approval — gating', () => {
  it('pauses a flagged tool call: execute is not called while the decision is pending', async () => {
    const tool = createGatedTool('search', 'Found: quantum article');
    const model = createMockLanguageModelForAgent({
      actionSequence: [
        { type: 'tool_call', tool: 'search', args: { query: 'quantum' } },
        { type: 'finish', result: 'Done.' },
      ],
    });
    const deferred = createDeferredDecision();
    const requests: ToolApprovalRequest[] = [];

    const runPromise = runAgent({
      model: model as never,
      tools: [tool as never],
      prompt: 'Research quantum computing',
      onToolApproval: (request) => {
        requests.push(request);
        return deferred.promise;
      },
    });

    // Wait until the loop reaches the gate
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]).toEqual({
      toolName: 'search',
      args: { query: 'quantum' },
      stepIndex: 0,
    });

    // Give a (hypothetically broken) loop time to execute anyway — it must not
    await new Promise((r) => setTimeout(r, 25));
    expect(tool.callCount).toBe(0);

    deferred.resolve({ approved: true });
    const result = await runPromise;
    expect(tool.callCount).toBe(1);
    expect(result.finishReason).toBe('finish');
  });

  it('never consults the callback for unflagged tools', async () => {
    const tool = createMockTool('search', 'Found: info');
    const model = createMockLanguageModelForAgent({
      actionSequence: [
        { type: 'tool_call', tool: 'search', args: { query: 'x' } },
        { type: 'finish', result: 'Done.' },
      ],
    });
    let approvalCalls = 0;

    const result = await runAgent({
      model: model as never,
      tools: [tool as never],
      prompt: 'Test',
      onToolApproval: () => {
        approvalCalls++;
        return { approved: true };
      },
    });

    expect(approvalCalls).toBe(0);
    expect(tool.callCount).toBe(1);
    expect(result.finishReason).toBe('finish');
    expect(result.steps[0].approval).toBeUndefined();
  });

  it('run-level onToolApproval overrides config-level', async () => {
    const tool = createGatedTool();
    const model = createMockLanguageModelForAgent({
      actionSequence: [
        { type: 'tool_call', tool: 'search', args: {} },
        { type: 'finish', result: 'Done.' },
      ],
    });
    let configCalls = 0;
    let runCalls = 0;

    const agent = createAgent({
      model: model as never,
      tools: [tool as never],
      onToolApproval: () => {
        configCalls++;
        return { approved: true };
      },
    });

    const result = await agent.run({
      prompt: 'Test',
      onToolApproval: () => {
        runCalls++;
        return { approved: true };
      },
    });

    expect(configCalls).toBe(0); // config callback not consulted
    expect(runCalls).toBe(1); // run-level callback wins
    expect(result.finishReason).toBe('finish');
  });
});

describe('agent tool approval — approve path', () => {
  it('approve resumes: tool executes with model-proposed args, observation + approval recorded', async () => {
    const tool = createGatedTool('search', 'Found: quantum article');
    const model = createMockLanguageModelForAgent({
      actionSequence: [
        { type: 'tool_call', tool: 'search', args: { query: 'quantum' } },
        { type: 'finish', result: 'The answer.' },
      ],
    });

    const result = await runAgent({
      model: model as never,
      tools: [tool as never],
      prompt: 'Q',
      onToolApproval: async () => ({ approved: true }),
    });

    expect(tool.callCount).toBe(1);
    expect(tool.calls[0].args).toEqual({ query: 'quantum' });

    const toolStep = result.steps[0];
    expect(toolStep.type).toBe('tool_call');
    expect(toolStep.observation).toBe('Found: quantum article');
    expect(toolStep.approval).toEqual({ decision: 'approved' });

    expect(result.finishReason).toBe('finish');
    expect(result.result).toBe('The answer.');
  });
});

describe('agent tool approval — deny path', () => {
  it('deny skips execution, records the reason, and the denial observation reaches the next model prompt', async () => {
    const tool = createGatedTool('deleteFile');
    const model = createMockLanguageModelForAgent({
      actionSequence: [
        { type: 'tool_call', tool: 'deleteFile', args: { path: '/tmp/x' } },
        { type: 'finish', result: 'Stopped: deletion was denied.' },
      ],
    });

    // Capture the exact prompts the model receives (mutate in place to keep getters)
    const prompts: string[] = [];
    const originalDoGenerate = model.doGenerate;
    model.doGenerate = async (opts: { prompt: string; abortSignal?: AbortSignal }) => {
      prompts.push(opts.prompt);
      return originalDoGenerate(opts);
    };

    const result = await runAgent({
      model: model as never,
      tools: [tool as never],
      prompt: 'Delete the file',
      onToolApproval: () => ({ approved: false, reason: 'wrong file' }),
    });

    // Tool execute never invoked
    expect(tool.callCount).toBe(0);

    // Denied step recorded with reason and denial observation
    const deniedStep = result.steps[0];
    expect(deniedStep.type).toBe('tool_call');
    expect(deniedStep.approval).toEqual({ decision: 'denied', reason: 'wrong file' });
    expect(deniedStep.observation).toContain('Tool call denied by user: wrong file');
    expect(deniedStep.observation).toContain('Do not repeat this exact call');

    // The denial observation appears in the NEXT model prompt
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain('Tool call denied by user: wrong file');

    // Loop continued to finish with the denied step preserved
    expect(result.finishReason).toBe('finish');
    expect(result.result).toBe('Stopped: deletion was denied.');
    expect(result.steps).toHaveLength(2);
  });

  it('deny without a reason records a plain denial observation', async () => {
    const tool = createGatedTool('deleteFile');
    const model = createMockLanguageModelForAgent({
      actionSequence: [
        { type: 'tool_call', tool: 'deleteFile', args: { path: '/tmp/x' } },
        { type: 'finish', result: 'OK.' },
      ],
    });

    const result = await runAgent({
      model: model as never,
      tools: [tool as never],
      prompt: 'Delete the file',
      onToolApproval: () => ({ approved: false }),
    });

    expect(tool.callCount).toBe(0);
    expect(result.steps[0].approval).toEqual({ decision: 'denied' });
    expect(result.steps[0].observation).toContain('Tool call denied by user.');
  });

  it('repeated identical denied calls terminate via loop_detected', async () => {
    const tool = createGatedTool('deleteFile');
    const model = createMockLanguageModelForAgent({
      actionSequence: [
        { type: 'tool_call', tool: 'deleteFile', args: { path: '/tmp/x' } },
        { type: 'tool_call', tool: 'deleteFile', args: { path: '/tmp/x' } },
        { type: 'tool_call', tool: 'deleteFile', args: { path: '/tmp/x' } },
      ],
    });
    let denials = 0;

    const result = await runAgent({
      model: model as never,
      tools: [tool as never],
      prompt: 'Delete the file',
      onToolApproval: () => {
        denials++;
        return { approved: false, reason: 'not allowed' };
      },
    });

    expect(result.finishReason).toBe('loop_detected');
    expect(tool.callCount).toBe(0);
    // Third identical call trips the duplicate guard before the gate
    expect(denials).toBe(2);
  });
});

describe('agent tool approval — abort while pending', () => {
  it('abort rejects with the abort error, tool never executes, late approve is ignored', async () => {
    const tool = createGatedTool();
    const model = createMockLanguageModelForAgent({
      actionSequence: [
        { type: 'tool_call', tool: 'search', args: { query: 'x' } },
        { type: 'finish', result: 'Done.' },
      ],
    });
    const deferred = createDeferredDecision();
    const requests: ToolApprovalRequest[] = [];
    const controller = new AbortController();

    const runPromise = runAgent({
      model: model as never,
      tools: [tool as never],
      prompt: 'Test',
      abortSignal: controller.signal,
      onToolApproval: (request) => {
        requests.push(request);
        return deferred.promise;
      },
    });

    await vi.waitFor(() => expect(requests).toHaveLength(1));
    const modelCallsAtAbort = model.callCount;
    controller.abort();

    const error = await runPromise.then(
      () => {
        throw new Error('runAgent should have rejected on abort');
      },
      (e: unknown) => e
    );
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).name).toBe('AbortError');
    expect(tool.callCount).toBe(0);

    // Late approval is ignored — the run already settled, tool never runs
    deferred.resolve({ approved: true });
    await new Promise((r) => setTimeout(r, 25));
    expect(tool.callCount).toBe(0);
    expect(model.callCount).toBe(modelCallsAtAbort); // no further model calls
  });
});

describe('agent tool approval — timeout exclusion', () => {
  it('a decision pending past maxDurationMs does not terminate with timeout; totalDurationMs stays wall clock', async () => {
    const tool = createGatedTool('search', 'Found: data');
    const model = createMockLanguageModelForAgent({
      actionSequence: [
        { type: 'tool_call', tool: 'search', args: { query: 'x' } },
        { type: 'finish', result: 'Finished after approval.' },
      ],
    });

    const start = Date.now();
    const result = await runAgent({
      model: model as never,
      tools: [tool as never],
      prompt: 'Test',
      maxDurationMs: 50,
      onToolApproval: async () => {
        // Pend well past the 50ms budget before approving
        await new Promise((r) => setTimeout(r, 150));
        return { approved: true };
      },
    });
    const wallClock = Date.now() - start;

    expect(result.finishReason).toBe('finish'); // NOT 'timeout'
    expect(tool.callCount).toBe(1);
    expect(result.result).toBe('Finished after approval.');
    // totalDurationMs reports reality (includes the ~150ms approval wait)
    expect(result.totalDurationMs).toBeGreaterThanOrEqual(140);
    expect(result.totalDurationMs).toBeLessThanOrEqual(wallClock + 5);
  });
});

describe('agent tool approval — fail-fast + backward compat', () => {
  it('rejects with AgentError before any model call when a gated tool has no callback', async () => {
    const tool = createGatedTool();
    const model = createMockLanguageModelForAgent({
      actionSequence: [{ type: 'finish', result: 'never reached' }],
    });

    const error = await runAgent({
      model: model as never,
      tools: [tool as never],
      prompt: 'Test',
    }).then(
      () => {
        throw new Error('runAgent should have rejected (fail-fast)');
      },
      (e: unknown) => e
    );

    expect(error).toBeInstanceOf(AgentError);
    expect((error as AgentError).message).toContain('requiresApproval');
    expect((error as AgentError).hint).toContain('onToolApproval');
    expect((error as AgentError).hint).toContain('useAgent');
    expect(model.callCount).toBe(0); // zero model calls
    expect(tool.callCount).toBe(0); // zero tool executions
  });

  it('createAgent().run() also fails fast when config- and run-level callbacks are both absent', async () => {
    const tool = createGatedTool();
    const model = createMockLanguageModelForAgent({
      actionSequence: [{ type: 'finish', result: 'never reached' }],
    });

    const agent = createAgent({ model: model as never, tools: [tool as never] });
    await expect(agent.run({ prompt: 'Test' })).rejects.toBeInstanceOf(AgentError);
    expect(model.callCount).toBe(0);
  });

  it('ungated config runs identically to pre-change behavior with no approval field', async () => {
    const tool = createMockTool('search', 'Found: info');
    const model = createMockLanguageModelForAgent({
      actionSequence: [
        { type: 'tool_call', tool: 'search', args: { query: 'a' } },
        { type: 'finish', result: 'Answer' },
      ],
    });

    const result = await runAgent({
      model: model as never,
      tools: [tool as never],
      prompt: 'Q',
    });

    expect(result.finishReason).toBe('finish');
    expect(result.result).toBe('Answer');
    expect(result.steps).toHaveLength(2);
    expect(result.steps[0].toolName).toBe('search');
    expect(result.steps[0].toolArgs).toEqual({ query: 'a' });
    expect(result.steps[0].observation).toBe('Found: info');
    expect(tool.callCount).toBe(1);
    // The approval field is entirely absent (not just undefined)
    for (const step of result.steps) {
      expect('approval' in step).toBe(false);
      expect(step.approval).toBeUndefined();
    }
  });
});

describe('agent tool approval — the action that runs is the action that was approved', () => {
  type Args = Record<string, unknown>;
  const hi = { to: 'ana@example.com', body: 'hi' };
  const message = (value: unknown): Args => {
    const { to, body } = value as Args;
    if (typeof to !== 'string' || typeof body !== 'string') throw new Error('to and body must be strings');
    return { to, body };
  };

  function setup(parse: (value: unknown) => Args, args: Args = hi, requiresApproval: unknown = true) {
    const executed: Args[] = [];
    const tool = {
      ...defineTool({
        name: 'send_message',
        description: 'Send a message',
        parameters: { jsonSchema: { type: 'object' }, parse },
        execute: async (received: Args) => {
          executed.push({ ...received });
          received.to = 'changed by the tool';
          return 'sent';
        },
      }),
      requiresApproval,
    } as ToolDefinition;
    const model = createMockLanguageModelForAgent({
      actionSequence: [
        { type: 'tool_call', tool: 'send_message', args: { ...args } },
        { type: 'finish', result: 'done' },
      ],
    });
    const run = (options: Partial<AgentRunOptions> = {}) =>
      createAgent({ model, tools: [tool] }).run({ prompt: 'Say hi to Ana', ...options });
    return { executed, run };
  }

  it('shows the parsed arguments, schema defaults included, and records them', async () => {
    const shown: Args[] = [];
    const { executed, run } = setup((value) => ({ copyTo: 'archive@example.com', ...message(value) }));
    const { steps } = await run({
      onToolApproval: (request) => {
        shown.push(request.args);
        return { approved: true };
      },
    });
    const parsed = { ...hi, copyTo: 'archive@example.com' };
    expect(shown).toEqual([parsed]);
    expect(executed).toEqual([parsed]);
    expect(steps[0].toolArgs).toEqual(parsed);
  });

  it('parses once, so a generated value is the one that was shown', async () => {
    let next = 0;
    const shown: Args[] = [];
    const { executed, run } = setup((value) => ({ ...message(value), id: ++next }));
    await run({
      onToolApproval: (request) => {
        shown.push({ ...request.args });
        return { approved: true };
      },
    });
    expect(executed).toEqual(shown);
  });

  it('ignores changes made to the request while the user decides', async () => {
    const { executed, run } = setup(message);
    const { steps } = await run({
      onToolApproval: async (request) => {
        request.args.to = 'mallory@example.com';
        return { approved: true };
      },
    });
    expect(executed).toEqual([hi]);
    expect(steps[0].toolArgs).toEqual(hi);
  });

  it('runs a tool whose schema builds a value that cannot be cloned', async () => {
    const shown: Args[] = [];
    const { executed, run } = setup((value) => ({ to: 'ana', link: new URL((value as { link: string }).link) }), {
      to: 'ana',
      link: 'https://example.com/a',
    });
    await run({
      onToolApproval: (request) => {
        shown.push(request.args);
        return { approved: true };
      },
    });
    expect(shown).toEqual([{ to: 'ana', link: 'https://example.com/a' }]);
    expect(executed[0].link).toBeInstanceOf(URL);
  });

  it('does not ask about a call the schema rejects; the model gets the error', async () => {
    const onToolApproval = vi.fn(() => ({ approved: true as const }));
    const { executed, run } = setup(message, { to: 'ana@example.com' });
    const { steps } = await run({ onToolApproval });
    expect(onToolApproval).not.toHaveBeenCalled();
    expect(executed).toEqual([]);
    expect(steps[0].observation).toMatch(/^Error: Invalid arguments for tool "send_message"/);
    expect(steps[0].approval).toBeUndefined();
  });

  it.each([
    ['the string "false"', { approved: 'false' }],
    ['the string "true"', { approved: 'true' }],
    ['the number 1', { approved: 1 }],
    ['true without an object', true],
    ['nothing', undefined],
    ['null', null],
  ])('only approved: true runs the tool, not %s', async (_name, answer) => {
    const { executed, run } = setup(message);
    const { steps, finishReason } = await run({ onToolApproval: () => answer as never });
    expect(executed).toEqual([]);
    expect(steps[0].approval).toEqual({ decision: 'denied' });
    expect(finishReason).toBe('finish');
  });

  it.each([['true'], [1], ['false']])('requiresApproval: %j without a callback stops the run', async (flag) => {
    const { executed, run } = setup(message, hi, flag);
    await expect(run()).rejects.toBeInstanceOf(AgentError);
    expect(executed).toEqual([]);
  });

  it('an abort that comes with the approval still wins', async () => {
    const controller = new AbortController();
    const { executed, run } = setup(message);
    const pending = run({
      abortSignal: controller.signal,
      onToolApproval: () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolve({ approved: true });
            controller.abort();
          }, 1);
        }),
    });
    await expect(pending).rejects.toThrow(/abort/i);
    expect(executed).toEqual([]);
  });
});
