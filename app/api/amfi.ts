import { routePriceRequest } from './_lib/priceProxy.js';

export function GET(request: Request): Promise<Response> {
  return routePriceRequest(request);
}
