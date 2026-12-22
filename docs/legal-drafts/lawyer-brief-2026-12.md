# DALILACOM: briefing for legal review (data protection and terms)

Prepared 2 December 2026 from the product's code and its published pages. Not legal advice; it is a factual brief so that a lawyer can answer the questions in section 8 and finish the open points of the privacy policy, terms and merchant agreement.

**Published texts to review** (Arabic and English; the Impressum also in German): `https://dalilacom.com/privacy.html`, `/terms.html`, `/data-deletion.html`, `/refund.html`, `/shipping.html`, `/impressum.html`. The operator's details are in the Impressum.

---

## 1. Who we are and what the service does

DALILACOM (website dalilacom.com and an Android app, `com.dalilacom.app`) is a platform for people who run or look for businesses. It is operated by one individual (see the Impressum), not yet by a company. Languages: Arabic (source), English, German, Russian, Ukrainian. The market is worldwide; the first users are in Syria and the Arab world. There are users and businesses in the EU.

Services, all built and live:

| Service | What it does | Personal data involved |
|---|---|---|
| Directory and map | Shops, places, offers | Shop details (business data), approximate location only with consent |
| Online store | Products, orders, auctions, delivery | Names, addresses, phone numbers, order history, wallet |
| Accounting | Income, expenses, stock, invoices, taxes (marked experimental) | The merchant's own business records, their customers' and suppliers' names and amounts |
| HR | Employees, attendance (optional phone location), leave, payroll | Employee records, optionally location while checked in, salary figures |
| Auto-responder | Answers a merchant's customers on Facebook, Instagram, WhatsApp, Telegram and a website chat window | **Messages of third parties (the merchant's customers) who have no account with us** |
| Doctors and fitness | Appointments, notes, plans | **Health data** (medical notes are encrypted in the database) |

The auto-responder is the part that needs most legal attention, because we process messages of people who never signed up with us.

## 2. Roles as we understand them (please confirm)

- **Account holders** (people who register): we are the controller.
- **Merchants and their customers in the auto-responder, accounting and HR:** the merchant decides why and how the data is used; we provide the tool and store the data. We believe the merchant is the controller and we are the processor for this data, while we are the controller for the account, billing, security and our own analytics. **We have no data processing agreement (Auftragsverarbeitungsvertrag) with merchants at present.**
- **Staff of a merchant** (accounting, HR, reply team): act under the merchant's authority; the merchant is responsible for choosing them.

## 3. What the auto-responder processes (the detail)

For each connected channel, the merchant's customers' direct messages and comments arrive at our server and we store:

- text, sender's name as the platform shows it, conversation id, time;
- the replies (automatic, written by the merchant in our app, or written in Messenger/Instagram and passed to us);
- a **customer list**: name; phone and email when they appear in a message (picked up automatically); WhatsApp number; tags and notes added by the merchant; time of last message; whether the person wrote "stop" to broadcasts.

Features the merchant can switch on, each described in the privacy policy:

