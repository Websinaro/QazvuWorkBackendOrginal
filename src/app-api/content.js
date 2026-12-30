// Terms served to the mobile app. REPLACE the terms with your real legal text before release.
const TERMS = {
  customer: 'DRAFT TERMS (customer)\n\n1. Using QazvuWork\nThis is test text served by the mock server.\n\n2. Bookings\nBook only what you need.\n\n3. Your data\nTest data only.',
  professional: 'DRAFT RULES (professional)\n\n' + Array.from({ length: 14 }, (_, i) => `${i + 1}. Rule ${i + 1}\nThis is long enough test text so the app requires scrolling to the bottom before Accept becomes active. Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore.\n`).join('\n'),
};
module.exports = { TERMS };
