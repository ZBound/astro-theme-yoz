import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';

/**
 * AI 接口：默认用 Claude；设置了 AUTO_TAGS_BASE_URL 则改用任意 OpenAI 兼容接口。
 *
 * @typedef {{ system: string, user: string, vocabulary: string[] }} Question
 * @typedef {{
 *   name: string,
 *   ask: (question: Question) => Promise<unknown>,
 *   isConfigError: (err: unknown) => boolean,
 * }} Provider
 *   ask 返回模型给出的 JSON；模型拒绝回答时返回 null；接口出错或内容不可用时抛出异常。
 *   isConfigError 判断是否为重试也没用、需要人来处理的问题：密钥无效、余额不足、模型名写错等
 */

export const DEFAULT_MODEL = 'claude-opus-5-6';

/** @param {Record<string, string | undefined>} env @returns {Provider} */
export function createProvider(env) {
  const read = (name) => env[name]?.trim() || undefined;
  const baseURL = read('AUTO_TAGS_BASE_URL');
  const apiKey = read('AUTO_TAGS_API_KEY');
  const model = read('AUTO_TAGS_MODEL');
  if (!baseURL && (!apiKey || read('ANTHROPIC_API_KEY'))) return claude(model ?? DEFAULT_MODEL);

  const missing = Object.entries({ AUTO_TAGS_BASE_URL: baseURL, AUTO_TAGS_API_KEY: apiKey, AUTO_TAGS_MODEL: model })
    .filter(([, value]) => !value)
    .map(([name]) => name);
  if (missing.length > 0) throw new Error(`使用 OpenAI 兼容接口还需要设置 ${missing.join('、')}`);
  if (!/^https?:\/\//i.test(baseURL) || !URL.canParse(baseURL)) {
    throw new Error('AUTO_TAGS_BASE_URL 应为完整网址，例如 https://api.deepseek.com');
  }
  // 服务商文档里常给出完整的请求地址，直接粘贴过来也能用
  return openaiCompatible({ baseURL: baseURL.replace(/\/+(chat\/completions\/*)?$/i, ''), apiKey, model });
}

/** @param {string} model @returns {Provider} */
function claude(model) {
  const client = new Anthropic({ timeout: 90_000, maxRetries: 3 });
  return {
    name: `Claude（${model}）`,
    async ask({ system, user, vocabulary }) {
      const tag = vocabulary.length > 0 ? { type: 'string', enum: vocabulary } : { type: 'string' };
      const response = await client.beta.messages.create({
        model,
        max_tokens: 16000,
        system,
        messages: [{ role: 'user', content: user }],
        output_config: {
          effort: 'low',
          format: {
            type: 'json_schema',
            schema: {
              type: 'object',
              properties: {
                tags: { type: 'array', items: tag },
                proposed: { anyOf: [{ type: 'string' }, { type: 'null' }] },
              },
              required: ['tags', 'proposed'],
              additionalProperties: false,
            },
          },
        },
        // 模型误判拒答时，由服务端换用其他模型重试
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      });
      if (response.stop_reason === 'refusal') return null;
      if (response.stop_reason !== 'end_turn') throw new Error(`没有得到可用的结果（${response.stop_reason}）`);
      return JSON.parse(response.content.findLast((block) => block.type === 'text')?.text ?? '');
    },
    isConfigError: (err) =>
      err instanceof Anthropic.AuthenticationError ||
      err instanceof Anthropic.PermissionDeniedError ||
      err instanceof Anthropic.NotFoundError ||
      err instanceof Anthropic.BadRequestError,
  };
}

class WrongEndpointError extends Error {}

/**
 * 各家对 OpenAI 接口的支持程度不一，所以只用最基本的参数，返回格式靠提示词约定、由代码校验。
 * @param {{ baseURL: string, apiKey: string, model: string }} options @returns {Provider}
 */
function openaiCompatible({ baseURL, apiKey, model }) {
  // organization 与 project 置空，避免把本机环境变量里的 OpenAI 账号信息发给其他服务商
  const client = new OpenAI({ baseURL, apiKey, organization: null, project: null, timeout: 120_000, maxRetries: 3 });
  return {
    name: `${new URL(baseURL).host}（${model}）`,
    async ask({ system, user }) {
      let response;
      try {
        response = await client.chat.completions.create({
          model,
          messages: [
            {
              role: 'system',
              content: `${system}\n\n只输出一个 JSON 对象，不要输出其他文字，格式：{"tags": ["标签"], "proposed": null}`,
            },
            { role: 'user', content: user },
          ],
        });
      } catch (err) {
        if (isContentBlocked(err)) return null;
        throw err;
      }
      const choice = response?.choices?.[0];
      if (!choice) throw new WrongEndpointError('返回的不是 OpenAI 兼容格式，请检查 AUTO_TAGS_BASE_URL，它通常以 /v1 结尾');
      if (choice.message?.refusal || /^(content_filter|sensitive)$/.test(choice.finish_reason ?? '')) return null;
      try {
        return extractJson(choice.message?.content ?? '');
      } catch {
        throw new Error(`返回的内容不是约定的 JSON（${choice.finish_reason}）`);
      }
    },
    isConfigError: (err) =>
      err instanceof WrongEndpointError ||
      (err instanceof OpenAI.APIError &&
        ([400, 401, 402, 403, 404].includes(err.status) || err.code === 'insufficient_quota')),
  };
}

/** 内容审核不通过：各家没有统一的错误码，按常见的说法识别。宁可漏判：误判会让文章被记为没有标签，不再重试 */
function isContentBlocked(err) {
  return (
    err instanceof OpenAI.BadRequestError &&
    /content[_ ]?filter|data_inspection|inappropriate content|content exists risk|敏感/i.test(
      `${err.code} ${err.type} ${err.message}`,
    )
  );
}

/** 取出回答里的 JSON 对象：忽略思考过程、代码块标记和前后的说明文字 @param {string} text */
function extractJson(text) {
  const answer = text.replace(/<think>[\s\S]*?<\/think>/gi, '');
  return JSON.parse(answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1));
}
