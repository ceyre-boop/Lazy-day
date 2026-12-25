/** One question to Gemini, answered as JSON in the given shape. Free key: no web search, so it only reads what we send. */
export interface GeminiAnswer {
  json: unknown
  inputTokens: number
  outputTokens: number
}
export type AskGemini = (prompt: string, schema: unknown) => Promise<GeminiAnswer>

// Free limits count per model, and another app shares this key and asks 3.8-flash first.
// Lazy Day starts with the other one so the two stay out of each other's way.
const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash']

export function createGemini(key: string, go: typeof fetch = fetch, pauseMs = 2000): AskGemini {
  return async (prompt, schema) => {
    let status = 0
    for (const [i, model] of [...MODELS, MODELS[0]].entries()) {
      if (i > 0) await new Promise((r) => setTimeout(r, pauseMs))
      const res = await go(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        signal: AbortSignal.timeout(30_000),
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseFormat: { text: { mimeType: 'APPLICATION_JSON', schema } } },
        }),
      }).catch(() => new Response(null, { status: 504 })) // no answer in time counts as busy
      status = res.status
      if (status === 429 || status >= 500) continue
      if (!res.ok) break
      const reply = await res.json()
      const c = reply?.candidates?.[0]
      if (c?.finishReason && c.finishReason !== 'STOP') throw new Error(`gemini stopped early: ${c.finishReason}`)
      const text = (c?.content?.parts ?? []).filter((p: { thought?: boolean }) => !p.thought).map((p: { text?: string }) => p.text ?? '').join('')
      return {
        json: JSON.parse(text),
        inputTokens: reply?.usageMetadata?.promptTokenCount ?? 0,
        outputTokens: reply?.usageMetadata?.candidatesTokenCount ?? 0,
      }
    }
    throw new Error(`gemini ${status}`)
  }
}

/** The key's secret was named by hand in the dashboard ("gemini api key (...)"), so look for that too. */
export function findGeminiKey(env: Record<string, string>): string | undefined {
  return env.GEMINI_API_KEY ?? Object.entries(env).find(([n]) => /^gemini api key\b/i.test(n))?.[1]
}
