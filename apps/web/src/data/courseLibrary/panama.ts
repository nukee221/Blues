import type { StateLibrary } from '@/lib/courseLibrary';

/**
 * Panama (the country), one part, the week of 2027-01-04: Stephen (2026-12-08) wants it done by Jan 14, when he goes. Stephen: keep both names, the
 * course's own Spanish name with the English one in brackets. The course database lists Panama by country (its
 * "state" is a province number), and has at least Club de Golf de Panamá and Buenaventura (checked 2026-12-07).
 */
export const PANAMA: StateLibrary = {
  state: 'PA',
  name: 'Panama',
  country: 'Panama',
  osmArea: 'PA',
  startsOn: '2027-01-04',
  parts: [
    {
      state: 'PA', part: 1, name: 'All of Panama',
      centers: [{ lat: 8.98, lon: -79.52 }, { lat: 8.40, lon: -80.15 }, { lat: 8.78, lon: -82.43 }, { lat: 9.36, lon: -79.90 }],
      list: [
        { name: 'Club de Golf de Panamá (Panama Golf Club)', city: 'Panama City', access: 'private' },
        { name: 'Santa María Golf & Country Club (Santa Maria Golf Club)', city: 'Panama City', access: 'private' },
        { name: 'Summit Golf & Resort (Summit Golf Club)', city: 'Panama City', access: 'public' },
        { name: 'Tucán Country Club (Tucan Golf Club)', city: 'Panama City', access: 'private' },
        { name: 'Buenaventura Golf Club', city: 'Río Hato', access: 'resort' },
        { name: 'Mantaraya Golf Club', city: 'Farallón', access: 'resort' },
        { name: 'Vista Mar Golf (Vista Mar Golf Club)', city: 'San Carlos', access: 'resort' },
        { name: 'Coronado Golf & Beach Resort (Coronado Golf Club)', city: 'Coronado', access: 'resort' },
        { name: 'Valle Escondido Golf (Hidden Valley Golf)', city: 'Boquete', access: 'resort' },
        { name: 'Club de Golf de David (David Golf Club)', city: 'David', access: 'private' },
        { name: 'Cielo Mar Golf (Cielo Mar Golf Club)', city: 'Chame', access: 'resort' },
      ],
    },
  ],
};
