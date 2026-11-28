// DemoVendor's FAKE data for the fictional "Oasis Mall". In a real system this would be
// the vendor's database. Fields like finder_name are the vendor's own: the Desk Kit
// adapter never reads them.
export const ITEMS = [
  {
    ref: "OM-50112",
    item_type: "Wallet",
    colour: "Black",
    daysAgo: 2,
    found_location: "Food court, table 14",
    status: "in_storage",
    finder_name: "Cleaning team B",
    hidden_attributes: [
      { label: "contents", values: ["cinema ticket", "movie ticket", "تذكرة سينما"] },
      { label: "marks", values: ["broken zip", "zip broken", "سحاب مكسور"] },
      { label: "interior_colour", values: ["blue", "أزرق", "زرقاء"] },
    ],
  },
  {
    ref: "OM-50108",
    item_type: "Sunglasses",
    colour: "Brown",
    daysAgo: 3,
    found_location: "Level 2, near the cinema",
    status: "in_storage",
    finder_name: "Security desk",
    hidden_attributes: [
      { label: "case", values: ["red case", "red", "أحمر"] },
      { label: "marks", values: ["scratch", "scratched left lens", "خدش"] },
    ],
  },
  {
    ref: "OM-50120",
    item_type: "Backpack",
    colour: "Pink",
    daysAgo: 1,
    found_location: "Kids play area",
    status: "in_storage",
    finder_name: "Play area staff",
    hidden_attributes: [
      { label: "contents", values: ["lunch box", "colouring book", "crayons"] },
      { label: "keychain", values: ["unicorn", "يونيكورن"] },
      { label: "interior_colour", values: ["yellow", "أصفر"] },
    ],
  },
  {
    ref: "OM-50099",
    item_type: "Umbrella",
    colour: "Black",
    daysAgo: 6,
    found_location: "Main entrance",
    status: "returned_to_owner",
    finder_name: "Security desk",
    hidden_attributes: [{ label: "marks", values: ["bent spoke"] }, { label: "handle", values: ["wooden"] }],
  },
];
