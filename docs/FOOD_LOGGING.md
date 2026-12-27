# Food logging

The **Food** tab replaced the Coach tab. Coach reviews and recommendations open from Progress → Weekly review. Coach chat is turned off for now (`CHAT_ENABLED` in `app/coach/index.tsx`); its code and saved data are untouched.

## Behaviour

- Day view (`app/(tabs)/food.tsx`): previous/next day, calorie and macro totals, four meals, delete with Undo.
- Add flow (`app/food/add.tsx`, modal): search, recents, **All foods / US brands / My foods**, log by servings or grams, create a custom food.
- Custom foods can be deleted (soft-archived). Entries already logged keep their own snapshot of name, serving and nutrients, so editing or removing a food never rewrites history.
- Every log has a calorie confidence: **High** (labelled or weighed), **Medium** (restaurant) or **Low** (a friend's place). It belongs to the log, not the food, because the same dish can be weighed at home or guessed at when eating out. High is preselected. Each logged food shows signal bars with the level; tap them to change it.
- Entries logged before confidence existed have `confidence = null` and show "Rate confidence". Analysis must treat null as unknown, not as high.
- Calories are shown as whole numbers; macros keep one decimal.
- A collapsed **Vitamins and minerals** card shows the nutrients below for the day, and for the amount being logged. Custom foods can have them typed in, all optional.

## Vitamins, minerals and more

`src/nutrition/micros.ts` is the single list of nutrients, units, columns and FDA Daily Values: fiber, omega-3, saturated fat, cholesterol, total and added sugar, sodium, potassium, calcium, magnesium, iron, zinc, selenium, folate, and vitamins A, C, D, E, K, B6 and B12.

- Each is a nullable column on `foods` (per serving) and `food_log_entries` (for the amount logged). **Null means unknown, never zero.** Analysis must not count null as 0.
- Day totals add up what is known and say "From 2 of 5 foods" when some foods lack a value.
- Tapping a nutrient on the Food tab lists the foods it came from, largest first, with each one's share of the total. A food logged more than once is one row, foods with none are left out, and foods without data are named under "No data".
- Omega-3 is ALA + EPA + DPA + DHA. SR Legacy often has only total 18:3, which is then used for ALA. There is no Daily Value for omega-3 or total sugar.
- Vitamin A is mcg RAE and folate is mcg DFE (total folate where USDA has no DFE). Brand records that give vitamin A only in IU are left unknown, because the conversion depends on the source.
- Entries logged before this existed keep null nutrients; they are not back-filled. A brand saved earlier gains its nutrients when it is picked again from an online search.
- To add a nutrient: add it to `MICRONUTRIENTS` (the bundled catalog follows its order), add the Supabase columns, regenerate `usdaFoods.json` and bump `USDA_CATALOG_VERSION`.

## Daily goals

Progress → Weekly review has a **Daily nutrition goals** card (also shown on each review) that opens `app/coach/nutrition.tsx`. Calories, protein, carbs, fat and every nutrient above can have a daily goal; all are optional.

- The Food tab and Today show a calorie bar with what is left or how far over the day is. Each macro with a goal gets its own bar. A bar is full at the goal.
- Vitamins and minerals are measured against the goal, or the FDA Daily Value where none is set. Going over turns the bar red only for calories and for nutrients marked `limit`, such as sodium.
- Goals live in `user_goals` (`src/data/goalStore.ts`), one row per goal: domain, metric, target, unit and `valid_from`. The table is **temporal and append-only**. A newer row for the same metric supersedes the older one from its `valid_from` day; the latest save wins on the same day. A null target ends the goal. Past days are always shown against the goals they had.
- When a goal stopped applying is derived, not stored. In Supabase, query `user_goal_periods`, which adds `valid_to` (exclusive; null is current) and `superseded_by`.
- `domain` also allows `strength`, but nothing writes it yet. Training goals still live in `coaching_profiles`.

## Friends and shared meals

Two people can connect from Settings → Friends (`app/friends.tsx`). Each needs their own account. One creates a single-use code that lasts 7 days and the other enters it; there is no other way to connect. Either side can disconnect, which ends access at once. Meals already added stay in the log they were added to.

- Friends see each other's food log and can add to it. Workouts, goals, custom foods and coaching stay private.
- The Food tab gains a person switch. A friend's day is read-only apart from meals the user added, which can be removed. It goes back 30 days.
- The log screen asks **Who's this for?**: me, the friend, or a split. A split takes the total amount and the user's share (50% to start); the two parts always add up to the total, and are saved together or not at all. The screen also names what the friend already has for that meal.
- Shared meals show "Added by <name>". The server sets this from the signed-in account (`stamp_food_log_author`), so the app cannot claim someone else's name.
- Once an entry is removed, a friend cannot bring it back; only its owner can.
- On the phone a friend's meals live in `friend_food_entries`, apart from `food_log_entries`, so they never count in the user's totals, recents or goals. They work offline: the row and its `friend_food_log_entry` outbox item commit together. If the friend disconnects first, unsent meals are dropped.
- `food_log_entries` in Supabase is therefore readable by friends. **Queries made as a user must filter by `owner_id`.**

Access rules and invites are tested by `supabase/tests/food_friends.sql` (rollback-only).

## USDA catalog

- Source: USDA FoodData Central **SR Legacy** (public domain / CC0), about 7,300 foods after dropping baby foods, Alaska Native foods and commodity entries.
- `scripts/build-usda-foods.mjs` regenerates `src/data/usdaFoods.json` (`node scripts/build-usda-foods.mjs`, or `--source <extracted dir>`). Rows are `[fdcId, name, category, servingLabel, servingGrams, kcal, protein, carbs, fat, micros]` already scaled to the serving; the serving is USDA's first household portion, otherwise 100 g.
- The catalog is bundled, so food search works offline. It is seeded lazily the first time the add screen opens (`ensureFoodCatalog`), never at app launch, and only once per `USDA_CATALOG_VERSION`. A new version refreshes USDA rows and never touches custom or branded foods.

## US brands

- **US brands** searches foods already saved on the phone, then looks up USDA FoodData Central **Branded** data after a 0.7 second pause in typing (3 characters or more).
- The app calls the `food-brands` Edge Function, which requires a signed-in user and reads the `FDC_API_KEY` function secret. The key is never in the app or the repo. The function stores nothing and does not log the search text. USDA receives the search text, not who searched.
- USDA's default limit is 1,000 requests an hour per IP address; going over blocks the key for an hour. The app then shows a "try again later" message.
- Picking a brand saves it in SQLite, so it can be found and logged again offline. Results that are not picked are not stored.
- `src/nutrition/brandedFoods.ts` scales USDA's per-100 values to the labelled serving, keeps the newest copy of each barcode, and drops records without usable nutrition. Foods measured by volume can only be logged by serving, because their weight is unknown.

Deploy (needs the WorkoutPal project's `FDC_API_KEY` secret):

```bash
supabase functions deploy food-brands --project-ref aafxbjevyxrpgyxikxrg
```

Until it is deployed, brand search shows an error with a retry; everything else works.

## Data

- SQLite first: `foods`, `food_log_entries`, `food_catalog_state` (`src/data/foodStore.ts`). Columns added after the first release go through `upgradeFoodSchema`, which runs at launch and keeps existing rows.
- Goals sync as inserts only; the app has no permission to update or delete them.
- Custom foods and log entries sync to Supabase through the outbox (`src/data/foodSync.ts`); USDA and picked brand foods stay on the phone.
- USDA and branded ids are deterministic (`usdaFoodId(fdcId)`). Entries are soft-deleted (`deleted_at`) for Undo.

## Tests

`src/nutrition/*.test.ts` (including the Edge Function handler), `src/data/foodStore.test.ts`, `src/data/database.food.test.ts`, and the Detox journeys in `e2e/workout.test.js`. Release simulator builds use `src/nutrition/brandedFixtures.ts` instead of the network.
