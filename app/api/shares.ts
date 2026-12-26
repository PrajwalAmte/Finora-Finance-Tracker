import { routePriceRequest } from './_lib/priceProxy.js';

/** POST /api/shares — Yahoo Finance prices for a list of symbols. */
export function POST(request: Request): Promise<Response> {
  return routePriceRequest(request);
}
