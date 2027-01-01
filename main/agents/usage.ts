function tokens(u: Record<string, unknown> = {}) {
  const valid = (n: unknown) => (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null)
  return {
    input: valid(u.input_tokens ?? u.prompt_tokens ?? u.promptTokenCount ?? u.inputTokens),
    output: valid(u.output_tokens ?? u.completion_tokens ?? u.candidatesTokenCount ?? u.outputTokens)
  }
}
export { tokens }
