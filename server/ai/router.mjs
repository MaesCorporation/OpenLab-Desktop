// Unified Multi-Provider AI Router with Streaming & Tool Calling
import { classifyTool, decide, filterToolsForMode, PLAN_MODE_INSTRUCTIONS } from '../security/policy.mjs';

function parseModelId(fullModelId) {
  if (!fullModelId || !fullModelId.includes(':')) {
    return { providerId: 'ollama', modelId: fullModelId || 'llama3.2' };
  }
  const idx = fullModelId.indexOf(':');
  return {
    providerId: fullModelId.slice(0, idx),
    modelId: fullModelId.slice(idx + 1),
  };
}

function toOpenAITools(tools) {
  return tools.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description || '',
      parameters: t.inputSchema || { type: 'object', properties: {} },
    },
  }));
}

function toAnthropicTools(tools) {
  return tools.map((t) => ({
    name: t.name,
    description: t.description || '',
    input_schema: t.inputSchema || { type: 'object', properties: {} },
  }));
}

export class AIRouter {
  /**
   * @param {object} db
   * @param {(name:string, args:object)=>Promise<any>} toolExecutor
   * @param {import('../security/policy.mjs').ApprovalBroker} [approvals]
   */
  constructor(db, toolExecutor, approvals = null) {
    this.db = db;
    this.toolExecutor = toolExecutor;
    this.approvals = approvals;
  }

  /**
   * Applies the execution policy to one tool call.
   * @returns {Promise<{allowed:boolean, reason?:string}>}
   */
  async _authorizeToolCall({ name, args, toolDef, executionMode, interactive, conversationId, abortSignal }) {
    const toolClass = classifyTool(name, args, toolDef);
    const permissions = this.db.getSetting('toolPermissions', {}) || {};
    let decision = decide({ mode: executionMode, toolClass, permission: permissions[name] });

    if (decision === 'ask') {
      if (!interactive || !this.approvals) {
        return {
          allowed: false,
          reason:
            "Cet outil demande une approbation, impossible dans une exécution sans utilisateur (tâche planifiée). Autorisez-le en permanence dans Plug-ins pour l'utiliser ici.",
        };
      }
      const answer = await this.approvals.request(
        { conversationId, tool: name, args, toolClass, executionMode },
        abortSignal
      );
      if (answer === 'always') {
        const next = { ...(this.db.getSetting('toolPermissions', {}) || {}), [name]: 'always' };
        this.db.setSetting('toolPermissions', next);
        decision = 'allow';
      } else {
        decision = answer === 'allow' ? 'allow' : 'deny';
      }
      if (decision === 'deny') return { allowed: false, reason: "L'utilisateur a refusé cet appel d'outil." };
    }

    if (decision === 'deny') {
      return {
        allowed: false,
        reason:
          executionMode === 'Plan'
            ? "Mode Plan : les outils à effet de bord sont désactivés. Décris l'action dans le plan."
            : "Outil interdit par les permissions de l'utilisateur.",
      };
    }
    return { allowed: true };
  }

