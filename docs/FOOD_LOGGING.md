# Food logging

The **Food** tab replaced the Coach tab. Coach reviews and recommendations open from Progress → Weekly review. Coach chat is turned off for now (`CHAT_ENABLED` in `app/coach/index.tsx`); its code and saved data are untouched.

## Behaviour

- Day view (`app/(tabs)/food.tsx`): previous/next day, calorie and macro totals, four meals, delete with Undo.
- Add flow (`app/food/add.tsx`, modal): search, recents, **All foods / US brands / My foods**, log by servings or grams, create a custom food.
- Custom foods can be deleted (soft-archived). Entries already logged keep their own snapshot of name, serving and nutrients, so editing or removing a food never rewrites history.
- Every log has a calorie confidence: **High** (labelled or weighed), **Medium** (restaurant) or **Low** (a friend's place). It belongs to the log, not the food, because the same dish can be weighed at home or guessed at when eating out. High is preselected. Each logged food shows signal bars with the level; tap them to change it.
- Entries logged before confidence existed have `confidence = null` and show "Rate confidence". Analysis must treat null as unknown, not as high.
- Calories are shown as whole numbers; macros keep one decimal.

## USDA catalog

- Source: USDA FoodData Central **SR Legacy** (public domain / CC0), about 7,300 foods after dropping baby foods, Alaska Native foods and commodity entries.
- `scripts/build-usda-foods.mjs` regenerates `src/data/usdaFoods.json` (`node scripts/build-usda-foods.mjs`, or `--source <extracted dir>`). Rows are `[fdcId, name, category, servingLabel, servingGrams, kcal, protein, carbs, fat]` already scaled to the serving; the serving is USDA's first household portion, otherwise 100 g.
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
- Custom foods and log entries sync to Supabase through the outbox (`src/data/foodSync.ts`); USDA and picked brand foods stay on the phone.
- USDA and branded ids are deterministic (`usdaFoodId(fdcId)`). Entries are soft-deleted (`deleted_at`) for Undo.

## Tests

`src/nutrition/*.test.ts` (including the Edge Function handler), `src/data/foodStore.test.ts`, `src/data/database.food.test.ts`, and the Detox journeys in `e2e/workout.test.js`. Release simulator builds use `src/nutrition/brandedFixtures.ts` instead of the network.
