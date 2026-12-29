import { exchangeGoogleToken, googleEnv } from '../_lib/googleToken.js';

export function POST(request: Request): Promise<Response> {
  return exchangeGoogleToken(request, googleEnv());
}