  async streamChat({
    conversationId,
    messages,
    systemPrompt,
    fullModelId,
    temperature = 0.7,
    maxTokens = 4096,
    reasoningEffort = 'Moyen',
    tools = [],
    executionMode = 'Auto',
    interactive = true,
    onEvent,
    abortSignal,
  }) {
    const startMs = Date.now();
    const mode = ['Auto', 'Demander', 'Plan'].includes(executionMode) ? executionMode : 'Auto';
    tools = filterToolsForMode(tools, mode);
    if (mode === 'Plan') systemPrompt = [systemPrompt, PLAN_MODE_INSTRUCTIONS].filter(Boolean).join('\n\n');
    const { providerId, modelId } = parseModelId(fullModelId);
    const providers = this.db.listProviders();
    const provider = providers.find((p) => p.id === providerId);

    if (!provider) {
      throw new Error(`Fournisseur introuvable: ${providerId}`);
    }

    const isLocal = ['ollama', 'lmstudio', 'llamacpp'].includes(provider.id);
    if (!isLocal && !provider.api_key && provider.id !== 'custom') {
      throw new Error(`Clé API manquante pour ${provider.name}. Configurez-la dans Paramètres > Fournisseurs IA / Facturation.`);
    }

    let workingMessages = [...messages];
    let totalIn = 0;
    let totalOut = 0;
    let finalAssistantText = '';
    const executedToolCalls = [];

    for (let round = 0; round < 8; round++) {
      if (abortSignal?.aborted) break;

      const result = await this._runSingleTurn({
        provider,
        modelId,
        systemPrompt,
        messages: workingMessages,
        temperature,
        maxTokens,
        reasoningEffort,
        tools,
        onEvent,
        abortSignal,
      });

      totalIn += result.tokensIn || Math.ceil(JSON.stringify(workingMessages).length / 4);
      totalOut += result.tokensOut || Math.ceil((result.text || '').length / 4);
      finalAssistantText += result.text || '';

      if (!result.toolCalls || result.toolCalls.length === 0) {
        break;
      }

      // Append assistant tool-call message
      workingMessages.push({
        role: 'assistant',
        content: result.text || '',
        tool_calls: result.toolCalls,
      });

      // Execute each tool call via unified orchestrator
      for (const tc of result.toolCalls) {
        const callId = tc.id || `call_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const fnName = tc.function?.name || tc.name;
        let parsedArgs = {};
        try {
          parsedArgs = typeof tc.function?.arguments === 'string'
            ? JSON.parse(tc.function.arguments || '{}')
            : (tc.function?.arguments || tc.input || {});
        } catch {
          parsedArgs = {};
        }

        onEvent({ type: 'tool_start', id: callId, name: fnName, args: parsedArgs });
        let output;
        let isError = false;
        const auth = await this._authorizeToolCall({
          name: fnName,
          args: parsedArgs,
          toolDef: tools.find((t) => t.name === fnName),
          executionMode: mode,
          interactive,
          conversationId,
          abortSignal,
        });
        if (!auth.allowed) {
          isError = true;
          output = { error: auth.reason, denied: true };
        } else {
          try {
            output = await this.toolExecutor(fnName, parsedArgs);
          } catch (err) {
            isError = true;
            output = { error: err.message || String(err) };
          }
        }
        const outputStr = typeof output === 'string' ? output : JSON.stringify(output, null, 2);
        onEvent({ type: 'tool_result', id: callId, name: fnName, output: outputStr, isError });

        executedToolCalls.push({ id: callId, name: fnName, args: parsedArgs, output: outputStr, isError });
        workingMessages.push({
          role: 'tool',
          tool_call_id: callId,
          name: fnName,
          content: outputStr,
        });
      }
    }

    const latencyMs = Date.now() - startMs;
    const costUsd = isLocal ? 0 : ((totalIn * 1.5 + totalOut * 5.0) / 1_000_000);

    this.db.logUsage({
      conversation_id: conversationId,
      model: modelId,
      provider: provider.id,
      is_local: isLocal,
      tokens_in: totalIn,
      tokens_out: totalOut,
      cost_usd: costUsd,
      latency_ms: latencyMs,
    });

    return {
      text: finalAssistantText,
      toolCalls: executedToolCalls,
      tokensIn: totalIn,
      tokensOut: totalOut,
      costUsd,
      latencyMs,
      provider: provider.id,
      model: modelId,
    };
  }

  async _runSingleTurn({
    provider,
    modelId,
    systemPrompt,
    messages,
    temperature,
    maxTokens,
    reasoningEffort,
    tools,
    onEvent,
    abortSignal,
  }) {
    if (provider.type === 'ollama') {
      return this._streamOllama({ provider, modelId, systemPrompt, messages, temperature, maxTokens, tools, onEvent, abortSignal });
    }
    if (provider.type === 'anthropic') {
      return this._streamAnthropic({ provider, modelId, systemPrompt, messages, temperature, maxTokens, reasoningEffort, tools, onEvent, abortSignal });
    }
    if (provider.type === 'gemini') {
      return this._streamGemini({ provider, modelId, systemPrompt, messages, temperature, maxTokens, tools, onEvent, abortSignal });
    }
    return this._streamOpenAICompat({ provider, modelId, systemPrompt, messages, temperature, maxTokens, reasoningEffort, tools, onEvent, abortSignal });
  }

  async _streamOllama({ provider, modelId, systemPrompt, messages, temperature, maxTokens, tools, onEvent, abortSignal }) {
    const baseUrl = provider.base_url.replace(/\/$/, '');
    const formatted = [];
    if (systemPrompt) formatted.push({ role: 'system', content: systemPrompt });
    for (const m of messages) {
      if (m.role === 'tool') {
        formatted.push({ role: 'tool', content: m.content });
      } else {
        formatted.push({ role: m.role, content: m.content || '' });
      }
    }

    const body = {
      model: modelId,
      messages: formatted,
      stream: true,
      options: { temperature, num_predict: maxTokens },
    };
    if (tools.length > 0) body.tools = toOpenAITools(tools);

    const res = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: abortSignal,
    });

    if (!res.ok) {
      throw new Error(`Ollama erreur ${res.status}: ${await res.text()}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let text = '';
    let toolCalls = [];
    let tokensIn = 0;
    let tokensOut = 0;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const chunk = JSON.parse(line);
          if (chunk.message?.content) {
            text += chunk.message.content;
            onEvent({ type: 'delta', content: chunk.message.content });
          }
          if (chunk.message?.tool_calls?.length) {
            toolCalls.push(...chunk.message.tool_calls);
          }
          if (chunk.done) {
            tokensIn = chunk.prompt_eval_count || 0;
            tokensOut = chunk.eval_count || 0;
          }
        } catch {
          // ignore partial json
        }
      }
    }
    return { text, toolCalls, tokensIn, tokensOut };
  }

  async _streamOpenAICompat({ provider, modelId, systemPrompt, messages, temperature, maxTokens, reasoningEffort, tools, onEvent, abortSignal }) {
    const baseUrl = provider.base_url.replace(/\/$/, '');
    const formatted = [];
    if (systemPrompt) formatted.push({ role: 'system', content: systemPrompt });
    for (const m of messages) {
      if (m.role === 'tool') {
        formatted.push({ role: 'tool', tool_call_id: m.tool_call_id, content: m.content });
      } else if (m.tool_calls) {
        formatted.push({ role: 'assistant', content: m.content || null, tool_calls: m.tool_calls });
      } else {
        formatted.push({ role: m.role, content: m.content });
      }
    }

    const body = {
      model: modelId,
      messages: formatted,
      stream: true,
      temperature,
      max_tokens: maxTokens,
    };
    if (tools.length > 0) {
      body.tools = toOpenAITools(tools);
      body.tool_choice = 'auto';
    }
    if (provider.id === 'openrouter' || modelId.startsWith('o3') || modelId.startsWith('o1')) {
      const effortMap = { Faible: 'low', Moyen: 'medium', Élevé: 'high' };
      if (effortMap[reasoningEffort]) body.reasoning_effort = effortMap[reasoningEffort];
    }

    const headers = { 'Content-Type': 'application/json' };
    if (provider.api_key) headers.Authorization = `Bearer ${provider.api_key}`;
    if (provider.id === 'openrouter') {
      headers['HTTP-Referer'] = 'http://localhost:3847';
      headers['X-Title'] = 'OpenLab Desktop';
    }

    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: abortSignal,
    });

    if (!res.ok) {
      throw new Error(`${provider.name} erreur ${res.status}: ${await res.text()}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let text = '';
    const tcMap = new Map();
    let tokensIn = 0;
    let tokensOut = 0;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === '[DONE]') continue;
        try {
          const json = JSON.parse(payload);
          const delta = json.choices?.[0]?.delta;
          if (delta?.content) {
            text += delta.content;
            onEvent({ type: 'delta', content: delta.content });
          }
          if (delta?.reasoning_content) {
            onEvent({ type: 'thinking', content: delta.reasoning_content });
          }
          if (delta?.tool_calls) {
            for (const tc of delta.tool_calls) {
              const idx = tc.index ?? 0;
              if (!tcMap.has(idx)) {
                tcMap.set(idx, { id: tc.id || `call_${idx}`, type: 'function', function: { name: '', arguments: '' } });
              }
              const entry = tcMap.get(idx);
              if (tc.id) entry.id = tc.id;
              if (tc.function?.name) entry.function.name += tc.function.name;
              if (tc.function?.arguments) entry.function.arguments += tc.function.arguments;
            }
          }
          if (json.usage) {
            tokensIn = json.usage.prompt_tokens || tokensIn;
            tokensOut = json.usage.completion_tokens || tokensOut;
          }
        } catch {
          // ignore
        }
      }
    }

    return { text, toolCalls: Array.from(tcMap.values()), tokensIn, tokensOut };
  }

  async _streamAnthropic({ provider, modelId, systemPrompt, messages, temperature, maxTokens, tools, onEvent, abortSignal }) {
    const formatted = messages.map((m) => {
      if (m.role === 'tool') {
        return { role: 'user', content: [{ type: 'tool_result', tool_use_id: m.tool_call_id, content: m.content }] };
      }
      return { role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content };
    });

    const body = {
      model: modelId,
      max_tokens: maxTokens,
      temperature,
      stream: true,
      messages: formatted,
    };
    if (systemPrompt) body.system = systemPrompt;
    if (tools.length > 0) body.tools = toAnthropicTools(tools);

    const res = await fetch(`${provider.base_url.replace(/\/$/, '')}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': provider.api_key,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(body),
      signal: abortSignal,
    });

    if (!res.ok) {
      throw new Error(`Anthropic erreur ${res.status}: ${await res.text()}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let text = '';
    const toolCalls = [];
    let currentTool = null;
    let tokensIn = 0;
    let tokensOut = 0;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        try {
          const ev = JSON.parse(line.slice(5).trim());
          if (ev.type === 'message_start') {
            tokensIn = ev.message?.usage?.input_tokens || 0;
          } else if (ev.type === 'content_block_start' && ev.content_block?.type === 'tool_use') {
            currentTool = { id: ev.content_block.id, name: ev.content_block.name, arguments: '' };
          } else if (ev.type === 'content_block_delta') {
            if (ev.delta?.type === 'text_delta') {
              text += ev.delta.text;
              onEvent({ type: 'delta', content: ev.delta.text });
            } else if (ev.delta?.type === 'input_json_delta' && currentTool) {
              currentTool.arguments += ev.delta.partial_json;
            }
          } else if (ev.type === 'content_block_stop' && currentTool) {
            toolCalls.push({ id: currentTool.id, function: { name: currentTool.name, arguments: currentTool.arguments } });
            currentTool = null;
          } else if (ev.type === 'message_delta') {
            tokensOut = ev.usage?.output_tokens || tokensOut;
          }
        } catch {
          // ignore
        }
      }
    }
    return { text, toolCalls, tokensIn, tokensOut };
  }

  async _streamGemini({ provider, modelId, systemPrompt, messages, temperature, maxTokens, tools, onEvent, abortSignal }) {
    const contents = messages.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content || '' }],
    }));

    const body = {
      contents,
      generationConfig: { temperature, maxOutputTokens: maxTokens },
    };
    if (systemPrompt) body.systemInstruction = { parts: [{ text: systemPrompt }] };
    if (tools.length > 0) {
      body.tools = [{
        functionDeclarations: tools.map((t) => ({
          name: t.name,
          description: t.description || '',
          parameters: t.inputSchema || { type: 'object', properties: {} },
        })),
      }];
    }

    const url = `${provider.base_url.replace(/\/$/, '')}/models/${modelId}:streamGenerateContent?alt=sse&key=${encodeURIComponent(provider.api_key)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: abortSignal,
    });

    if (!res.ok) {
      throw new Error(`Gemini erreur ${res.status}: ${await res.text()}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let text = '';
    const toolCalls = [];

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        try {
          const json = JSON.parse(line.slice(5).trim());
          const parts = json.candidates?.[0]?.content?.parts || [];
          for (const p of parts) {
            if (p.text) {
              text += p.text;
              onEvent({ type: 'delta', content: p.text });
            }
            if (p.functionCall) {
              toolCalls.push({
                id: `gemini_${Date.now()}`,
                function: { name: p.functionCall.name, arguments: JSON.stringify(p.functionCall.args || {}) },
              });
            }
          }
        } catch {
          // ignore
        }
      }
    }
    return { text, toolCalls, tokensIn: 0, tokensOut: 0 };
  }
}
