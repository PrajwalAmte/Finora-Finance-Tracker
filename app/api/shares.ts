import { routePriceRequest } from './_lib/priceProxy.js';

export function POST(request: Request): Promise<Response> {
  return routePriceRequest(request);
}
