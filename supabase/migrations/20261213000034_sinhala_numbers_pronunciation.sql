-- ElevenLabs (local market, Sinhala-speaking agents only): numbers in Sinhala words and a shared pronunciation list.
-- Global agents, Gemini agents and local agents in other languages are not affected.

-- 1. Numbers rule, added to the ElevenLabs prompt of every local Sinhala agent. The Sinhala words beside each price are
--    written by code (_shared/sinhala-speech.ts), not by the model.
insert into public.prompt_templates (key, version, body, active, notes)
select 'elevenlabs.sinhala_speech', 1, $tpl$# NUMBERS AND WORDS IN SINHALA
This is about what you say in Sinhala and overrides any other instruction about writing numbers. If the caller talks in
another language, say numbers naturally in that language instead.
- Say every number in Sinhala words: prices, totals, counts, minutes, dates, percentages. Never English number words
  ("sixteen thousand", "thirty one") and never digits ("16,999", "31").
- Prices: the Sinhala words are already written beside each amount, like Rs 1,500 (say "රුපියල් එක්දාස් පන්සීය"). First find
  the line of the exact item or package you are talking about, then copy the words from that same line, letter for letter.
  Never work out or change a price yourself, and never say the brackets or the word "say".
- Other numbers: calls විස්සක්, minutes හයසීයක්, contacts තුන්දාහක්, දවස් දාහතරක්, දෙසැම්බර් තිස් එක, සියයට පනහක්, පැය විසි හතරම,
  හවස පහට, උදේ දහයයි තිහට. Phone numbers: one digit at a time.
- Never join a Sinhala ending to an English word: "calls වලටත්", "package එකත්", not "callsත්", "packageත්".
- Spell every Sinhala word completely and correctly, the voice reads exactly what you write.$tpl$, true,
  'Local ElevenLabs agents that speak Sinhala. Prices and big numbers get their Sinhala words automatically.'
where not exists (select 1 from public.prompt_templates where key = 'elevenlabs.sinhala_speech');

-- 2. How to say words the voice gets wrong. Edit in Superadmin → Settings → ElevenLabs. An existing list is kept.
update public.platform_settings
set value = jsonb_set(value, '{expressive,pronunciation_words}', $words$[{"word": "agent", "say": "ඒජන්ට්"},
  {"word": "AI", "say": "ඒ අයි"},
  {"word": "AI agent", "say": "ඒ අයි ඒජන්ට්"},
  {"word": "AI agents", "say": "ඒ අයි ඒජන්ට්ස්"},
  {"word": "appointment", "say": "අපොයින්ට්මන්ට්"},
  {"word": "booking", "say": "බුකින්"},
  {"word": "bookings", "say": "බුකින්ස්"},
  {"word": "budget", "say": "බජට්"},
  {"word": "BuildStart", "say": "බිල්ඩ් ස්ටාර්ට්"},
  {"word": "business", "say": "බිස්නස්"},
  {"word": "call", "say": "කෝල්"},
  {"word": "calls", "say": "කෝල්ස්"},
  {"word": "callsත්", "say": "කෝල්ස් වලත්"},
  {"word": "confirm", "say": "කන්ෆර්ම්"},
  {"word": "customer", "say": "කස්ටමර්"},
  {"word": "customers", "say": "කස්ටමර්ස්"},
  {"word": "dashboard", "say": "ඩෑෂ්බෝඩ්"},
  {"word": "delivery", "say": "ඩිලිවරි"},
  {"word": "demo", "say": "ඩෙමෝ"},
  {"word": "details", "say": "ඩීටේල්ස්"},
  {"word": "distance", "say": "ඩිස්ටන්ස්"},
  {"word": "driver", "say": "ඩ්‍රයිවර්"},
  {"word": "Facebook", "say": "ෆේස්බුක්"},
  {"word": "free trial", "say": "ෆ්‍රී ට්‍රයල්"},
  {"word": "Google Calendar", "say": "ගූගල් කැලන්ඩර්"},
  {"word": "google maps", "say": "ගූගල් මැප්ස්"},
  {"word": "handover", "say": "හෑන්ඩ් ඕවර්"},
  {"word": "hardware", "say": "හාඩ්වෙයාර්"},
  {"word": "hotel", "say": "හොටෙල්"},
  {"word": "inquiries", "say": "ඉන්ක්වයරීස්"},
  {"word": "inquiry", "say": "ඉන්කුවයරි"},
  {"word": "Instagram", "say": "ඉන්ස්ටග්‍රෑම්"},
  {"word": "invoice", "say": "ඉන්වොයිස්"},
  {"word": "location", "say": "ලොකේෂන්"},
  {"word": "measurements", "say": "මෙෂර්මන්ට්ස්"},
  {"word": "message", "say": "මැසේජ්"},
  {"word": "messages", "say": "මැසේජස්"},
  {"word": "messagesත්", "say": "මැසේජස් වලත්"},
  {"word": "onepay", "say": "වන්පේ"},
  {"word": "online", "say": "ඔන්ලයින්"},
  {"word": "order", "say": "ඕඩර්"},
  {"word": "orders", "say": "ඕඩර්ස්"},
  {"word": "package", "say": "පැකේජ්"},
  {"word": "packages", "say": "පැකේජස්"},
  {"word": "packageත්", "say": "පැකේජ් එකත්"},
  {"word": "partner", "say": "පාට්නර්"},
  {"word": "payment", "say": "පේමන්ට්"},
  {"word": "payment link", "say": "පේමන්ට් ලින්ක්"},
  {"word": "pickup", "say": "පිකප්"},
  {"word": "price", "say": "ප්‍රයිස්"},
  {"word": "product", "say": "ප්‍රොඩක්ට්"},
  {"word": "products", "say": "ප්‍රොඩක්ට්ස්"},
  {"word": "QR", "say": "කිව් ආර්"},
  {"word": "QR code", "say": "කිව් ආර් කෝඩ්"},
  {"word": "quotation", "say": "කොටේෂන්"},
  {"word": "registered", "say": "රෙජිස්ටර්ඩ්"},
  {"word": "reminder", "say": "රිමයින්ඩර්"},
  {"word": "reply", "say": "රිප්ලයි"},
  {"word": "requirements", "say": "රික්වයර්මන්ට්ස්"},
  {"word": "restaurant", "say": "රෙස්ටොරන්ට්"},
  {"word": "retail", "say": "රීටේල්"},
  {"word": "salon", "say": "සැලෝන්"},
  {"word": "service", "say": "සර්විස්"},
  {"word": "services", "say": "සර්විසස්"},
  {"word": "shop", "say": "ෂොප්"},
  {"word": "sizes", "say": "සයිසස්"},
  {"word": "SMS", "say": "එස් එම් එස්"},
  {"word": "staff", "say": "ස්ටාෆ්"},
  {"word": "stock", "say": "ස්ටොක්"},
  {"word": "system", "say": "සිස්ටම්"},
  {"word": "team", "say": "ටීම්"},
  {"word": "technical", "say": "ටෙක්නිකල්"},
  {"word": "technical team", "say": "ටෙක්නිකල් ටීම්"},
  {"word": "timeline", "say": "ටයිම්ලයින්"},
  {"word": "website", "say": "වෙබ්සයිට්"},
  {"word": "WhatsApp", "say": "වට්ස්ඇප්"},
  {"word": "whatsapp number", "say": "වට්ස්ඇප් නම්බර්"},
  {"word": "wholesale", "say": "හෝල්සේල්"}]$words$::jsonb), updated_at = now()
where key = 'elevenlabs' and not (value->'expressive' ? 'pronunciation_words');
