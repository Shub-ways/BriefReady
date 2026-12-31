/** Made-up requests for trying the app. None comes from a real client. */
export const EXAMPLES = [
  {
    title: "Candle shop",
    summary: "Online shop with clear exclusions",
    text: `We sell handmade candles and need an online shop before our spring market on 20 April. Customers should be able to browse by scent, pay by card and get an order confirmation email.

Please don't build customer accounts, and no blog. We already have a logo and product photos.

A gift-wrap option at checkout would be nice, but it's not essential.`,
  },
  {
    title: "Dog groomer",
    summary: "Booking tool with missing details",
    text: `Hi! I run a small dog grooming salon and I'm tired of taking bookings by phone 🐶 Can you make something so people can book online?

It should be simple to use and look professional. We'd like reminders to go out too. Ideally it's ready soon!`,
  },
  {
    title: "Festival app",
    summary: "Conflicting and conditional requirements",
    text: `Hi 👋 We need an app for our two-day community festival.

It must work without internet because the signal on site is poor. Visitors should always see schedule changes the moment we make them.

Include a map of the food stalls. If the total stays under $5,000, add a lost-and-found form. Do not collect any personal data. A countdown to the opening would be nice to have.`,
  },
] as const;