1. **AI replies**: the customer's message, up to 6 earlier messages of the same conversation (24 h), the merchant's description and instructions, the merchant's public page information, optionally the merchant's shop page (products, prices, hours), and short passages from notes, text files or website pages the merchant added. We do not send the merchant's email or password. We do not train models on messages.
2. **Pictures and voice notes** (off by default): the file is fetched for the moment of reading, sent to an AI provider to describe it or transcribe it, then dropped; only the resulting text is kept. The picture could show people or sensitive things; we instruct the model not to identify anyone.
3. **Broadcast messages**, **follow-ups**, **multi-step conversations** (the customer's answers are stored and the merchant is notified), **reply team** (staff see conversations and customer details), **chat window on the merchant's website** (messages kept 30 days; a random id is stored in the visitor's browser; no advertising trackers), **sending data to the merchant's own programs** (signed messages to an https address the merchant chooses, for a new customer, a completed request, or a message that needs a person).
4. Complaints are detected by word lists and an AI step, and are handed to the merchant.

Customers can ask to be deleted: the merchant has a button; otherwise they email us and we help. The account deletion and the "download my data" tool include all of the above.

Retention: while the merchant's account is open and the channel connected; deleted when the channel is disconnected, the customer is deleted, or the account is deleted. Chat window messages: 30 days. Security logs are kept for protection of accounts (period to be fixed).

## 4. Other categories of data

- Account: name, email, password hash, optional photo, language; sign-in with Google or Facebook (name, email, id only).
- Location: only with consent, approximate (about 1 km). HR optional phone tracking while checked in (employee consents in the app).
- Payments: wallet balance and history; card payments through Stripe and PayPal where enabled; Sham Cash (Syria) manual or semi-automatic top-up. We do not store card numbers.
- Health: doctor notes encrypted; appointments; fitness plans.
- Technical: security logs (sign-in attempts, IP address), push token (Firebase).
- Children: the service is stated as not directed at people under 16. No age verification.

## 5. Recipients and processors (to complete)

| Recipient | Purpose | Location | DPA / transfer basis |
|---|---|---|---|
| Render (hosting) | Server | **to confirm** (region of the service) | **to confirm** |
| Neon (PostgreSQL) | Database | **to confirm** (region) | **to confirm** |
| Google Firebase | Push notifications | USA/EU | **to confirm** |
| Meta (Facebook, Instagram, WhatsApp) | Channels; our app is a registered Meta app | USA/Ireland | Meta platform terms |
| Telegram | Channel | Dubai/other | Telegram terms |
| **AI providers currently enabled, in fallback order: Google Gemini, Google Gemma, Cloudflare Workers AI, Groq, OpenRouter, Z.ai GLM** (OpenRouter forwards to other model companies) | Replies, screening, translation, reading pictures, transcription | mostly USA; Z.ai is China-based | **no DPA signed; free tiers in some cases** |
| Stripe, PayPal | Card and PayPal payments | USA/EU | standard terms |
| Email sending (SMTP provider) | Account emails | **to confirm** | **to confirm** |
| OpenStreetMap (Overpass, Nominatim, Photon) | Map and place names | EU | public services; search text is sent |

## 6. What we have already done

- Published privacy policy, terms and data-deletion page (Arabic and English, 2 December 2026 version) covering all of the above in plain language; terms oblige merchants to inform their customers, to have a legal reason, not to record sensitive data in notes, to answer deletion requests, to protect the customer file, to use broadcasts only toward people who wrote to them, to choose staff carefully, to state the chat window in their own privacy policy, to protect data sent to their own programs, and not to teach the AI with personal data.
- Technical measures: channel keys and signing secrets encrypted at rest (AES-256-GCM); passwords hashed; HTTPS; rate limits; token revocation; strict origin checks for the chat window; the server refuses to fetch private network addresses; medical notes encrypted; export and deletion tools for accounts.
- A consent record for the terms (version and time) and a consent switch for location. A GDPR strict mode exists in the code and is currently **off**.

## 7. Known gaps (honest list)

1. No legal basis stated per purpose (Art. 6) and no mention of the right to complain to a supervisory authority.
2. International transfers outside the EU/EEA (AI providers, Meta, Firebase, hosting) are not explained and no transfer mechanism is stated.
3. No processing agreement with merchants, and none signed with our own processors.
4. No record of processing activities, no data protection impact assessment (the auto-responder with pictures, voice and health data may need one), no data protection officer decision, no EU representative decision (the operator is in the EU, but many merchants and customers are not).
5. No retention period for security logs or for HR and accounting records beyond "while the account is open".
6. Age: "under 16" is stated, nothing is checked.
7. Health data: notes are encrypted and limited to the doctor and the patient, but there is no explicit consent text for special-category data.
8. Third parties without an account (the merchants' customers) are informed only by the merchant and by our public page.

## 8. Questions for the lawyer

1. Is our role as processor for merchants' customer data correct, and what must the merchant agreement (DPA) contain? Please draft it in Arabic and English, to be accepted online at sign-up of a business.
2. Which legal basis do we state for each purpose, and what must the privacy policy add (complaint right, transfers, retention periods, contact for data protection)?
3. May we send customers' messages, pictures and voice notes to AI providers outside the EU on the merchant's instruction? What do we need (DPAs, transfer clauses, a disclosure shown to the merchant, a notice to the end customer)? Are the free tiers of some providers acceptable for personal data?
4. Do we need a DPIA, a record of processing, a DPO or an EU representative?
5. Broadcasts and follow-ups: what consent do they need in the EU and under Meta's and Telegram's rules? Is "reply with stop" enough?
6. Chat window on a merchant's website: who must show the cookie or storage notice (the random id in the browser's storage)? Is our current text enough?
7. Health data (doctor notes, appointments, fitness plans): what is required beyond encryption and a link between doctor and patient?
8. Syria and sanctions: the first users are in Syria. Which restrictions apply to us as an EU-based individual operating a platform used there (payments, services, AI providers, app stores)? WhatsApp Business is blocked for businesses in Syria by Meta and we block it.
9. Should the operator become a company (for liability and for contracts) before we onboard merchants at scale? What Impressum and tax duties follow (VAT on subscriptions worldwide)?
10. Review the terms for consumer rights (right of withdrawal for digital services, the free three-month period, the wallet, refunds, auctions) and the limits of our liability when the AI answers wrongly in a merchant's name.

## 9. What the owner will bring

The Impressum details; names and regions of the hosting and database services and the agreements signed with each; which email provider is used; whether Stripe and PayPal are live; a decision on forming a company.

---

# DALILACOM: ملخّص لعرضه على المحامي (حماية البيانات والشروط)

هذا ملف واقعي أعدّه الكود والصفحات المنشورة، وليس استشارة قانونية. غرضه أن يجيب المحامي عن الأسئلة في البند 8 ويكمل الفراغات في سياسة الخصوصية والشروط واتفاقية التاجر.

## الخلاصة بالعربي

**من نحن:** «دليلكم» موقع وتطبيق أندرويد لأصحاب الأنشطة والباحثين عنها، يشغّلها فرد (انظر صفحة بيانات الجهة المسؤولة) وليس شركة بعد. السوق العالم كله، وأول المستخدمين في سوريا والوطن العربي، وفيها مستخدمون وأنشطة في الاتحاد الأوروبي.

**الأخطر قانونيًا:** المجيب الآلي، لأنه يعالج رسائل أشخاص لم يسجّلوا عندنا (زبائن التاجر) على فيسبوك وإنستغرام وواتساب وتيليغرام ونافذة على موقع التاجر. نحفظ النص واسم المرسل وقائمة زبائن (اسم، هاتف، بريد، وسوم، ملاحظات)، وقد نرسل النص إلى مزوّدي ذكاء اصطناعي، وبخيار اختياري الصور والرسائل الصوتية (يُحذف الملف ويبقى النص فقط).

**أدوارنا حسب فهمنا:** نحن المسؤول عن بيانات الحساب والفوترة والأمان، والتاجر هو المسؤول عن بيانات زبائنه ونحن المعالج. **لا يوجد اتفاقية معالجة مع التجّار، ولا موقّعة مع مزوّدينا.**

**المزوّدون:** Render للاستضافة وNeon لقاعدة البيانات (المنطقة تحتاج تأكيدًا)، وGoogle Firebase للإشعارات، وMeta وTelegram للقنوات، ومزوّدو الذكاء المفعّلون حاليًا بترتيب الاحتياط: Google Gemini وGoogle Gemma وCloudflare Workers AI وGroq وOpenRouter وZ.ai GLM (غالبًا في أمريكا، وZ.ai في الصين)، وStripe وPayPal للدفع، ومزوّد بريد، وخدمات OpenStreetMap للخريطة.

**ما أنجزناه:** نصوص خصوصية وشروط وحذف بيانات بالعربية والإنكليزية (نسخة 2 كانون الأول 2026)، تشفير مفاتيح القنوات والملاحظات الطبية، أدوات تنزيل البيانات وحذف الحساب، حدود الطلبات، وشروط على التاجر تجاه زبائنه.

**الثغرات المعروفة:** لا أساس قانوني لكل غرض، ولا ذكر لحق الشكوى لدى سلطة الرقابة، ولا شرح لنقل البيانات خارج أوروبا، ولا اتفاقيات معالجة، ولا سجل معالجة ولا تقييم أثر ولا قرار حول مسؤول حماية البيانات أو ممثل في الاتحاد، ولا مدد احتفاظ لسجلات الأمان والموارد البشرية والمحاسبة، ولا تحقق من العمر (النص يقول لمن هم فوق 16)، ولا نص موافقة صريحة على البيانات الصحية.

**الأسئلة العشرة للمحامي** هي في البند 8 أعلاه (دورنا كمعالج، الأساس القانوني، إرسال البيانات لمزوّدي الذكاء خارج أوروبا، تقييم الأثر، الرسائل الجماعية والمتابعة، نافذة الموقع والتخزين في المتصفح، البيانات الصحية، سوريا والعقوبات، تأسيس شركة، وشروط حقوق المستهلك ومسؤوليتنا عن أخطاء الذكاء الاصطناعي).

**ما سيحضره المالك:** بيانات الجهة المسؤولة، وأسماء ومناطق الاستضافة وقاعدة البيانات والاتفاقيات الموقّعة مع كل منها، ومزوّد البريد، وهل Stripe وPayPal مفعّلان، وقراره بشأن تأسيس شركة.
