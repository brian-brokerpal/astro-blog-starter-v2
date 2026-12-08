import type { APIRoute } from 'astro';
import { handlePublicLeadRequest } from '../../lib/public-lead-proxy.js';

export const prerender = false;

export const POST: APIRoute = async ({ request, locals }) => {
  const runtime = (locals as any).runtime;
  const env = runtime?.env || {};
  return handlePublicLeadRequest(request, env);
};
