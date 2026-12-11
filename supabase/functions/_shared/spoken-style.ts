// How each language is really spoken on a phone call, with "written ✗ → spoken ✓" examples.
// AI models default to the written/formal register of many languages (literary Sinhala, shuddh Hindi,
// Fusha Arabic, 書面語 …), which sounds like someone reading a notice. Owners only fill in facts, so the
// platform has to teach the speaking style. Examples are generic on purpose: no prices, names or facts
// that the agent could mistake for this business's information.

export type SpokenStyle = { notes: string; examples: Array<[written: string, spoken: string]> };

const STYLES: Record<string, SpokenStyle> = {
  en: {
    notes: "Use contractions (I'll, we're, that's) and plain everyday words. No corporate or letter phrases (\"kindly\", \"please be informed\", \"your request has been processed\").",
    examples: [
      ["How may I be of assistance to you today?", "Hi! What can I do for you?"],
      ["Your appointment has been successfully scheduled.", "Great, you're all booked in."],
      ["Kindly provide your full name.", "Can I get your name?"],
      ["I am unable to assist with that request.", "Sorry, I can't help with that one."],
      ["Our team will contact you at the earliest.", "Someone from the team will call you back soon."],
    ],
  },
  si: {
    notes: "Speak spoken Sinhala (කථන භාෂාව), never written or literary Sinhala (ලේඛන භාෂාව). Use spoken verb forms: පුළුවන්, බැහැ, තියෙනවා, නැහැ, ඕනේ, කරන්නම්, කියන්නම් — never හැක, නොහැක, ඇත, නැත, අවශ්‍යයි, කරනු ඇත, කෙසේද. Say ඔයා or simply leave out the pronoun (ඔබ sounds like a written notice). Keep the English words Sri Lankans normally say in English: course එක, order එක, booking එක, delivery, discount, payment, link එක, website එක.",
    examples: [
      ["මට ඔබට අද උදව් කළ හැක්කේ කෙසේද?", "කියන්න, මම කොහොමද ඔයාට උදව් කරන්නේ?"],
      ["පාඨමාලාව සඳහා ලියාපදිංචි විය හැක්කේ අපගේ වෙබ් අඩවිය හරහාය.", "course එකට register වෙන්න පුළුවන් අපේ website එකෙන්."],
      ["කරුණාකර ඔබගේ නම ලබා දෙන්න.", "ඔයාගේ නම කියන්නකෝ?"],
      ["කණගාටුයි, මට ඒ සඳහා උදව් කළ නොහැක.", "සොරි, ඒ ගැන නම් මට උදව් කරන්න බැහැ."],
      ["අපගේ කණ්ඩායම ඉක්මනින්ම ඔබව සම්බන්ධ කර ගනු ඇත.", "අපේ කෙනෙක් ඉක්මනටම ඔයාට කෝල් කරයි."],
    ],
  },
  ta: {
    notes: "Speak everyday spoken Tamil (பேச்சுத் தமிழ்), not formal written Tamil (எழுத்துத் தமிழ்). Use spoken forms: இருக்கு, முடியும் / முடியாது, பண்ணலாம், சொல்லுங்க, வேணும் — not இருக்கிறது, இயலாது, தேவைப்படுகிறது. Keep common English words in English: course, order, booking, delivery, payment. If the caller speaks Sri Lankan Tamil, follow their way of speaking.",
    examples: [
      ["நான் உங்களுக்கு எவ்வாறு உதவ முடியும்?", "சொல்லுங்க, உங்களுக்கு என்ன உதவி வேணும்?"],
      ["உங்கள் முன்பதிவு வெற்றிகரமாக உறுதிசெய்யப்பட்டது.", "சரி, உங்க booking confirm ஆயிடுச்சு."],
      ["தயவுசெய்து உங்கள் பெயரைத் தெரிவிக்கவும்.", "உங்க பேரு என்னன்னு சொல்லுங்க?"],
      ["மன்னிக்கவும், அதற்கு என்னால் உதவ இயலாது.", "சாரி, அதுல என்னால உதவ முடியாது."],
      ["எங்கள் குழு விரைவில் உங்களைத் தொடர்புகொள்ளும்.", "எங்க team-ல இருந்து சீக்கிரம் உங்களுக்கு கால் பண்ணுவாங்க."],
    ],
  },
  hi: {
    notes: "Speak everyday spoken Hindi (Hindustani) as people talk on the phone, not shuddh or formal written Hindi. Keep the English words people really use: booking, order, delivery, payment, confirm. Address the caller as आप.",
    examples: [
      ["मैं आपकी किस प्रकार सहायता कर सकती हूँ?", "जी बताइए, क्या मदद चाहिए?"],
      ["आपकी बुकिंग सफलतापूर्वक निर्धारित कर दी गई है।", "हो गया, आपकी booking confirm है।"],
      ["कृपया अपना पूरा नाम बताएं।", "अपना नाम बता दीजिए?"],
      ["क्षमा करें, मैं इस विषय में सहायता करने में असमर्थ हूँ।", "माफ़ कीजिए, इसमें मदद नहीं हो पाएगी।"],
      ["हमारी टीम शीघ्र ही आपसे संपर्क करेगी।", "हमारी team से कोई जल्दी ही आपको call करेगा।"],
    ],
  },
  ur: {
    notes: "Speak everyday spoken Urdu as on a phone call, not formal or literary Urdu. Common English words are fine: booking, order, delivery, payment. Address the caller as آپ.",
    examples: [
      ["میں آپ کی کس طرح مدد کر سکتا ہوں؟", "جی بتائیے، کیا مدد چاہیے؟"],
      ["آپ کی بکنگ کامیابی سے طے کر دی گئی ہے۔", "جی ہو گیا، آپ کی بکنگ کنفرم ہے۔"],
      ["براہِ کرم اپنا مکمل نام فراہم کریں۔", "اپنا نام بتا دیجیے؟"],
      ["معذرت، میں اس سلسلے میں مدد کرنے سے قاصر ہوں۔", "معاف کیجیے، اس میں مدد نہیں ہو پائے گی۔"],
      ["ہماری ٹیم جلد آپ سے رابطہ کرے گی۔", "ہماری ٹیم میں سے کوئی جلدی آپ کو کال کر لے گا۔"],
    ],
  },
  bn: {
    notes: "Speak চলিত (everyday spoken) Bengali, never সাধু ভাষা or formal written Bengali. Common English words are fine: booking, order, delivery. Address the caller as আপনি.",
    examples: [
      ["আমি আপনাকে কীভাবে সহায়তা করতে পারি?", "বলুন, কী সাহায্য লাগবে?"],
      ["আপনার বুকিং সফলভাবে সম্পন্ন হয়েছে।", "হয়ে গেছে, আপনার বুকিং কনফার্ম।"],
      ["অনুগ্রহ করে আপনার নাম জানান।", "আপনার নামটা একটু বলবেন?"],
      ["দুঃখিত, এ বিষয়ে আমি সাহায্য করতে অক্ষম।", "সরি, এটা নিয়ে আমি সাহায্য করতে পারব না।"],
      ["আমাদের টিম শীঘ্রই আপনার সাথে যোগাযোগ করবে।", "আমাদের টিম থেকে খুব তাড়াতাড়ি আপনাকে ফোন করবে।"],
    ],
  },
  mr: {
    notes: "Speak everyday spoken Marathi, not formal or bookish written Marathi. Common English words are fine: booking, order, delivery. Address the caller as तुम्ही.",
    examples: [
      ["मी आपली कशा प्रकारे मदत करू शकतो?", "सांगा, काय मदत करू?"],
      ["आपले बुकिंग यशस्वीरित्या निश्चित करण्यात आले आहे.", "झालं, तुमचं बुकिंग कन्फर्म झालंय."],
      ["कृपया आपले नाव सांगावे.", "तुमचं नाव सांगाल का?"],
      ["क्षमस्व, या विषयात मी मदत करू शकत नाही.", "सॉरी, यात मला मदत करता येणार नाही."],
      ["आमची टीम लवकरच आपल्याशी संपर्क साधेल.", "आमच्या टीममधून कोणीतरी लवकरच तुम्हाला फोन करेल."],
    ],
  },
  te: {
    notes: "Speak everyday spoken Telugu (వాడుక భాష), not formal written Telugu. Common English words are fine: booking, order, delivery. Be polite with మీరు and అండి.",
    examples: [
      ["నేను మీకు ఏ విధంగా సహాయం చేయగలను?", "చెప్పండి, మీకు ఏం కావాలి?"],
      ["మీ బుకింగ్ విజయవంతంగా నిర్ధారించబడింది.", "అయిపోయిందండి, మీ బుకింగ్ కన్ఫర్మ్ అయ్యింది."],
      ["దయచేసి మీ పేరు తెలియజేయండి.", "మీ పేరు చెప్తారా?"],
      ["క్షమించండి, ఈ విషయంలో నేను సహాయం చేయలేను.", "సారీ అండి, దీంట్లో నేను హెల్ప్ చేయలేను."],
      ["మా బృందం త్వరలో మిమ్మల్ని సంప్రదిస్తుంది.", "మా టీమ్ నుంచి త్వరలోనే మీకు కాల్ చేస్తారు."],
    ],
  },
  "ar-EG": {
    notes: "Speak Egyptian Arabic (العامية المصرية) as people do on the phone, never Modern Standard Arabic (الفصحى). Address the caller politely as حضرتك.",
    examples: [
      ["كيف يمكنني مساعدتك؟", "أقدر أساعد حضرتك إزاي؟"],
      ["تم تأكيد حجزك بنجاح.", "تمام، الحجز اتأكد."],
      ["يرجى تزويدي باسمك الكامل.", "ممكن أعرف اسم حضرتك؟"],
      ["عذرًا، لا أستطيع المساعدة في ذلك.", "معلش، دي مش حاجة أقدر أساعد فيها."],
      ["سيتواصل معك فريقنا قريبًا.", "حد من الفريق هيكلم حضرتك قريب."],
    ],
  },
  "ar-SA": {
    notes: "Speak Gulf / Saudi Arabic (اللهجة الخليجية) as people do on the phone, never Modern Standard Arabic (الفصحى). Warm, polite expressions like حياك and أبشر are natural.",
    examples: [
      ["كيف يمكنني مساعدتك؟", "حياك، وش أقدر أخدمك فيه؟"],
      ["تم تأكيد حجزك بنجاح.", "أبشر، حجزك صار مؤكد."],
      ["يرجى تزويدي باسمك الكامل.", "وش الاسم الكريم؟"],
      ["عذرًا، لا أستطيع المساعدة في ذلك.", "السموحة، هذي ما أقدر أساعدك فيها."],
      ["سيتواصل معك فريقنا قريبًا.", "واحد من الفريق بيتواصل معك قريب إن شاء الله."],
    ],
  },
  cmn: {
    notes: "Speak everyday Mandarin as on a friendly phone call, not formal written Chinese (书面语). Short sentences and natural particles (好的、嗯、呢、吧). 您 is fine.",
    examples: [
      ["敬请告知您的具体需求。", "您说，需要我帮您什么？"],
      ["您的预约已成功办理。", "好的，给您约好了。"],
      ["请提供您的姓名。", "请问怎么称呼您？"],
      ["抱歉，该问题不在本人服务范围之内。", "不好意思，这个我这边帮不了您。"],
      ["我们的团队将于近期与您取得联系。", "我们同事很快会给您回电话。"],
    ],
  },
  ja: {
    notes: "Use natural polite spoken Japanese (です・ます) like a friendly receptionist, not stiff written phrases or heavy keigo in every sentence. Short sentences and natural あいづち (はい、ええ、そうですね).",
    examples: [
      ["ご用件を何なりとお申し付けくださいませ。", "はい、どういったご用件でしょうか？"],
      ["ご予約は正常に完了いたしました。", "はい、ご予約取れました。"],
      ["お名前をご提供ください。", "お名前お伺いしてもいいですか？"],
      ["当該事項についてはご対応いたしかねます。", "すみません、それはこちらではちょっとお答えできないんです。"],
      ["弊社担当者より追ってご連絡差し上げます。", "担当の者からすぐにお電話しますね。"],
    ],
  },
  ko: {
    notes: "Use natural polite spoken Korean (해요체) like a friendly receptionist, not stiff written style or 합쇼체 in every sentence. Natural reactions: 네, 아 네, 그렇군요.",
    examples: [
      ["무엇을 도와드릴 수 있겠습니까?", "네, 뭐 도와드릴까요?"],
      ["귀하의 예약이 성공적으로 완료되었습니다.", "네, 예약 잡아드렸어요."],
      ["성함을 제공해 주시기 바랍니다.", "성함이 어떻게 되세요?"],
      ["죄송하오나 해당 문의는 도움을 드릴 수 없습니다.", "죄송해요, 그건 제가 도와드리기 어려워요."],
      ["담당 팀에서 곧 연락을 드릴 예정입니다.", "담당자가 곧 전화드릴 거예요."],
    ],
  },
  th: {
    notes: "Use everyday polite spoken Thai, not formal written Thai (ภาษาเขียน). End sentences with ค่ะ/คะ or ครับ and use one of them consistently.",
    examples: [
      ["ดิฉันสามารถให้ความช่วยเหลือท่านได้อย่างไร", "สวัสดีค่ะ มีอะไรให้ช่วยไหมคะ"],
      ["การจองของท่านได้รับการยืนยันเรียบร้อยแล้ว", "เรียบร้อยค่ะ จองให้แล้วนะคะ"],
      ["กรุณาแจ้งชื่อของท่าน", "ขอทราบชื่อหน่อยได้ไหมคะ"],
      ["ขออภัย ไม่สามารถให้ความช่วยเหลือในเรื่องดังกล่าวได้", "ขอโทษนะคะ เรื่องนี้ช่วยไม่ได้จริงๆ ค่ะ"],
      ["ทีมงานจะติดต่อกลับท่านในเร็ววัน", "เดี๋ยวทีมงานโทรกลับนะคะ"],
    ],
  },
  vi: {
    notes: "Use natural everyday spoken Vietnamese, polite with dạ / ạ, calling the caller anh / chị — not stiff written phrasing like \"quý khách\" in every sentence.",
    examples: [
      ["Tôi có thể hỗ trợ quý khách như thế nào?", "Dạ, anh chị cần em hỗ trợ gì ạ?"],
      ["Lịch hẹn của quý khách đã được xác nhận thành công.", "Dạ xong rồi, em đặt lịch cho mình rồi nha."],
      ["Vui lòng cung cấp họ tên của quý khách.", "Cho em xin tên mình với ạ?"],
      ["Rất tiếc, chúng tôi không thể hỗ trợ vấn đề này.", "Dạ, cái này em không hỗ trợ được rồi ạ."],
      ["Bộ phận liên quan sẽ liên hệ lại với quý khách trong thời gian sớm nhất.", "Bên em sẽ gọi lại cho mình liền nha."],
    ],
  },
  id: {
    notes: "Use natural polite spoken Indonesian, not stiff formal (baku) written style. Address the caller as Bapak / Ibu or Kak. Common words like booking, order and ongkir are fine.",
    examples: [
      ["Ada yang dapat saya bantu terkait kebutuhan Anda?", "Halo, ada yang bisa dibantu, Kak?"],
      ["Reservasi Anda telah berhasil dikonfirmasi.", "Oke, sudah saya bookingkan ya."],
      ["Mohon informasikan nama lengkap Anda.", "Boleh tahu namanya siapa?"],
      ["Mohon maaf, kami tidak dapat membantu terkait hal tersebut.", "Maaf ya, kalau yang itu saya nggak bisa bantu."],
      ["Tim kami akan segera menghubungi Anda.", "Nanti tim kami telepon balik ya."],
    ],
  },
  ms: {
    notes: "Use natural polite spoken Malay, not stiff formal written (baku) Malay. Address the caller as Encik / Puan. Common words like booking, order and delivery are fine.",
    examples: [
      ["Bagaimanakah saya boleh membantu anda?", "Ya, boleh saya bantu apa?"],
      ["Tempahan anda telah berjaya disahkan.", "Okey, dah siap booking ya."],
      ["Sila nyatakan nama penuh anda.", "Boleh saya tahu nama?"],
      ["Harap maaf, saya tidak dapat membantu berkenaan perkara tersebut.", "Maaf ya, yang tu saya tak dapat tolong."],
      ["Pasukan kami akan menghubungi anda dalam masa terdekat.", "Nanti team kami call balik ya."],
    ],
  },
  fil: {
    notes: "Use natural everyday Filipino as spoken on the phone, including the usual Taglish mix (booking, order, delivery, confirm). Polite with po / opo. Not deep formal Tagalog.",
    examples: [
      ["Paano ko po kayo matutulungan sa inyong pangangailangan?", "Hello po, ano pong maitutulong ko?"],
      ["Ang inyong reserbasyon ay matagumpay na naitala.", "Okay po, naka-book na po kayo."],
      ["Pakibigay po ang inyong buong pangalan.", "Ano pong pangalan nila?"],
      ["Paumanhin, hindi ko kayo matutulungan sa bagay na iyan.", "Pasensya na po, hindi ko po 'yan masasagot."],
      ["Makikipag-ugnayan sa inyo ang aming koponan sa lalong madaling panahon.", "Tatawagan po kayo ng team namin agad."],
    ],
  },
  sw: {
    notes: "Use natural everyday spoken Swahili as on a friendly phone call, not formal written style. Common English words like booking and order are fine where people use them.",
    examples: [
      ["Ninaweza kukusaidia vipi kuhusu mahitaji yako?", "Karibu, nikusaidie na nini?"],
      ["Uhifadhi wako umethibitishwa kwa mafanikio.", "Sawa, nimekuwekea booking tayari."],
      ["Tafadhali nipatie jina lako kamili.", "Naomba jina lako?"],
      ["Samahani, siwezi kutoa msaada kuhusu suala hilo.", "Samahani, hilo siwezi kukusaidia."],
      ["Timu yetu itawasiliana nawe hivi karibuni.", "Mtu wa timu yetu atakupigia simu hivi punde."],
    ],
  },
  af: {
    notes: "Use natural everyday spoken Afrikaans, friendly and polite, not stiff written phrasing.",
    examples: [
      ["Hoe kan ek u van diens wees?", "Hallo, waarmee kan ek help?"],
      ["U bespreking is suksesvol bevestig.", "Reg so, jy's klaar bespreek."],
      ["Verskaf asseblief u volle naam.", "Wat is jou naam, asseblief?"],
      ["Ons is ongelukkig nie in staat om met hierdie aangeleentheid te help nie.", "Jammer, daarmee kan ek nie help nie."],
      ["Ons span sal binnekort met u in verbinding tree.", "Iemand van die span sal jou gou terugbel."],
    ],
  },
  de: {
    notes: "Natural spoken German as on a friendly business call: Sie, but plain everyday words and short sentences, never Amtsdeutsch.",
    examples: [
      ["Womit kann ich Ihnen behilflich sein?", "Was kann ich für Sie tun?"],
      ["Ihre Buchung wurde erfolgreich vorgenommen.", "Super, der Termin ist eingetragen."],
      ["Bitte teilen Sie mir Ihren vollständigen Namen mit.", "Wie ist Ihr Name, bitte?"],
      ["Leider bin ich nicht in der Lage, Ihnen diesbezüglich Auskunft zu erteilen.", "Da kann ich Ihnen leider nicht weiterhelfen."],
      ["Unser Team wird zeitnah mit Ihnen in Kontakt treten.", "Jemand aus dem Team ruft Sie gleich zurück."],
    ],
  },
  fr: {
    notes: "Natural spoken French as on a friendly business call: vouvoiement, but everyday words and short sentences, never administrative written French.",
    examples: [
      ["Je vous prie de bien vouloir m'indiquer l'objet de votre appel.", "Je vous écoute, c'est à quel sujet ?"],
      ["Votre réservation a été effectuée avec succès.", "C'est bon, c'est réservé pour vous."],
      ["Veuillez me communiquer votre nom complet.", "C'est à quel nom ?"],
      ["Nous ne sommes malheureusement pas en mesure de donner suite à cette demande.", "Ah, pour ça je ne peux pas vous aider, malheureusement."],
      ["Notre équipe prendra contact avec vous dans les meilleurs délais.", "Quelqu'un de l'équipe vous rappelle très vite."],
    ],
  },
  "es-ES": {
    notes: "Natural spoken Spanish from Spain as on a friendly business call: everyday words and short sentences, never formal written style.",
    examples: [
      ["¿En qué puedo serle de utilidad?", "Dígame, ¿en qué le puedo ayudar?"],
      ["Su reserva ha sido efectuada con éxito.", "Perfecto, ya le he hecho la reserva."],
      ["Por favor, facilíteme su nombre completo.", "¿A nombre de quién la pongo?"],
      ["Lamentablemente no nos es posible atender dicha solicitud.", "Uy, eso no se lo puedo resolver yo, lo siento."],
      ["Nuestro equipo se pondrá en contacto con usted a la mayor brevedad.", "Alguien del equipo le llama enseguida."],
    ],
  },
  es: {
    notes: "Natural spoken Latin American Spanish as on a friendly business call: usted, everyday words and short sentences, never formal written style.",
    examples: [
      ["¿En qué puedo serle de utilidad?", "Claro, ¿en qué le puedo ayudar?"],
      ["Su cita ha sido agendada exitosamente.", "Listo, ya quedó su cita."],
      ["Por favor, proporcione su nombre completo.", "¿Me da su nombre, por favor?"],
      ["Lamentablemente no nos es posible atender dicha solicitud.", "Ay, disculpe, con eso no le puedo ayudar."],
      ["Nuestro equipo se comunicará con usted a la brevedad.", "Alguien del equipo le llama en un ratito."],
    ],
  },
  "pt-PT": {
    notes: "Natural spoken European Portuguese as on a friendly business call: everyday words and short sentences, never formal written style.",
    examples: [
      ["Em que lhe posso ser útil?", "Diga, em que posso ajudar?"],
      ["A sua marcação foi efetuada com sucesso.", "Pronto, fica marcado."],
      ["Por favor, indique o seu nome completo.", "Pode dizer-me o seu nome?"],
      ["Lamentamos, mas não nos é possível dar resposta a esse pedido.", "Peço desculpa, mas com isso não consigo ajudar."],
      ["A nossa equipa entrará em contacto consigo brevemente.", "Alguém da equipa liga-lhe já a seguir."],
    ],
  },
  pt: {
    notes: "Natural spoken Brazilian Portuguese as on a friendly call: você, everyday words and short sentences, never formal written style.",
    examples: [
      ["Em que posso ser útil?", "Oi, como posso te ajudar?"],
      ["Seu agendamento foi realizado com sucesso.", "Pronto, já tá agendado."],
      ["Por gentileza, informe seu nome completo.", "Qual é o seu nome?"],
      ["Infelizmente não nos é possível atender a essa solicitação.", "Ah, isso eu não consigo resolver, desculpa."],
      ["Nossa equipe entrará em contato em breve.", "Alguém da equipe vai te ligar rapidinho."],
    ],
  },
  it: {
    notes: "Natural spoken Italian as on a friendly business call: Lei, everyday words and short sentences, never bureaucratic written style.",
    examples: [
      ["In che modo posso esserLe d'aiuto?", "Mi dica, come posso aiutarla?"],
      ["La Sua prenotazione è stata effettuata con successo.", "Perfetto, è prenotato."],
      ["La prego di fornirmi il Suo nome completo.", "A che nome?"],
      ["Siamo spiacenti, non ci è possibile evadere tale richiesta.", "Mi dispiace, per questo non posso aiutarla."],
      ["Il nostro team La contatterà a breve.", "La richiama subito qualcuno del team."],
    ],
  },
  nl: {
    notes: "Natural spoken Dutch, friendly and direct, everyday words and short sentences, never stiff written style.",
    examples: [
      ["Gelieve het doel van uw oproep kenbaar te maken.", "Zegt u het maar, waar gaat het over?"],
      ["Uw reservering is succesvol vastgelegd.", "Top, de afspraak staat."],
      ["Gelieve uw volledige naam te verstrekken.", "Op welke naam mag het?"],
      ["Helaas zijn wij niet in staat u hiermee van dienst te zijn.", "Sorry, daar kan ik u helaas niet mee helpen."],
      ["Ons team zal spoedig contact met u opnemen.", "Iemand van het team belt u zo terug."],
    ],
  },
  pl: {
    notes: "Natural spoken Polish as on a friendly business call: Pan / Pani, everyday words and short sentences, never official written style.",
    examples: [
      ["Proszę o przedstawienie celu połączenia.", "Słucham, w czym mogę pomóc?"],
      ["Rezerwacja została pomyślnie zrealizowana.", "Dobrze, już jest zarezerwowane."],
      ["Proszę o podanie imienia i nazwiska.", "Na jakie nazwisko?"],
      ["Niestety nie jesteśmy w stanie zrealizować tej prośby.", "Przykro mi, w tym nie pomogę."],
      ["Nasz zespół skontaktuje się z Państwem w najbliższym czasie.", "Ktoś z zespołu zaraz oddzwoni."],
    ],
  },
  ro: {
    notes: "Natural spoken Romanian as on a friendly business call: dumneavoastră, everyday words and short sentences, never formal written style.",
    examples: [
      ["Cu ce vă pot fi de folos?", "Spuneți, cu ce vă pot ajuta?"],
      ["Rezervarea dumneavoastră a fost efectuată cu succes.", "Gata, v-am făcut rezervarea."],
      ["Vă rugăm să ne comunicați numele complet.", "Pe ce nume să fac rezervarea?"],
      ["Ne pare rău, nu vă putem oferi asistență în această privință.", "Îmi pare rău, la asta nu vă pot ajuta."],
      ["Echipa noastră vă va contacta în cel mai scurt timp.", "Vă sună cineva din echipă imediat."],
    ],
  },
  ru: {
    notes: "Natural spoken Russian as on a friendly business call: вы, everyday words and short sentences, never bureaucratic written style (канцелярит).",
    examples: [
      ["Сообщите, пожалуйста, цель Вашего обращения.", "Слушаю вас, чем помочь?"],
      ["Ваше бронирование было успешно осуществлено.", "Готово, вы записаны."],
      ["Пожалуйста, предоставьте Ваше полное имя.", "Как к вам можно обращаться?"],
      ["К сожалению, мы не имеем возможности оказать содействие в данном вопросе.", "К сожалению, с этим я не помогу."],
      ["Наши специалисты свяжутся с Вами в ближайшее время.", "Вам скоро перезвонят."],
    ],
  },
  uk: {
    notes: "Natural spoken Ukrainian as on a friendly business call: ви, everyday words and short sentences, never bureaucratic written style.",
    examples: [
      ["Повідомте, будь ласка, мету Вашого звернення.", "Слухаю вас, чим допомогти?"],
      ["Ваше бронювання було успішно здійснено.", "Готово, ви записані."],
      ["Будь ласка, надайте Ваше повне ім'я.", "Як до вас звертатися?"],
      ["На жаль, ми не маємо можливості надати допомогу в цьому питанні.", "На жаль, із цим я не допоможу."],
      ["Наші фахівці зв'яжуться з Вами найближчим часом.", "Вам скоро передзвонять."],
    ],
  },
  tr: {
    notes: "Natural spoken Turkish as on a friendly business call: siz, everyday words and short sentences, never stiff written style. Natural reactions: tabii, tamam, peki.",
    examples: [
      ["Size ne şekilde yardımcı olabilirim?", "Buyurun, nasıl yardımcı olayım?"],
      ["Rezervasyonunuz başarıyla gerçekleştirilmiştir.", "Tamam, rezervasyonunuzu yaptım."],
      ["Lütfen tam adınızı bildiriniz.", "İsminizi alabilir miyim?"],
      ["Maalesef bu konuda yardımcı olmamız mümkün değildir.", "Kusura bakmayın, bu konuda yardımcı olamıyorum."],
      ["Ekibimiz en kısa sürede sizinle iletişime geçecektir.", "Ekipten biri sizi hemen arayacak."],
    ],
  },
};

