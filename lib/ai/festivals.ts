export type FestivalEntry = {
  slug: string;
  name: string;
  emoji: string;
  date: string; // YYYY-MM-DD (IST)
  defaultDiscount: 50 | 60;
  tagline: string;
};

// Accurate 2026–2027 Indian & International festival calendar (IST dates).
export const FESTIVAL_CALENDAR: FestivalEntry[] = [
  // 2026
  { slug: "new-year", name: "New Year Special", emoji: "🎆", date: "2026-01-01", defaultDiscount: 60, tagline: "Start the year with full OSINT access!" },
  { slug: "makar-sankranti", name: "Makar Sankranti", emoji: "🪁", date: "2026-01-14", defaultDiscount: 50, tagline: "Festive kites & mega savings!" },
  { slug: "republic-day", name: "Republic Day", emoji: "🇮🇳", date: "2026-01-26", defaultDiscount: 60, tagline: "Celebrate Republic Day with 60% off!" },
  { slug: "maha-shivratri", name: "Maha Shivratri", emoji: "🔱", date: "2026-02-15", defaultDiscount: 50, tagline: "Special Maha Shivratri deal!" },
  { slug: "holi", name: "Holi Dhamaka", emoji: "🎨", date: "2026-03-04", defaultDiscount: 60, tagline: "Splash of colors & 60% savings!" },
  { slug: "eid-ul-fitr", name: "Eid Mubarak", emoji: "🌙", date: "2026-03-20", defaultDiscount: 50, tagline: "Celebrate Eid with special CyberX savings!" },
  { slug: "ram-navami", name: "Ram Navami", emoji: "🙏", date: "2026-03-26", defaultDiscount: 50, tagline: "Auspicious Ram Navami offer!" },
  { slug: "independence-day", name: "Independence Day", emoji: "🇮🇳", date: "2026-08-15", defaultDiscount: 60, tagline: "Freedom Sale — unlock Pro & Premium!" },
  { slug: "raksha-bandhan", name: "Raksha Bandhan", emoji: "🎁", date: "2026-08-28", defaultDiscount: 50, tagline: "Gift yourself premium OSINT tools!" },
  { slug: "janmashtami", name: "Janmashtami", emoji: "🦚", date: "2026-09-04", defaultDiscount: 50, tagline: "Special Janmashtami festive discount!" },
  { slug: "ganesh-chaturthi", name: "Ganesh Chaturthi", emoji: "🪔", date: "2026-09-14", defaultDiscount: 50, tagline: "Ganpati Bappa Morya — 50% festive offer!" },
  { slug: "dussehra", name: "Dussehra Sale", emoji: "🏹", date: "2026-10-20", defaultDiscount: 50, tagline: "Victory Day special discount!" },
  { slug: "diwali", name: "Diwali Dhamaka", emoji: "🪔", date: "2026-11-08", defaultDiscount: 60, tagline: "Biggest festival of the year — 60% off!" },
  { slug: "childrens-day", name: "Children's Day", emoji: "🎉", date: "2026-11-14", defaultDiscount: 50, tagline: "Special 1-day festive offer!" },
  { slug: "black-friday", name: "Black Friday", emoji: "🛍️", date: "2026-11-27", defaultDiscount: 60, tagline: "Massive Black Friday flash offer!" },
  { slug: "cyber-monday", name: "Cyber Monday", emoji: "💻", date: "2026-11-30", defaultDiscount: 60, tagline: "Built for cyber researchers — 60% off!" },
  { slug: "christmas", name: "Christmas Special", emoji: "🎄", date: "2026-12-25", defaultDiscount: 60, tagline: "Merry Christmas! Enjoy a one-time festive deal!" },
  { slug: "new-year-eve", name: "Year-End Bash", emoji: "✨", date: "2026-12-31", defaultDiscount: 60, tagline: "Last chance offer before the new year!" },

  // 2027
  { slug: "new-year", name: "New Year Special", emoji: "🎆", date: "2027-01-01", defaultDiscount: 60, tagline: "Happy New Year! Start strong with 60% off!" },
  { slug: "makar-sankranti", name: "Makar Sankranti", emoji: "🪁", date: "2027-01-14", defaultDiscount: 50, tagline: "Festive kites & mega savings!" },
  { slug: "republic-day", name: "Republic Day", emoji: "🇮🇳", date: "2027-01-26", defaultDiscount: 60, tagline: "Celebrate Republic Day with 60% off!" },
  { slug: "maha-shivratri", name: "Maha Shivratri", emoji: "🔱", date: "2027-03-06", defaultDiscount: 50, tagline: "Special Maha Shivratri deal!" },
  { slug: "holi", name: "Holi Dhamaka", emoji: "🎨", date: "2027-03-22", defaultDiscount: 60, tagline: "Splash of colors & 60% savings!" },
  { slug: "independence-day", name: "Independence Day", emoji: "🇮🇳", date: "2027-08-15", defaultDiscount: 60, tagline: "Freedom Sale — unlock Pro & Premium!" },
  { slug: "dussehra", name: "Dussehra Sale", emoji: "🏹", date: "2027-10-09", defaultDiscount: 50, tagline: "Victory Day special discount!" },
  { slug: "diwali", name: "Diwali Dhamaka", emoji: "🪔", date: "2027-10-29", defaultDiscount: 60, tagline: "Biggest festival of the year — 60% off!" },
  { slug: "christmas", name: "Christmas Special", emoji: "🎄", date: "2027-12-25", defaultDiscount: 60, tagline: "Merry Christmas! Enjoy a one-time festive deal!" }
];

export function getIstDateString(date: Date = new Date()): string {
  const ist = new Date(date.getTime() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

export function getActiveFestival(date: Date = new Date()): FestivalEntry | null {
  const today = getIstDateString(date);
  return FESTIVAL_CALENDAR.find(f => f.date === today) || null;
}

export function getUpcomingFestivals(count = 6, date: Date = new Date()): FestivalEntry[] {
  const today = getIstDateString(date);
  return FESTIVAL_CALENDAR
    .filter(f => f.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, count);
}
