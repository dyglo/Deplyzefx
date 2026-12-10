import { handleAiQuantRequest } from './_ai-quant-core.js';

export async function GET(request: Request): Promise<Response> {
  return handleAiQuantRequest(request, process.env, fetch);
}

export async function POST(request: Request): Promise<Response> {
  return handleAiQuantRequest(request, process.env, fetch);
}
