// Social proof shown on the landing page. The section renders ONLY when these lists contain real entries.
// TODO(founder): add real testimonials/logos with the customer's written permission. Never invent names, quotes,
// logos, ratings or usage numbers.

export type Testimonial = {
  quote: string;
  name: string;
  /** e.g. "Owner, Lotus Hair & Beauty" */
  role: string;
  /** Optional square photo in /public/customers/… */
  photo?: string;
};

export type CustomerLogo = {
  name: string;
  /** SVG/PNG in /public/customers/…, ideally monochrome */
  src: string;
};

export const TESTIMONIALS: Testimonial[] = [];

export const CUSTOMER_LOGOS: CustomerLogo[] = [];
