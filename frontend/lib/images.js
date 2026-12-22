export const IMAGES = {
  aurora: "/pics/aurora.jpg",
  barber: "/pics/barber.jpg",
  hospital: "/pics/hospital.jpg",
  hospitalChina: "/pics/hospital-china.jpg",
  choosingPad: "/pics/choosing-pad.jpg",
  patientQueue: "/pics/patient-queue.jpg",
  tickets: "/pics/tickets.jpg",
};

const CATEGORY_IMAGES = {
  "beauty-wellness": IMAGES.aurora,
  "health-medical": IMAGES.hospital,
  "fitness-sports": IMAGES.tickets,
  "professional-services": IMAGES.choosingPad,
  "food-hospitality": IMAGES.patientQueue,
  "education-training": IMAGES.choosingPad,
  automotive: IMAGES.tickets,
  other: IMAGES.tickets,
};

export function categoryImage(slugOrName = "") {
  const key = String(slugOrName || "").toLowerCase();
  if (CATEGORY_IMAGES[key]) return CATEGORY_IMAGES[key];
  if (key.includes("beauty") || key.includes("wellness")) return IMAGES.aurora;
  if (key.includes("health") || key.includes("medical")) return IMAGES.hospital;
  if (key.includes("fit") || key.includes("sport")) return IMAGES.tickets;
  if (key.includes("professional")) return IMAGES.choosingPad;
  if (key.includes("food") || key.includes("hospitality")) return IMAGES.patientQueue;
  return IMAGES.tickets;
}

export function businessImage(name = "", categoryName = "") {
  const n = String(name || "").toLowerCase();
  if (n.includes("barber") || n.includes("wexa")) return IMAGES.barber;
  if (n.includes("clinic") || n.includes("hospital") || n.includes("dental") || n.includes("medical")) return IMAGES.hospital;
  if (n.includes("aurora") || n.includes("beauty") || n.includes("salon") || n.includes("spa")) return IMAGES.aurora;
  return categoryImage(categoryName);
}
