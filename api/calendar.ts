import { handleCalendarRequest } from './_calendar-core.js';

export async function GET(request: Request): Promise<Response> {
  return handleCalendarRequest(request, process.env, fetch);
}
