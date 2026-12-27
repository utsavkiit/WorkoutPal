// FoodData Central "Branded" search response shape, used by unit tests and by
// Release simulator builds with EXPO_PUBLIC_E2E_FIXTURES=1. Never used in production.
const nutrients = (kcal: number, protein: number, carbs: number, fat: number) => [
  { nutrientId: 1008, value: kcal, unitName: 'KCAL' }, { nutrientId: 1003, value: protein, unitName: 'G' },
  { nutrientId: 1005, value: carbs, unitName: 'G' }, { nutrientId: 1004, value: fat, unitName: 'G' },
];

export const BRAND_SEARCH_FIXTURE = {
  foods: [
    { fdcId: 900001, description: 'TEST OAT BAR, HONEY', brandName: 'TRAILHOUSE', brandOwner: 'Trailhouse Foods', gtinUpc: '00000000900001', publishedDate: '2025-01-01', foodCategory: 'Snack Bars', servingSize: 40, servingSizeUnit: 'GRM', householdServingFullText: '1 BAR', foodNutrients: nutrients(400, 10, 60, 12.5) },
    { fdcId: 900002, description: 'TEST OAT BAR, HONEY', brandName: 'TRAILHOUSE', brandOwner: 'Trailhouse Foods', gtinUpc: '900001', publishedDate: '2026-01-01', foodCategory: 'Snack Bars', servingSize: 40, servingSizeUnit: 'g', householdServingFullText: '1 BAR', foodNutrients: [...nutrients(450, 10, 65, 15), { nutrientId: 1079, value: 10, unitName: 'G' }, { nutrientId: 1093, value: 250, unitName: 'MG' }, { nutrientId: 1110, value: 200, unitName: 'IU' }] },
    { fdcId: 900003, description: 'Trailhouse Oat Drink', brandName: 'Trailhouse', gtinUpc: '900003', publishedDate: '2026-01-01', foodCategory: 'Milk Substitutes', servingSize: 240, servingSizeUnit: 'MLT', householdServingFullText: '1 cup', foodNutrients: nutrients(50, 1, 7, 2) },
    { fdcId: 900004, description: 'Trailhouse Mystery Mix', brandName: 'Trailhouse', gtinUpc: '900004', publishedDate: '2026-01-01', servingSize: 30, servingSizeUnit: 'g', foodNutrients: [] },
  ],
};
