export const apis: Record<string, string> = {
  OpenAI: 'https://api.openai.com/v1/chat/completions',
  Anthropic: 'https://api.anthropic.com/v1/messages',
  Google: 'https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent?alt=sse',
  OpenRouter: 'https://openrouter.ai/api/v1/chat/completions',
  'Azure OpenAI': 'https://RESOURCE.openai.azure.com/openai/v1/chat/completions',
  'Amazon Bedrock': 'https://bedrock-runtime.us-east-1.amazonaws.com/model/{model}/converse',
  'Vertex AI':
    'https://us-central1-aiplatform.googleapis.com/v1/projects/PROJECT/locations/us-central1/publishers/google/models/{model}:streamGenerateContent?alt=sse',
  Groq: 'https://api.groq.com/openai/v1/chat/completions',
  Mistral: 'https://api.mistral.ai/v1/chat/completions',
  DeepSeek: 'https://api.deepseek.com/chat/completions',
  xAI: 'https://api.x.ai/v1/chat/completions',
  Ollama: 'http://127.0.0.1:11434/v1/chat/completions',
  'LM Studio': 'http://127.0.0.1:1234/v1/chat/completions',
  'OpenAI compatible': ''
}
