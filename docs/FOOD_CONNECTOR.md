# Food connector for Claude

Lets a person with a WorkoutPal account read and edit their own food log from Claude, without the app. Entries sync to the app if they use it later.

- **Connector address:** `https://aafxbjevyxrpgyxikxrg.supabase.co/functions/v1/food-connector`
- **Sign-in page:** `https://utsavkiit.github.io/WorkoutPal/connect/`

## How it works

1. Claude calls the `food-connector` Edge Function without a token. The function answers 401 and names Supabase Auth as the place to sign in.
2. Claude registers itself with Supabase Auth's OAuth server and opens the sign-in page (`web/connect`, published to GitHub Pages because Supabase serves no HTML on its own domain).
3. The person signs in with email and password and presses Allow. The page keeps its session in memory only, ends it afterwards, and sends people back only to `claude.ai` or `claude.com`.
4. Claude calls the function with that person's token. The function asks Auth who it belongs to, then queries as them, so row-level security applies. It also filters by `owner_id`, so a later policy that lets friends read each other's log does not widen the connector.

| Tool | Does |
| --- | --- |
| `get_food_log` | Meals, totals, goals and optional nutrients for up to 31 days. Totals add scheduled supplements up to today, like the Food tab. Medications are never returned. |
| `search_foods` | The person's own foods, foods logged before, USDA SR Legacy and US brands |
| `log_foods` | Up to 20 foods for one day, all or none. A `food_ref` is looked up on the server; anything else is an estimate for the whole amount. |
| `update_food_entry` | Corrects one entry; a new amount rescales its nutrition |
| `delete_food_entry`, `restore_food_entry` | Soft delete and undo |

Rules live in `supabase/functions/food-connector/tools.ts` and reuse `src/nutrition` and `src/regimen`, so limits, rounding and totals match the app. Nothing about food, searches or people is logged. USDA receives the search text, not who searched.

An OAuth token carries the same database rights as the person's app session. Claude is only offered the tools above, but the token itself is not narrower than the account.

## Setup, once

In the [Supabase dashboard](https://supabase.com/dashboard/project/aafxbjevyxrpgyxikxrg):

1. **Authentication > OAuth Server:** turn on the OAuth server and dynamic client registration, and set the authorization path to `/connect/`.
2. **Authentication > URL Configuration:** set Site URL to `https://utsavkiit.github.io/WorkoutPal`. Keep `workoutpal://auth/callback` under Redirect URLs, because the app's sign-in email depends on it.
3. `FDC_API_KEY` must be set in the Edge Function secrets (already used by `food-brands`).

Then set GitHub **Settings > Pages > Source** to **GitHub Actions**, run the **Publish connect page** workflow, and deploy the function:

```bash
supabase functions deploy food-connector --no-verify-jwt --project-ref aafxbjevyxrpgyxikxrg
```

`--no-verify-jwt` is required: the first request has no token. Do not use `supabase config push`; `config.toml` holds local addresses.

## Adding a person

**Authentication > Users > Add user > Create new user**, with an email, a password and **Auto Confirm User**. No email is sent. To cut off access, delete the user.

They open **Customize > Connectors** in Claude, choose **Add custom connector**, paste the connector address, sign in and press Allow.

## Tests

`src/nutrition/foodConnector.test.ts` covers the tools, the sign-in challenge and the return-address check. Ownership is enforced by the policies in `supabase/tests/food_sync.sql`.
