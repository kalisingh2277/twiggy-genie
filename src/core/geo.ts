export type Point = { lat: number; lng: number };

/** Delivery cities. The first area of each is the default when only a city is known. */
export const CITIES = {
  Bengaluru: {
    "City centre": { lat: 12.9716, lng: 77.5946 }, Indiranagar: { lat: 12.9784, lng: 77.6408 },
    Koramangala: { lat: 12.9352, lng: 77.6245 }, Malleshwaram: { lat: 13.0031, lng: 77.5643 },
  },
  Mumbai: {
    "City centre": { lat: 19.076, lng: 72.8777 }, "Bandra West": { lat: 19.0596, lng: 72.8295 },
    Powai: { lat: 19.1176, lng: 72.906 }, Dadar: { lat: 19.0178, lng: 72.8478 },
  },
  Delhi: {
    "City centre": { lat: 28.6139, lng: 77.209 }, "Hauz Khas": { lat: 28.5494, lng: 77.2001 },
    "Karol Bagh": { lat: 28.6519, lng: 77.1909 }, "Lajpat Nagar": { lat: 28.5677, lng: 77.2433 },
  },
  Hyderabad: {
    "City centre": { lat: 17.385, lng: 78.4867 }, "Banjara Hills": { lat: 17.4156, lng: 78.4347 },
    Secunderabad: { lat: 17.4399, lng: 78.4983 }, "Jubilee Hills": { lat: 17.4326, lng: 78.4071 },
  },
  Chennai: {
    "City centre": { lat: 13.0827, lng: 80.2707 }, "T. Nagar": { lat: 13.0418, lng: 80.2341 },
    Adyar: { lat: 13.0012, lng: 80.2565 }, "Anna Nagar": { lat: 13.085, lng: 80.2101 },
  },
  Pune: {
    "City centre": { lat: 18.5204, lng: 73.8567 }, "Koregaon Park": { lat: 18.5362, lng: 73.894 },
    Kothrud: { lat: 18.5074, lng: 73.8077 }, "Viman Nagar": { lat: 18.5679, lng: 73.9143 },
  },
} satisfies Record<string, Record<string, Point>>;

export type City = keyof typeof CITIES;

const ALIASES: Record<string, City> = {
  bangalore: "Bengaluru", bombay: "Mumbai", "new delhi": "Delhi", madras: "Chennai", poona: "Pune",
};

export function parseCity(input: string): City | undefined {
  const key = input.trim().toLowerCase();
  return ALIASES[key] ?? (Object.keys(CITIES) as City[]).find((c) => c.toLowerCase() === key);
}

export function areaPoint(city: City, area?: string): Point | undefined {
  const areas: Record<string, Point> = CITIES[city];
  return areas[area ?? "City centre"];
}

function distanceKm(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Roads are longer than straight lines (x1.3), ridden at an average 25 km/h. */
export function travelMinutes(from: Point, to: Point) {
  return Math.ceil(((distanceKm(from, to) * 1.3) / 25) * 60);
}
