// Supabase Edge Function: recipe-steps
//
// The steps of a recipe from a website, shortened into Korb's own words, for
// cooking from a phone. What is asked and how it is checked is in
// _shared/shorten-steps.
//
// Asked by the apps from before recipe-import read a recipe to its end. It stays
// for as long as they are in use.
//
// Text somebody pasted never comes here. Those are their words, and stay so.
//
// Deploy:  supabase functions deploy recipe-steps
// Secrets: supabase secrets set ANTHROPIC_API_KEY=sk-ant-...

import { MAX_STEPS } from '../_shared/recipe-steps.ts';
import { shortenSteps, strings } from '../_shared/shorten-steps.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const body = (await req.json().catch(() => null)) as { method?: unknown; ingredients?: unknown } | null;
  // Names keep their places: the answer points at them by number.
  const names = strings(body?.ingredients, 60, 60);
  const method = strings(body?.method, MAX_STEPS, 4000);
  if (method.length === 0 || names.length === 0) {
    return Response.json({ error: 'Body must be {"method": [...], "ingredients": [...]}' }, { status: 400 });
  }
  const read = await shortenSteps(req, method, names);
  return read.refused ?? Response.json({ steps: read.steps });
});
