// "Hear it" section on the landing page.
// TODO(founder): replace the placeholder files in /public/audio with real recordings (MP3, mono, ~64 kbps is plenty),
// then update each `duration` and rewrite each `transcript` so the lines and timestamps match the real audio.
// The current files are SILENT placeholders of the right length; don't ship them to production.

export type TranscriptLine = {
  /** Seconds from the start of the recording when this line begins. */
  at: number;
  who: "agent" | "customer";
  text: string;
};

export type DemoCall = {
  id: string;
  title: string;
  /** Short context line under the title. */
  context: string;
  direction: "inbound" | "outbound";
  /** Seconds. Shown before the audio's own metadata has loaded. */
  duration: number;
  src: string;
  transcript: TranscriptLine[];
};

export const DEMO_CALLS: DemoCall[] = [
  {
    id: "salon-booking",
    title: "Salon booking",
    context: "Incoming call · books a haircut and colour",
    direction: "inbound",
    duration: 42,
    src: "/audio/salon-booking.mp3", // TODO(founder): real recording
    transcript: [
      { at: 0, who: "agent", text: "Hi, thanks for calling Lotus Hair & Beauty. How can I help?" },
      { at: 4, who: "customer", text: "Hi, can I book a haircut and colour for Saturday?" },
      { at: 9, who: "agent", text: "Sure. On Saturday I have 10:30 in the morning or 2:00 in the afternoon. Which would you like?" },
      { at: 16, who: "customer", text: "Two o'clock works." },
      { at: 19, who: "agent", text: "Great. Can I have your name, please?" },
      { at: 22, who: "customer", text: "It's Maya." },
      { at: 24, who: "agent", text: "Thanks, Maya. You're booked for a haircut and colour this Saturday at 2:00 PM. I'll send the details on WhatsApp now." },
      { at: 34, who: "customer", text: "Perfect, thank you." },
      { at: 36, who: "agent", text: "You're welcome. See you on Saturday!" },
    ],
  },
  {
    id: "restaurant-order",
    title: "Restaurant order",
    context: "Incoming call · delivery order with fee and payment",
    direction: "inbound",
    duration: 65,
    src: "/audio/restaurant-order.mp3", // TODO(founder): real recording
    transcript: [
      { at: 0, who: "agent", text: "Hello, Harbour Kitchen. Would you like to order, or book a table?" },
      { at: 5, who: "customer", text: "To order, for delivery please." },
      { at: 8, who: "agent", text: "Of course. What would you like?" },
      { at: 10, who: "customer", text: "Two chicken kottu and one large lime juice." },
      { at: 15, who: "agent", text: "Two chicken kottu and one large lime juice. Anything else?" },
      { at: 20, who: "customer", text: "That's all." },
      { at: 22, who: "agent", text: "Where should we deliver it?" },
      { at: 25, who: "customer", text: "14 Park Road, near the post office." },
      { at: 30, who: "agent", text: "Thanks. That's $24.00 for the food plus a $3.00 delivery fee, so $27.00 in total. You can pay cash on delivery or by bank transfer." },
      { at: 45, who: "customer", text: "Cash is fine." },
      { at: 48, who: "agent", text: "Cash on delivery it is. Your order is confirmed, and I've sent a summary to you on WhatsApp." },
      { at: 58, who: "customer", text: "Great, thanks." },
      { at: 60, who: "agent", text: "Thank you for ordering with us!" },
    ],
  },
  {
    id: "outbound-reminder",
    title: "Outbound reminder call",
    context: "Campaign call · confirms and moves an appointment",
    direction: "outbound",
    duration: 30,
    src: "/audio/outbound-reminder.mp3", // TODO(founder): real recording
    transcript: [
      { at: 0, who: "agent", text: "Hi Daniel, this is the assistant from Bright Smile Dental, calling about your appointment tomorrow at 10:00 AM. Can you still make it?" },
      { at: 9, who: "customer", text: "Oh, actually, could I move it to the afternoon?" },
      { at: 13, who: "agent", text: "Sure. Tomorrow afternoon I have 3:30 or 4:15." },
      { at: 18, who: "customer", text: "3:30, please." },
      { at: 20, who: "agent", text: "Done. You're now booked for tomorrow at 3:30 PM, and I'll send a confirmation on WhatsApp. Have a good day!" },
    ],
  },
];
