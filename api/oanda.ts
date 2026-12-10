import { handleOandaRequest } from './_oanda-core.js';

export async function GET(request: Request): Promise<Response> {
  return handleOandaRequest(request, process.env, fetch);
}