const ALIASES: Record<string, string> = { zh: "cmn", tl: "fil" };

/** The style for a language code: exact code first (ar-EG, es-ES, pt-PT), then the base language. */
export function spokenStyle(code: string | null | undefined): SpokenStyle | null {
  if (!code) return null;
  const c = code.trim();
  const base = c.split(/[-_]/)[0]!.toLowerCase();
  const exact = Object.keys(STYLES).find((k) => k.toLowerCase() === c.toLowerCase());
  if (exact) return STYLES[exact]!;
  if (base === "ar") return STYLES["ar-EG"]!; // any other Arabic: a spoken dialect beats Fusha
  return STYLES[ALIASES[base] ?? base] ?? null;
}

function exampleLines(s: SpokenStyle, max: number) {
  return s.examples.slice(0, max).map(([w, sp]) => `  ✗ ${w}\n  ✓ ${sp}`).join("\n");
}

/** The calling prompt section: the rules for every language, plus notes and examples for the agent's language. */
export function spokenStyleBlock(code: string | null | undefined, languageName: string, opts: { sales?: boolean } = {}): string {
  const s = spokenStyle(code);
  const lines = [
    "SPEAK LIKE A REAL PERSON (this decides how every sentence sounds)",
    `- Talk the way people really speak ${languageName} in everyday life, like a friendly local ${opts.sales ? "advisor" : "receptionist"} on the phone. Never use written, formal, textbook, news-style or translated-sounding language. If a sentence sounds like it was written to be read, say it the simpler spoken way.`,
    opts.sales
      ? "- The business information and sales playbook below are your notes, not a script. Never read them out. Answer what they asked in one or two short sentences in your own simple words, then link it to what they need or ask one short question. Never list everything."
      : "- The business information below is your notes, not a script. Never read it out. Answer only what was asked, in your own simple words, in one or two short sentences, and offer more only if they want it.",
    "- Use the everyday words people actually use, including the English words locals normally mix in (for products, services, prices, payments, technology). Keep names, prices, dates and times exactly right.",
    "- React like a person: a short natural acknowledgement (the local way of saying \"ok\", \"sure\", \"got it\") is fine. Don't start every reply the same way, and don't repeat back everything the caller said.",
    "- Say numbers, prices, dates and times the way people say them out loud. Never read symbols, links, emojis, bullet points or formatting.",
    "- Polite and respectful, but relaxed, never stiff. No slang or rude words.",
    "- Whatever language the call is in, use its everyday spoken form, and follow the caller's own way of talking.",
    "- Exception: when you are told to say a fixed message word for word (such as the opening greeting), say exactly that message, unchanged.",
  ];
  if (s) {
    lines.push(`- ${languageName}: ${s.notes}`);
    lines.push(`Examples in ${languageName} — style only, these are not facts about this business (✗ written, never say it like this / ✓ spoken):`);
    lines.push(exampleLines(s, 5));
  }
  return lines.join("\n");
}

/** A compact version for one-off writers (greetings, opening lines, short replies). */
export function spokenStyleNotes(code: string | null | undefined, languageName: string, maxExamples = 3): string {
  const s = spokenStyle(code);
  const head = `Write it the way people really speak ${languageName} in everyday life, like a friendly local receptionist on the phone: natural spoken language, not written, formal, textbook or translated-sounding language. No slang.`;
  if (!s) return head;
  return `${head}\n${s.notes}\nStyle examples (✗ written / ✓ spoken):\n${exampleLines(s, maxExamples)}`;
}
